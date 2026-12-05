# wishes 💌

Sorry notes, birthday wishes and letters, each at its own private link.

```
wishes.manushichoksi.com/sorry/<slug>
wishes.manushichoksi.com/birthday/<slug>
wishes.manushichoksi.com/letter/<slug>
wishes.manushichoksi.com/admin      ← your dashboard (live preview, replies, stats)
```

**How it fits together:** GitHub (code) → Cloudflare Worker (hosting and API, redeploys on every push) → Google Apps Script → Google Sheet (your data).
The browser only ever talks to the Worker. The Worker holds the Apps Script secret, so nobody can read or change your notes by calling the script directly.

```
src/worker.js          routes, admin login, API proxy
public/note.html       the page people open (all 6 designs)
public/assets/note.*   designs, music, write-back box
public/admin.html      your dashboard
public/assets/admin.js
public/index.html      landing page
apps-script/Code.gs    paste into the Google Sheet's Apps Script
wrangler.toml          Worker config + custom domain
```

## Designs

| Type | 1 | 2 |
|---|---|---|
| Sorry | **Kintsugi Heart**: a cracked heart; each note fills a crack with gold, and they can forgive or ask for time | **Sticky Notes**: a pad of notes on a desk, peeled off one by one |
| Birthday | **Scratch Card**: they scratch to reveal the wish, then confetti | **Sky Lanterns**: they release a lantern at dusk, then the wish appears |
| Letter | **Postcard**: an illustrated card that flips to your handwriting | **Journal**: a leather journal, one paragraph per page |

---

## Setup (one time, about 20 minutes)

### 1. Google Sheet + Apps Script
1. Create a new Google Sheet (e.g. *Wishes*).
2. **Extensions → Apps Script**. Delete what's there and paste in `apps-script/Code.gs`. Save.
3. Reload the sheet. A **💌 Wishes** menu appears. Click **💌 Wishes → Set up / repair sheets** and approve the permissions.
   It creates the `Notes` and `Replies` tabs and shows your **API secret**. Copy it.
4. In Apps Script: **Deploy → New deployment → ⚙ Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Deploy, then copy the **Web app URL** (ends in `/exec`).
5. Optional: **💌 Wishes → Set alert email…** (defaults to your Google account) and **Send a test alert**.

> When you change `Code.gs` later: **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The URL stays the same.

### 2. GitHub
Create a **private** repo (e.g. `wishes`) and push this folder:
```bash
git init && git add . && git commit -m "wishes"
git branch -M main
git remote add origin https://github.com/<you>/wishes.git
git push -u origin main
```

### 3. Cloudflare: auto-deploy from GitHub
`manushichoksi.com` must use Cloudflare DNS (Cloudflare → Add a site, then change the nameservers at your registrar).

1. Cloudflare dashboard → **Workers & Pages → Create → Import a repository** → connect GitHub → pick `wishes`.
2. Leave the build command empty. The deploy command is `npx wrangler deploy`. Click **Deploy**.
   From now on **every push to `main` redeploys automatically.**
3. Worker → **Settings → Variables and Secrets** → add three **Secrets**:
   | Name | Value |
   |---|---|
   | `APPS_SCRIPT_URL` | the `/exec` URL from step 1.4 |
   | `APPS_SCRIPT_SECRET` | the secret from step 1.3 |
   | `ADMIN_PASSWORD` | a long password you'll use at `/admin` |
4. The custom domain `wishes.manushichoksi.com` comes from `wrangler.toml`. Cloudflare creates the DNS record and certificate on deploy.
   If you'd rather use another subdomain, change it there.

Open **https://wishes.manushichoksi.com/admin**, log in, and make your first note.

<details><summary>Alternative: deploy with GitHub Actions instead</summary>

Use this only if you're not using "Import a repository" above. Don't use both.
Add repo secrets `CLOUDFLARE_API_TOKEN` (template: *Edit Cloudflare Workers*) and `CLOUDFLARE_ACCOUNT_ID`, then create `.github/workflows/deploy.yml`:
```yaml
name: Deploy
on: { push: { branches: [main] } }
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: cloudflare/wrangler-action@v3
        with:
          apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
```
</details>

---

## Using it
- **New note** in `/admin`: pick the type and design, write their name and your messages. The preview updates as you type.
  **Save** copies the link. **WhatsApp** opens a ready-to-send message.
- **Link**: built from their name plus a random ending (`riya-k3m9`). You can edit it.
  If someone opens `/birthday/x` for a note that's actually a letter, it quietly switches to `/letter/x`.
- **Link is live** off = the page shows "Nothing here just yet". Nothing is deleted.
- **Song**: a Google Drive link to an MP3 shared as *Anyone with the link*, or any direct `.mp3` URL.
  You can also put files in `public/songs/` and use `/songs/name.mp3`. It starts on their first tap; there's a ♪ button to mute.
- **Stats**: each note shows how many times it was opened, how far they got, and what they chose. Opens while you're logged in to `/admin` on that browser don't count.
- **Write back**: at the end they can message you. You get an email, and it appears under **Replies**.
  Type a reply there; they'll see it the next time they open their link.
- You can also edit the `Notes` sheet directly. The dashboard reads from it.

## Local development
```bash
npm install
printf 'APPS_SCRIPT_URL="https://script.google.com/macros/s/…/exec"\nAPPS_SCRIPT_SECRET="…"\nADMIN_PASSWORD="…"\n' > .dev.vars
npm run dev        # http://localhost:8787  (admin at /admin)
```
