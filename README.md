# Kids' Christmas List

Static site (Render) + Supabase database. Anyone with the link can mark "I'm getting this" with just their name.

## Setup (about 15 minutes)

1. **Supabase**: New project. Open SQL Editor, paste all of `schema.sql`, Run.
   Then Project Settings > API: copy the Project URL and the publishable (anon) key into `config.js`.
2. **GitHub**: in this folder run
   `git init && git add . && git commit -m "Christmas list" && gh repo create christmas-list --public --source . --push`
3. **Render**: New > Blueprint (or Static Site), pick the `christmas-list` repo. Publish directory is `.`, no build command.
4. Optional: Render > Settings > Custom Domain, e.g. `christmas.lsrv.app`, then add the CNAME it gives you.

## Links

- Grandparents: `https://YOUR-SITE/`
- Luke and Chanley (tagging and hiding): `https://YOUR-SITE/?owner=PASSCODE` (open it once on each phone; it remembers).
  The passcode is at the bottom of `schema.sql`.

## Updating items

Edit `items.json` / add images in `img/`, commit and push. Render redeploys automatically.
