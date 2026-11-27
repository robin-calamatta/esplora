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

## Deploy (Oracle Always Free + Docker + Cloudflare + GitHub Actions, $0/month)

| Piece | Service | Why |
|---|---|---|
| Server | **Oracle Cloud Always Free** ARM VM (2 OCPU / 12 GB) | Always on, never sleeps |
| Run and self-heal | **Docker Compose** (`docker-compose.prod.yml`) | Restarts after crashes and reboots. `autoheal` restarts the app if `/healthz` fails |
| Address and HTTPS | **DuckDNS** (free subdomain) + **Caddy** (free Let's Encrypt certificates, auto-renewed) | `https://esplora.duckdns.org` at no cost |
| Auto-deploy and test | **GitHub Actions** (`.github/workflows/deploy.yml`) | Every push to `main` deploys, waits for healthy, then runs the full smoke test |
| Backups | **Litestream → Cloudflare R2** (free 10 GB) | Every DB change copied off-server within about 10 s, and restored automatically on a fresh server |
| Monitoring | **UptimeRobot** (free) on `/healthz` | Emails or texts you if it goes down |

Everything here is free. A custom domain is optional.

### 1. Create the server (Oracle)
1. Sign up at cloud.oracle.com with home region **Canada Southeast (Toronto)**. Optionally upgrade to Pay As You Go to stop idle reclamation, and add a $1 budget alert under **Billing → Budgets**.
2. Go to **Compute → Instances → Create**:
   - Image: Ubuntu 24.04
   - Shape: `VM.Standard.A1.Flex`, **2 OCPU / 12 GB** (must say *Always Free-eligible*)
   - Boot volume: 100 GB
   - Paste your SSH public key.
3. From your PC, run `ssh ubuntu@<public-ip>`.

### 2. Set up the server (one script)
```bash
curl -fsSLO https://raw.githubusercontent.com/<you>/esplora/main/deploy/setup-server.sh   # private repo? paste the file with nano instead
bash setup-server.sh git@github.com:<you>/esplora.git
```
The script:
- updates Ubuntu and turns on automatic security updates
- installs Docker
- adds 2 GB of swap
- makes a **deploy key** and pauses so you can add it to GitHub (**repo → Settings → Deploy keys**, read-only)
- clones the repo to `~/esplora`

### 3. Free address and HTTPS (DuckDNS + Caddy)
1. Go to **duckdns.org** and sign in with GitHub or Google. Add a subdomain such as `esplora`, set **current ip** to your server's public IP, and click **update ip**. You now have `esplora.duckdns.org`, free.
2. **Open ports 80 and 443 in Oracle:**
   1. Go to **Networking → Virtual cloud networks → esplora-vcn → Security** (or **Security Lists**) **→ Default Security List → Add Ingress Rules**.
   2. Set **Source CIDR** to `0.0.0.0/0`, **IP Protocol** to TCP, and **Destination port range** to `80,443`. Click **Add**.
3. **Open the same ports on the server itself** (Oracle's Ubuntu image blocks them by default):
   ```bash
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```
4. In `.env`, set `DOMAIN=esplora.duckdns.org` and `PUBLIC_URL=https://esplora.duckdns.org`. Caddy gets a free Let's Encrypt certificate on first start and renews it automatically.

**Using your own domain later:** point an A record at the server IP and change `DOMAIN`. Or, if the domain is on Cloudflare, run with `--profile tunnel` and a `TUNNEL_TOKEN`, then remove the `caddy` service.

### 4. Backups (Cloudflare R2)
Go to **R2 → Create bucket** and name it `esplora-backups`. Then **Manage API tokens → Create**, with Object Read & Write on that bucket. Note:
- Access Key ID
- Secret
- Endpoint: `https://<account-id>.r2.cloudflarestorage.com`

### 5. Google sign-in
1. Go to console.cloud.google.com → **APIs & Services**. On the **OAuth consent screen**, choose External, fill it in and **Publish**.
2. Go to **Credentials → OAuth client ID → Web application**:
   - **Authorized JavaScript origins:** `https://esplora.yourdomain.com` (and `http://localhost:5173`, `http://localhost:8080` for development)
   - **Authorized redirect URIs:** `https://esplora.yourdomain.com/api/auth/google/redirect`
3. Copy the Client ID.

### 6. Fill in secrets and start it
On the server, run `nano ~/esplora/.env` and set:
- `PUBLIC_URL=https://esplora.yourdomain.com`
- `JWT_SECRET`: generate with `openssl rand -hex 48`
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: generate with `docker run --rm node:22-alpine npx -y web-push generate-vapid-keys`
- `VAPID_SUBJECT=mailto:you@yourdomain.com`
- `GOOGLE_CLIENT_ID`
- `TUNNEL_TOKEN`
- `LITESTREAM_BUCKET`, `LITESTREAM_ENDPOINT`, `LITESTREAM_ACCESS_KEY_ID`, `LITESTREAM_SECRET_ACCESS_KEY`
- `ADMIN_TOKEN`: any long random string
- Deal API keys when you have them

Save and exit (Ctrl+O, Enter, Ctrl+X). Then start everything:
```bash
newgrp docker
cd ~/esplora && docker compose -f docker-compose.prod.yml up -d --build
docker logs -f esplora     # expect "[backup] … ON" and "[engine] … items"; Ctrl+C to stop watching
```
Open `https://esplora.yourdomain.com`.

### 7. Auto-deploy from GitHub
1. On your PC, make a key just for GitHub Actions: `ssh-keygen -t ed25519 -f $HOME\.ssh\esplora_actions -N '""'`
2. Put its **public** half on the server: `echo "<contents of esplora_actions.pub>" >> ~/.ssh/authorized_keys`
3. In GitHub, go to **repo → Settings → Secrets and variables → Actions**:
   - **Secrets:** `SSH_HOST` = server IP, `SSH_USER` = `ubuntu`, `SSH_KEY` = the **private** key (`Get-Content $HOME\.ssh\esplora_actions`)
   - **Variables:** `SITE_URL` = `https://esplora.yourdomain.com` (turns on the live smoke test after each deploy)
4. Push any commit, or go to **Actions → Deploy → Run workflow**. A green run means the site is deployed, healthy, and every feature passed.

### 8. Monitoring
On uptimerobot.com, create an HTTP(s) monitor for `https://esplora.yourdomain.com/healthz` every 5 minutes, with email or SMS alerts.

### Day-to-day
- **Ship a change:** `git push`. GitHub deploys and tests it.
- **Logs:** `docker logs --tail 200 esplora`
- **Restart:** `docker compose -f docker-compose.prod.yml restart esplora`
- **Restore after disaster:**
  1. Make a new server and run steps 2 and 6 with the same `.env`.
  2. Esplora restores the newest backup from R2 on first start.
  3. Update `SSH_HOST` in GitHub.
- **Run the smoke test by hand:** `npm --prefix server run smoke -- https://esplora.yourdomain.com`

### Honest limits
- **Single server.** It restarts itself, survives reboots and redeploys, and restores from backup after a total loss. But an Oracle region outage means downtime until it recovers. In a worst-case crash, about 10 seconds of data could be lost.
- **Deploy restarts.** Each deploy restarts the app for a few seconds. Open phones reconnect on their own.

### Other ways to run it
- **Any Docker host:** use the same `docker-compose.prod.yml`.
- **Render or Fly.io:** `render.yaml` / `fly.toml` are included. Use always-on paid instances.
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
