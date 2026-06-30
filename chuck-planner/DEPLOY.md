# Deploying Chuck Planner

Chuck Planner is a **static site** with **one serverless function** (the AI
"Draft from notes" feature). The planning editor, calendar, and exports are all
static — the only server-side piece is `api/draft.js`, which calls Claude with
your API key.

> **Two paths depending on whether you want AI drafting:**
> - **Without AI drafting** — it's a pure static site; the drag-and-drop deploy
>   below works, and the "Draft from notes" button simply won't function.
> - **With AI drafting** — you need a host that runs the function (Vercel or
>   Netlify via Git/CLI, **not** drag-and-drop) and an `ANTHROPIC_API_KEY` env
>   var. See **"Enabling AI drafting"** below.

> **What to upload:** the contents of the `chuck-planner` folder (the one with
> `index.html` in it). The `server.py` file and `Chuck Planner.app` are only for
> running it locally — they're ignored by the configs here and aren't needed
> online.

---

## Option A — Netlify Drop (easiest, ~1 minute, no account file needed)

1. Go to **https://app.netlify.com/drop**
2. Drag the **`chuck-planner` folder** onto the page.
3. You get a live URL instantly (e.g. `https://chuck-planner-xyz.netlify.app`).
   Share it with your colleagues.

To update later: drag the folder again (or connect it to a Git repo — see below).
A free Netlify account lets you rename the site to something like
`chuck-planner.netlify.app`.

The included `netlify.toml` is used automatically if you deploy via Git or the
Netlify CLI.

---

## Option B — Vercel (great if you use GitHub)

**Via the website:**
1. Push this folder to a GitHub repo.
2. Go to **https://vercel.com/new**, import the repo.
3. Framework preset: **Other**. Root directory: the folder containing
   `index.html`. Leave the build command empty. Click **Deploy**.

**Via the CLI:**
```bash
npm i -g vercel          # one-time
cd chuck-planner
vercel                   # follow prompts; then `vercel --prod` for the live URL
```
The included `vercel.json` configures caching and clean URLs.

---

## Option C — GitHub Pages (free, tied to a repo)

1. Create a GitHub repo and put the contents of `chuck-planner` at its root
   (so `index.html` is at the top level).
2. Repo **Settings → Pages → Build and deployment → Source: Deploy from a
   branch**, pick `main` / root.
3. Your site appears at `https://<you>.github.io/<repo>/`.

---

## Option D — Cloudflare Pages

1. **https://pages.cloudflare.com/** → Create a project → connect your repo
   (or "Direct Upload" and drop the folder).
2. Build command: *(leave empty)*. Build output directory: `/` (or the folder
   with `index.html`). Deploy.

---

## Enabling AI drafting (the "Draft from notes" button)

The drafting feature posts your notes to `/api/draft`, a serverless function
that calls Claude (`claude-opus-4-8`) and returns a structured planning. The
function reads your Anthropic API key from an environment variable — **the key
lives only on the host and is never sent to colleagues' browsers.**

**This requires a function-capable deploy (Vercel or Netlify via Git/CLI) — the
drag-and-drop "Netlify Drop" path does NOT run functions.**

### Vercel (simplest for functions)
1. Push this folder to a GitHub repo, import it at **https://vercel.com/new**
   (Framework preset: **Other**, no build command).
2. Project → **Settings → Environment Variables** → add
   `ANTHROPIC_API_KEY = sk-ant-...` → redeploy.
3. `api/draft.js` is served at `/api/draft` automatically.

Get an API key at **https://console.anthropic.com** → API Keys. Usage is billed
per draft (a few cents each on `claude-opus-4-8`).

### Netlify (Git or CLI)
1. Connect the repo at **https://app.netlify.com** (or run `netlify deploy` with
   the Netlify CLI) — this picks up `netlify.toml` and the function in
   `netlify/functions/`.
2. Site **Settings → Environment variables** → add `ANTHROPIC_API_KEY`.
3. `netlify.toml` already redirects `/api/draft` → the function, so the app
   calls the same path on both hosts.

> The "Draft from notes" button shows a clear error if the function isn't
> reachable (e.g. when opening the app from a local file), so the rest of the
> app still works without it.

---

## Restricting access to colleagues only

The tool has no secrets, so a public link is usually fine. If you'd rather keep
it private:

- **Cloudflare Access** (free tier) — gate the site behind Google/email login.
- **Netlify** — site-wide password protection (paid plans).
- **Vercel** — "Deployment Protection" / password (Pro plans).
- Ask me to add a **simple shared-password screen** in the app itself (quick,
  but only light protection — fine for "don't share this link" situations).

---

## Good to know

- **Each person's saved plannings live in their own browser** (localStorage), so
  the library isn't shared between colleagues. To hand a planning to someone,
  use **Open… → ⤓** to download a `.json` and send it; they **Import .json**.
- **Exports (PDF / .xlsx) are generated entirely in the browser** — nothing is
  uploaded anywhere.
- After you change files, hosts may cache them briefly; the configs here send
  `no-cache` for HTML/JS/CSS so updates show up on refresh.
