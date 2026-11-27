# Esplora: deal alerts for you and your friends

Esplora is an installable web app (PWA) for phones. A Node server checks deal sources in the background on a schedule. It works out what each thing *normally* costs and pushes a notification to your phone when a price is well below that. The app also has friends, groups with shared alerts, a social feed (including a list of what friends grabbed), comments, DMs, ticket sharing and a Free-near-you section.

```
esplora/
├─ server/            Node 20+ · Express · SQLite (better-sqlite3) · web-push
│  └─ src/
│     ├─ providers/   one file per deal source (demo, ticketmaster, seatgeek, travelpayouts, duffel, liteapi, rss)
│     ├─ engine/      scheduler.js (background polling) · store.js (price history + scoring) · matcher.js (who to alert)
│     └─ routes/      account/prefs/push · deals · social (friends, groups, DMs) · feed (posts, comments, tickets)
├─ web/               React + Vite PWA (manifest, service worker with push, offline shell)
├─ Dockerfile · docker-compose.yml · render.yaml · fly.toml
└─ .env.example
```

## How "really cheap" is decided
1. Every time a source returns something, its price goes into `price_history` under a stable key (the route plus the month, the hotel, or the event).
2. **Normal price** is the median of the last 45 days of checks once there are at least 3. Before that, it falls back to the provider's own "was" or median price, then to a typical price for the category.
3. **Discount** is how far the current price sits below normal. **Score** is mostly the discount, plus small bonuses for things that are happening soon or have limited availability.
4. The matcher checks each fresh deal against every user's settings: category, distance (local things), home airport (flights), date window, who's going (solo/couple/family/group), genres and keywords. It also checks your specific watches (a route or a keyword) and each group's shared alerts.
5. A deal triggers an alert when it's at least your *min discount* below normal, or under your *max price* for that category, or free. Esplora alerts you again only if the price falls another 10%. Pushes are capped per hour (you set the cap) and respect your quiet hours. Anything over the cap still lands in the in-app inbox.

## Data sources (as of Nov 2026)
| Source | Covers | Key |
|---|---|---|
| **Ticketmaster Discovery** | concerts, sports, theatre, family shows near you, with face-value price ranges and genres | free, developer.ticketmaster.com |
| **SeatGeek** | events with the *lowest resale price* (where last-minute steals show up) | free client id |
| **Travelpayouts / Aviasales Data API** | cheapest recently seen fares from each home airport, by month | free affiliate account |
| **Duffel** | live fares for specific route watches (e.g. YYZ→LIS) | self-serve; test tokens return sandbox airlines |
| **LiteAPI** | hotel rates per city, per-hotel price history | self-serve |
| **RSS/Atom feeds** | *any* deal blog or feed: flight-deal sites, cruise last-minute pages, restaurant promos, city "free this week" listings | none, configured with `DEAL_FEEDS` |
| **Community** | members post restaurant specials, free events and anything the APIs miss | built in |
| **Sample data** | realistic sample deals whose prices move, so everything (alerts and push included) works before you add keys | `DEMO_MODE=true` |

> **Heads up:** Amadeus closed its Self-Service APIs (keys disabled July 17, 2026), and Kiwi Tequila no longer accepts self-serve sign-ups, so neither is wired in. Skyscanner and Expedia require partner approval. Packages and cruises mostly come through RSS feeds and community posts, since no open API covers them well.

**Adding a source** means writing `server/src/providers/<name>.js` that exports `{ name, label, enabled(), fetch() }`. `fetch()` returns normalized deals (`source, external_id, category, title, price, …`; see `demo.js`). Then add it to the `providers` array in `engine/scheduler.js`. Price history, scoring, matching and push all work automatically.

## Run locally
```bash
cp .env.example .env              # optional: everything has defaults
npm --prefix server install
npm --prefix web install
npm run dev:server                # API + background engine on :8080
npm run dev:web                   # Vite on :5173 (proxies /api to :8080)
```
Open http://localhost:5173, create two accounts (use a private window for the second), add each other as friends, and turn on alerts. `localhost` counts as a secure origin, so push works on your computer without HTTPS.

## Deploy (recommended production setup, $0/month)

| Piece | Service | Why |
|---|---|---|
| Server | **Oracle Cloud Always Free** ARM VM (2 OCPU / 12 GB), account upgraded to **Pay-As-You-Go** | Always-on, no sleeping. PAYG stops Oracle reclaiming "idle" free VMs, and you still pay $0 within the free limits |
| Deploys, HTTPS, restarts | **Coolify** (self-hosted) | Auto-deploys on `git push`, restarts the container if the health check fails |
| Domain, CDN, no open ports | **Cloudflare** (free) + Cloudflare Tunnel | Hides the server IP, absorbs traffic spikes and attacks, caches static files |
| Backups | **Litestream → Cloudflare R2** (free 10 GB) | Every DB change is copied off the server within about 10 s. A wiped server restores itself on the next start |
| Monitoring | **UptimeRobot** (free) on `/healthz` | Texts or emails you if the site goes down |

The only cost is a domain, about $10 to $15 a year.

### 1. Put the code in Git
```bash
unzip esplora.zip && cd esplora
git init -b main
git add .
git commit -m "Esplora: initial commit"
gh repo create esplora --private --source=. --push      # or create an empty private repo on github.com, then:
# git remote add origin git@github.com:<you>/esplora.git && git push -u origin main
```
`.gitignore` already excludes `node_modules`, `.env`, builds and database files, so no secrets get committed.

### 2. Create the server (Oracle)
1. Sign up at cloud.oracle.com and pick **Canada Southeast (Toronto)** as the home region. This can't be changed later.
2. Go to **Billing → Upgrade to Pay As You Go**. You stay at $0 inside the Always Free limits, and it stops idle reclamation.
3. Go to **Compute → Instances → Create**:
   - Image: Ubuntu 24.04
   - Shape: `VM.Standard.A1.Flex`, **2 OCPU / 12 GB**
   - Boot volume: 100 GB
   - Paste your SSH public key.

   If you get "Out of capacity", retry later or try another availability domain.
4. SSH in: `ssh ubuntu@<public-ip>`. Ubuntu images on Oracle have iptables rules that block web ports. You don't need to open anything because the Tunnel connects outbound.

### 3. Install Coolify
```bash
curl -fsSL https://cdn.coollabs.io/coolify/install.sh | sudo bash
```
For first login only, open an SSH tunnel: `ssh -L 8000:localhost:8000 ubuntu@<ip>`. Then go to http://localhost:8000 and create the admin account.

### 4. Cloudflare domain and Tunnel
1. Add your domain to Cloudflare (free plan) and switch the nameservers at your registrar.
2. Go to **Zero Trust → Networks → Tunnels → Create tunnel (cloudflared)** and copy the install token. Install the tunnel on the server:
   ```bash
   curl -L -o cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64.deb
   sudo dpkg -i cloudflared.deb && sudo cloudflared service install <TUNNEL_TOKEN>
   ```
3. In the tunnel's **Public hostnames**, add:
   - `esplora.yourdomain.com` → `http://localhost:80` (Coolify's proxy)
   - `coolify.yourdomain.com` → `http://localhost:8000` (the dashboard; protect it with **Zero Trust → Access**, email one-time PIN to you only)
4. In Cloudflare, go to **SSL/TLS → Edge Certificates** and turn on **Always Use HTTPS**. Cloudflare handles the certificate, and the tunnel encrypts traffic to the server.

### 5. Backups bucket (Cloudflare R2)
Go to **R2 → Create bucket** and name it `esplora-backups`. Then go to **Manage R2 API tokens → Create**, with Object Read & Write on that bucket. Note:
- Access Key ID
- Secret Access Key
- Endpoint: `https://<account-id>.r2.cloudflarestorage.com`

### 6. Google sign-in
1. Go to console.cloud.google.com, create a project, and open **APIs & Services → OAuth consent screen**. Choose External, add the app name, support email, logo and your domain, then **Publish app**. Basic sign-in (email and profile) doesn't need Google's review.
2. Go to **Credentials → Create credentials → OAuth client ID → Web application**:
   - **Authorized JavaScript origins:** `https://esplora.yourdomain.com` (and `http://localhost:8080`, `http://localhost:5173` for development)
   - **Authorized redirect URIs:** `https://esplora.yourdomain.com/api/auth/google/redirect` (used by the installed app)
3. Copy the **Client ID**. You don't need the client secret.

### 7. Deploy Esplora in Coolify
1. Go to **+ New → Application → GitHub App** (connect GitHub) and pick the `esplora` repo, branch `main`.
2. Set **Build pack: Dockerfile** and **Port: 8080**.
3. Set **Domain:** `http://esplora.yourdomain.com`. Use `http://` here: Cloudflare already serves HTTPS, and `https://` in Coolify causes a redirect loop through the tunnel.
4. Under **Storage**, add a volume with destination path `/data`. **Without this, every deploy wipes all accounts.**
5. Under **Environment variables**, paste everything from `.env.example` and fill in:
   - `PUBLIC_URL=https://esplora.yourdomain.com`
   - `JWT_SECRET`: from `openssl rand -hex 48`
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: from `npm --prefix server run vapid` on your machine
   - `VAPID_SUBJECT=mailto:you@yourdomain.com`
   - `GOOGLE_CLIENT_ID`
   - `LITESTREAM_BUCKET`, `LITESTREAM_ENDPOINT`, `LITESTREAM_ACCESS_KEY_ID`, `LITESTREAM_SECRET_ACCESS_KEY`
   - `ADMIN_TOKEN`: any long random string
   - Deal API keys as you get them
6. Under **Health check**, set the path to `/healthz`. Turn on **Auto deploy** so every `git push` to `main` redeploys.
7. Click **Deploy**. The logs should show `[backup] Continuous backup … is ON` and `[engine] … items`.

### 8. Prove everything works
```bash
npm --prefix server install          # once, on your machine
npm --prefix server run smoke -- https://esplora.yourdomain.com
```
This creates two throwaway accounts and checks every feature against the live site, then deletes them:
- sign-up, sign-in and a wrong-password rejection
- preferences and people search
- DMs being blocked before friendship
- friend request and accept
- a live DM through Cloudflare
- a group invite, accept and share
- save and claim
- a post, like and comment
- a community deal
- a ticket share, request and give
- notifications
- the push key
- the background engine

It ends with **All checks passed**, or tells you exactly what failed. Then sign in with Google on your phone, install the app and turn on alerts. Use **Settings → Send test alert** to check push.

### 9. Monitoring
On uptimerobot.com, create an HTTP(s) monitor for `https://esplora.yourdomain.com/healthz` every 5 minutes, with email or SMS alerts. `/healthz` checks the database too, not just that the process is alive.

### Day-to-day
- **Ship a change:** `git commit -am "…" && git push`. Coolify builds and swaps the container, and the volume and data stay.
- **Restore after disaster:** recreate the app in Coolify with the same env vars and an empty `/data` volume. On first start it restores the latest backup from R2 by itself.
- **Grow:** first raise the deal API quotas. Then move the engine into its own Coolify app with `ENGINE_ENABLED=false` on the web app. Running several web copies needs Postgres and Redis (a code change).

### Honest limits
- **No uptime guarantee.** This setup restarts itself after crashes, survives redeploys, and restores data after a total server loss, but it's still a single server. If Oracle's region has an outage, the site is down until it recovers. About 10 seconds of data could be lost in a worst-case crash.
- **Rate limits** key on the visitor's real IP via Cloudflare's `CF-Connecting-IP`, so one busy visitor can't block sign-ups for everyone.

### Other ways to run it
- **Any Docker host:** `cp .env.example .env && docker compose up -d --build`, behind HTTPS.
- **Render or Fly.io:** `render.yaml` / `fly.toml` are included. Use always-on paid instances, because free ones sleep and stop alerts.
- **Plain Node 20+:** `npm run build && npm start` under pm2 or systemd.

## Installing on phones
- **Android (Chrome):** open the site, tap the menu, choose **Install app**, then tap **Turn on price alerts**.
- **iPhone (iOS 16.4+):** open in Safari, tap **Share → Add to Home Screen**, open Esplora *from the home screen icon*, then tap **Turn on price alerts**. iOS only allows web push for apps added to the Home Screen.

Want it in the Play Store? Wrap the deployed URL as a Trusted Web Activity with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) (`bubblewrap init --manifest https://<host>/manifest.webmanifest`). For the App Store you'd need a native wrapper such as Capacitor.

## Feature map
- **Deals tab:** a *For you* list (matched to your settings, with the reason shown), plus Biggest drops, Cheapest, Soonest and Newest across flights, hotels, packages, cruises, events and food. Search. Tapping a deal opens a sheet with price history, who grabbed it, Save, Share (to your feed, a group, a friend's DMs, or outside the app) and **I grabbed it**.
- **Free tab:** free events and offers within your radius, free tickets people are giving away, and **Post a free thing**.
- **Feed:** shared deals, friends' "grabbed" posts, ticket listings, text posts, likes and comments. Filters: Everything, Grabbed, Tickets, Groups.
- **Tickets:** list tickets you can't use (free or cheap, friends-only or public). Friends get pinged. People tap **I want it**, and you choose who gets them.
- **Sign-in:** email + password, or **Continue with Google** (popup in the browser, redirect inside the installed app). Google accounts link to an existing account with the same verified email. Users can change their handle, set or change a password, and delete their account.
- **People:** search, add, accept or decline, cancel, remove friends, and share an invite link. **Groups:** create one, invite friends (they accept or decline), set shared alerts (categories, keywords, max price) so everyone gets pinged together, plus a group feed. The owner can remove members.
- **Inbox:** all alerts, plus DMs. DMs only open once a friend request is accepted. They update live (SSE) and push when the app is closed.
- **Settings:** push on/off, test alert, pings per hour, quiet hours, city search or GPS, radius, home airport, currency, date window, who's going, categories, music and event genres, keywords (events, artists, teams, places), min discount, max price per category, always-alert-for-free, route and keyword watches, saved deals, source status, profile.

## Notes and limits
- Ticketmaster price ranges are face value, not resale. SeatGeek covers resale lows.
- Each source's terms limit how its data can be shown or cached. Read them before going public, and keep affiliate markers (Travelpayouts) so booking links pay you.
- SQLite in WAL mode comfortably handles thousands of users on one box. If you outgrow it, the queries are plain SQL and port easily to Postgres.
