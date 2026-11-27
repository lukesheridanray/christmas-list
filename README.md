# Kids' Christmas List

Static site (Vercel) + Supabase database. Anyone with the link can mark "I'm getting this" with just their name.

## Setup (about 15 minutes)

1. **Supabase**: New project. Open SQL Editor, paste all of `schema.sql`, Run.
   Then Project Settings > API: copy the Project URL and the publishable (anon) key into `config.js`.
2. **GitHub**: in this folder run
   `git init && git add . && git commit -m "Christmas list" && gh repo create christmas-list --public --source . --push`
3. **Vercel**: in this folder run `vercel link --project christmas-list && vercel git connect && vercel --prod`. No build command; the folder is served as-is (`vercel.json` sets headers).
4. Optional: Vercel > Project > Settings > Domains, e.g. `christmas.lsrv.app`, then add the DNS record it gives you.

## Links

- Grandparents: `https://YOUR-SITE/`
- Luke and Chanley (tagging and hiding): `https://YOUR-SITE/?owner=PASSCODE` (open it once on each phone; it remembers).
  The passcode is stored only in the database (see the bottom of `schema.sql` to set or change it).

## Updating items

Edit `items.json` / add images in `img/`, commit and push. Vercel redeploys automatically.
