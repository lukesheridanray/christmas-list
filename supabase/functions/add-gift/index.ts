// add-gift: anyone with the add password can put a gift on the list from a photo and/or a link.
// Claude identifies the product, searches Target / Walmart / Amazon (and LEGO.com when relevant)
// for product pages and prices, and the result is saved to the added_items table.
//
// Secrets (Supabase > Edge Functions > Secrets): ANTHROPIC_API_KEY, ADD_PASSWORD.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically by Supabase.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const KIDS = ["Ruby", "Bodie", "Millie", "Oakley", "Goldie"];
const CATEGORIES = [
  "Active Play", "Art", "Audio", "Barbie", "Bluey", "Cameras", "Cars", "Clothing", "Crafts",
  "Disney Princess", "Dolls", "Games", "Interactive Pets", "LEGO", "LEGO Disney", "LEGO Harry Potter",
  "Music", "Outdoor", "Plush", "Pretend Kitchen", "Pretend Play", "Ride-Ons", "Sports",
  "Stocking Stuffers", "Toddler", "Video Games", "Water Bottles",
];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] };
const SAVE_GIFT: Anthropic.Beta.BetaTool = {
  name: "save_gift",
  description:
    "Save the finished gift entry. Call this exactly once, after you have searched the stores. " +
    "Prices are plain numbers as strings like \"29.99\" (no $), or null if you could not find one. " +
    "URLs must be full https:// links. For a store where you could not find the exact product page, " +
    "set its url to null and the site will use a store search link instead.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "found", "problem", "name", "category", "target_url", "target_price", "walmart_url", "walmart_price",
      "amazon_url", "amazon_price", "lego_url", "lego_price", "other_store", "other_url", "other_price",
      "best", "notes", "image_url", "search_terms",
    ],
    properties: {
      found: { type: "boolean", description: "false if you could not tell what product this is" },
      problem: { ...nullableString, description: "If found is false, a short friendly reason for the person adding it" },
      name: { type: "string", description: "Short product name with brand and model/set number, like the existing list (e.g. \"LEGO HP Dobby the Free Elf 76469\")" },
      category: { type: "string", description: "One of the existing categories if any fits: " + CATEGORIES.join(", ") },
      target_url: nullableString, target_price: nullableString,
      walmart_url: nullableString, walmart_price: nullableString,
      amazon_url: nullableString, amazon_price: nullableString,
      lego_url: { ...nullableString, description: "LEGO.com product page, only for LEGO sets" },
      lego_price: nullableString,
      other_store: { ...nullableString, description: "Name of another store, only if the given link is from a store other than Target/Walmart/Amazon/LEGO" },
      other_url: nullableString, other_price: nullableString,
      best: { type: "string", description: "Very short best-price note, e.g. \"Walmart\" or \"About the same\", or \"\"" },
      notes: { type: "string", description: "One short line: age range, size, piece count, or anything the buyer should know. \"\" if nothing." },
      image_url: { ...nullableString, description: "Direct https URL of a clear product photo (jpg/png/webp) from a store page, used only when no photo was uploaded" },
      search_terms: { type: "string", description: "Words to search stores with if a product page is missing" },
    },
  },
};

const SYSTEM = `You add gifts to a family's kids' Christmas list website. Grandparents use it to buy presents, so accuracy matters more than speed.
You get a photo of a product (often a box on a store shelf) and/or a link, plus optional notes.
1. Work out exactly which product it is (brand, name, model or set number, size/color if visible).
2. Use web search to find that exact product's page and current price at Target, Walmart and Amazon (and LEGO.com for LEGO sets). Prefer US product pages (target.com/p/..., walmart.com/ip/..., amazon.com/dp/...). Only give a product URL you actually saw in search results or fetched; never guess or construct one.
3. Call save_gift once with the result. If you cannot identify the product at all, call save_gift with found=false and a short reason.
Keep the name short and in the same style as a store shelf label. Do not add commentary outside the tool call.`;

const https = (u: unknown) => (typeof u === "string" && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : null);
const price = (p: unknown) => {
  const m = typeof p === "string" ? p.replace(/[$,\s]/g, "").match(/^\d+(\.\d{1,2})?$/) : null;
  return m ? Number(m[0]).toFixed(2) : "";
};
const unescape = (s: string) =>
  s.replace(/&(amp|quot|#39|apos|lt|gt);/g, (_, e) => ({ amp: "&", quot: '"', "#39": "'", apos: "'", lt: "<", gt: ">" } as Record<string, string>)[e]);
const clip = (s: unknown, n: number) => (typeof s === "string" ? unescape(s).trim().slice(0, n) : "");

function sameText(a: string, b: string) {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

async function askClaude(content: Anthropic.Beta.BetaContentBlockParam[]) {
  const client = new Anthropic();
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content }];
  for (let turn = 0; turn < 6; turn++) {
    const stream = client.beta.messages.stream({
      model: "claude-opus-5",
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      system: SYSTEM,
      tools: [
        { type: "web_search_20260209", name: "web_search", max_uses: 10, user_location: { type: "approximate", country: "US" } },
        { type: "web_fetch_20260209", name: "web_fetch", max_uses: 6 },
        SAVE_GIFT,
      ],
      messages,
    } as Anthropic.Beta.MessageCreateParamsStreaming);
    const msg = await stream.finalMessage();
    const call = msg.content.find((b) => b.type === "tool_use" && b.name === "save_gift");
    if (call && call.type === "tool_use") return call.input as Record<string, unknown>;
    if (msg.stop_reason === "refusal") throw new Error("refused");
    messages.push({ role: "assistant", content: msg.content as Anthropic.Beta.BetaContentBlockParam[] });
    if (msg.stop_reason !== "pause_turn") {
      // Finished without calling the tool: remind it once more.
      messages.push({ role: "user", content: "Please call save_gift now with what you found." });
    }
  }
  throw new Error("no result");
}

async function storeImage(sb: ReturnType<typeof createClient>, bytes: Uint8Array, type: string) {
  const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const path = `${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from("gift-photos").upload(path, bytes, { contentType: type, upsert: false });
  if (error) throw error;
  return sb.storage.from("gift-photos").getPublicUrl(path).data.publicUrl;
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

async function fetchImage(url: string) {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "image/*" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
    const type = (r.headers.get("content-type") || "").split(";")[0];
    if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    return bytes.length > 2000 && bytes.length < 8_000_000 ? { bytes, type } : null;
  } catch { return null; }
}

// The product photo a store page shares for link previews (og:image).
async function pageImage(url: string) {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html", "Accept-Language": "en-US" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const html = (await r.text()).slice(0, 3_000_000);
    const tag = html.match(/<meta[^>]+(?:property|name)=["']og:image["'][^>]*>/i)?.[0];
    const src = tag?.match(/content=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, "&");
    return src && https(src) ? src : null;
  } catch { return null; }
}

async function findImage(candidates: (string | null)[], pages: (string | null)[]) {
  for (const u of candidates) { if (u) { const img = await fetchImage(u); if (img) return img; } }
  for (const p of pages) {
    if (!p) continue;
    const src = await pageImage(p);
    const img = src ? await fetchImage(src) : null;
    if (img) return img;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  const want = Deno.env.get("ADD_PASSWORD") || "";
  if (!want || typeof body.password !== "string" || !sameText(body.password.trim(), want)) {
    return json({ error: "wrong_password" }, 401);
  }
  if (body.check) return json({ ok: true }); // password check only

  const link = https(body.url);
  const photo = typeof body.image === "string" ? body.image.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/) : null;
  if (!link && !photo) return json({ error: "Add a photo or a link." }, 400);
  if (photo && photo[2].length > 7_000_000) return json({ error: "That photo is too big." }, 400);
  const kids = Array.isArray(body.kids) ? body.kids.filter((k): k is string => KIDS.includes(k as string)) : [];
  const note = clip(body.note, 300);
  const who = clip(body.name, 40);

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (photo) content.push({ type: "image", source: { type: "base64", media_type: photo[1] as "image/jpeg", data: photo[2] } });
  content.push({
    type: "text",
    text: [
      photo ? "Here is a photo of the gift." : "",
      link ? `Link to the gift: ${link}` : "",
      note ? `Notes from the person adding it: ${note}` : "",
      kids.length ? `It is for: ${kids.join(", ")}.` : "",
    ].filter(Boolean).join("\n"),
  });

  let r: Record<string, unknown>;
  try { r = await askClaude(content); }
  catch (e) {
    console.error("claude", e);
    return json({ error: "The AI couldn't look that up right now. Please try again in a minute." }, 502);
  }
  if (!r.found) return json({ error: clip(r.problem, 200) || "Couldn't tell what that product is. Try a clearer photo or a store link." }, 422);

  const name = clip(r.name, 120) || "New gift";
  const q = encodeURIComponent(clip(r.search_terms, 120) || name).replace(/%20/g, "+");
  const t = https(r.target_url), w = https(r.walmart_url), a = https(r.amazon_url), l = https(r.lego_url);
  const searchStores = [!t && "Target", !w && "Walmart", !a && "Amazon"].filter(Boolean).join(", ");
  const item: Record<string, unknown> = {
    name,
    cat: clip(r.category, 40) || "Toys",
    tp: price(r.target_price), wp: price(r.walmart_price), ap: price(r.amazon_price),
    best: clip(r.best, 60),
    notes: [clip(r.notes, 200).replace(/([^.!?])$/, "$1."), who ? `Added by ${who}.` : ""].filter(Boolean).join(" "),
    t: t || `https://www.target.com/s?searchTerm=${q}`,
    w: w || `https://www.walmart.com/search?q=${q}`,
    a: a || `https://www.amazon.com/s?k=${q}`,
    search: searchStores,
    kids,
    added: true,
  };
  if (!item.ap) delete item.ap;
  if (l) { item.l = l; const lp = price(r.lego_price); if (lp) item.lp = lp; }
  const other = https(r.other_url);
  if (other && clip(r.other_store, 40)) { item.x = { label: clip(r.other_store, 40), url: other }; const xp = price(r.other_price); if (xp) item.xp = xp; }
  else if (link && ![t, w, a, l].includes(link) && !/target\.com|walmart\.com|amazon\.com|lego\.com/.test(link)) {
    item.x = { label: new URL(link).hostname.replace(/^www\./, ""), url: link };
  }

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try {
    if (photo) {
      item.img = await storeImage(sb, Uint8Array.from(atob(photo[2]), (c) => c.charCodeAt(0)), photo[1]);
    } else {
      const img = await findImage([https(r.image_url)], [t, w, link, l, a]);
      item.img = img ? await storeImage(sb, img.bytes, img.type) : "";
    }
  } catch (e) { console.error("image", e); item.img = item.img || ""; }

  const { data, error } = await sb.from("added_items").insert({ data: item, added_by: who }).select("id").single();
  if (error) { console.error("insert", error); return json({ error: "Couldn't save the gift. Please try again." }, 500); }
  return json({ ok: true, item: { id: data.id, ...item } });
});
