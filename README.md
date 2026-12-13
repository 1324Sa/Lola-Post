# Lola Post

**Write once. Schedule it. Publish everywhere.**
One app to connect your social accounts, write a post (text, photos, videos), adjust it per network, and have it go out at the exact date and time you choose, weeks ahead if you like.

By **Saleh Khaled Saleh Alzhrani** · [github.com/1324Sa](https://github.com/1324Sa)

| Network | How it connects | What it can post |
|---|---|---|
| X (Twitter) | Sign in (OAuth) | Text, up to 4 images or 1 video |
| LinkedIn | Sign in (OAuth) | Text, images, 1 video (personal profile) |
| YouTube | Sign in with Google | 1 video + title + description |
| Facebook Page | Sign in with Facebook | Text, images, 1 video |
| Instagram (Business/Creator) | Sign in with Instagram | Photo, Reel, carousel (up to 10) |
| Threads | Sign in with Threads | Text, images, video, carousel |
| Telegram channel | Bot token | Text, photos, videos, albums |
| Discord channel | Webhook link | Text + files |
| Bluesky | App password | Text + up to 4 images |
| Mastodon | Access token | Text + up to 4 files |

## What it does

- **Compose**: pick accounts, write once, optionally customize the text per account, drag in photos/videos, see a live preview and character counter for each network. Problems (text too long, Instagram without a photo...) are shown *before* you schedule.
- **Schedule**: “Tomorrow 13:00”, “+1 week”, or any date and time. The server checks every 15 seconds and publishes on time, even when your phone and computer are off (when hosted online).
- **Calendar**: month view of everything planned and published. Click a day to plan a post for it.
- **Queue**: upcoming posts by day, with Edit / Send now / Duplicate / Delete.
- **Published**: every post with a **View post ↗** link per account; failures show the reason and a **Retry failed** button (accounts that already succeeded are never posted twice).
- **Accounts**: connect, reconnect, remove. Logins are refreshed automatically where the network allows.
- **Phone app**: open it in Chrome on Android → ⋮ → *Install app*.
- Security: the app is password-protected and every account login is stored encrypted (AES-256).

---

## 1. Try it on your computer (5 minutes)

1. Install **Node.js 20+** from nodejs.org.
2. In the project folder: copy `.env.example` to `.env`, set `APP_PASSWORD`.
3. Double-click **`start-lola.bat`** (Windows) or run `npm install` then `npm start`.
4. Open **http://localhost:3000**.

Telegram, Discord, Bluesky and Mastodon work right away (Accounts → Connect). The others need a developer app first (section 3).
On your computer, posts only go out while it is on, and Instagram/Threads need the online version, so for daily use put it online.

## 2. Put it online (free): Render + GitHub

You already use Render, so this is the same flow as Lola Convert.

1. **Code repo**: upload this folder to a new GitHub repo, e.g. `1324Sa/lola-post` (public is fine: there are no secrets in the code).
2. **Data repo**: create a **private** empty repo `1324Sa/lola-post-data` (add a README so it has a `main` branch).
   Create a fine-grained token: GitHub → Settings → Developer settings → Fine-grained tokens → *Only select repositories: lola-post-data* → Permissions: **Contents: Read and write**.
   *Why: Render's free plan wipes its disk on every restart; Lola Post saves your posts, media and (encrypted) logins into this private repo instead.*
3. **Render**: New → **Blueprint** → choose `lola-post`. Fill in:
   - `BASE_URL` = your Render address, e.g. `https://lola-post.onrender.com`
   - `APP_PASSWORD`, `GITHUB_SYNC_REPO=1324Sa/lola-post-data`, `GITHUB_SYNC_TOKEN`
   - `APP_SECRET` and `CRON_KEY` are generated for you. **Copy `CRON_KEY`.** Never change `APP_SECRET` later.
4. **Pinger**: in the `lola-post` repo → Settings → Secrets and variables → Actions → add `LOLA_URL` (your Render address) and `CRON_KEY` (same value). Then Actions tab → enable workflows. It wakes the server every 5 minutes.

> **Timing honesty:** on the free plan the server can fall asleep, and GitHub's 5-minute timer is sometimes late, so a post *can* go out a few minutes after its time. For exact-to-the-minute publishing, use an always-on server: Render's paid Starter plan, or any VPS / Oracle Cloud free VM with the included `Dockerfile` (`docker run -p 3000:3000 -v lola:/app/data --env-file .env lola-post`). Then you don't need the GitHub data repo or the pinger.

Open **Settings** in the app: it lists the exact *Redirect URL* to paste into each developer app below.

## 3. Connect each network

Redirect URL pattern: `https://YOUR-ADDRESS/oauth/<network>/callback` (shown in Settings). After adding keys on Render, it redeploys; then Accounts → Connect.

### X (Twitter)
1. developer.x.com → create a Project + App. **User authentication settings**: OAuth 2.0, type *Web App (confidential client)*, permissions *Read and write*, Callback = `.../oauth/x/callback`, Website = your address.
2. Copy **Client ID / Client Secret** → `X_CLIENT_ID`, `X_CLIENT_SECRET`.
3. **Cost:** the X API is now pay-per-use. Buy a small amount of credits in the developer console. Each post costs a little; posts that contain a link cost much more than plain posts (check the current prices in the console).

### LinkedIn (personal profile)
1. linkedin.com/developers/apps → Create app (it asks for a LinkedIn Page; you can create a simple one for yourself).
2. **Products** tab → add **Sign In with LinkedIn using OpenID Connect** and **Share on LinkedIn**.
3. **Auth** tab → Redirect URL `.../oauth/linkedin/callback`. Copy Client ID/Secret → `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`.
4. LinkedIn logins last ~60 days. Lola Post warns you 10 days before; click **Reconnect** (one click).

### YouTube
1. console.cloud.google.com → new project → enable **YouTube Data API v3**.
2. OAuth consent screen: External, add yourself as a **Test user**. Credentials → OAuth client ID → *Web application* → redirect `.../oauth/youtube/callback`.
3. Copy → `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
4. **Important:** Google makes videos uploaded by *unverified* API projects **private** until the project passes Google's YouTube API audit (free form, in the API console). Until then, uploads arrive as private and you can make them public in YouTube Studio. Also, while the consent screen is in *Testing*, Google may ask you to reconnect weekly; set it to *In production* to avoid that.

### Facebook Page, Instagram, Threads (one Meta app)
1. developers.facebook.com → Create app → use cases: **Manage everything on your Page**, **Manage messaging & content on Instagram** (*Instagram API with Instagram login*), **Access the Threads API**.
2. Facebook Login → redirect `.../oauth/facebook/callback` → keys from App settings → Basic → `META_APP_ID`, `META_APP_SECRET`.
3. Instagram → *API setup with Instagram login* → business login settings → redirect `.../oauth/instagram/callback` → copy the **Instagram app ID/secret** → `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`. Your Instagram must be a **Professional** (Business or Creator) account. Images must be **JPEG**.
4. Threads use case → settings → redirect `.../oauth/threads/callback` → Threads app ID/secret → `THREADS_APP_ID`, `THREADS_APP_SECRET`. Add your Threads account as a tester (App roles) and accept the invite in Threads → Settings → Account → Website permissions.
5. The app can stay in **Development mode**: that works for your own accounts as app admin/tester. App Review is only needed to let other people use it.

### Telegram
1. In Telegram, talk to **@BotFather** → `/newbot` → copy the token.
2. Add the bot to your channel as **Administrator** with *Post messages*.
3. Accounts → Connect Telegram → token + `@yourchannel`.

### Discord
Channel → Edit → Integrations → Webhooks → New webhook → Copy URL → Accounts → Connect Discord.

### Bluesky
bsky.app → Settings → Privacy and security → **App passwords** → add → paste with your handle. (Images only, each under 1 MB.)

### Mastodon
Your instance → Preferences → Development → New application (scopes `write:statuses write:media`, plus `read:accounts`) → copy *Your access token*.

### Not included: TikTok
TikTok's posting API needs a company app audit; until approved, posts can only be private. It can be added later the same way.

## 4. Android app (APK)

Every push to `android-app/` (or Actions → **Build Android APK** → Run workflow) builds **LolaPost.apk** and puts it on the repo's **Releases** page, the same way as Director Jobs.
Latest version, always: `https://github.com/1324Sa/Lola-Post/releases/latest/download/LolaPost.apk`

- The APK opens your online Lola Post server. If the `LOLA_URL` secret is set (the same one the pinger uses), the address is built in; otherwise the app asks for it on first launch. You can change it later in Settings → Phone app.
- Connect **YouTube** from a normal browser (computer or Chrome), not inside the APK: Google blocks sign-in inside apps. The other networks can be connected from the app or the browser, and once an account is connected it works everywhere.
- Optional: add `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEYSTORE_ALIAS` secrets (the same as Director Jobs) so new versions install over the old one without uninstalling.

---

## How it works (for developers)

```
server.js               Express server: login, API, OAuth, media, static front end
lib/scheduler.js        every 15 s publishes due posts; refreshes tokens hourly
lib/store.js            JSON database + media folder, optional GitHub sync
lib/crypto.js           AES-256-GCM for tokens, HMAC sessions, PKCE
lib/platforms/*.js      one file per network: connect, refresh, validate, publish
public/                 the web app (plain HTML/CSS/JS, installable PWA)
android-app/            Capacitor Android wrapper -> LolaPost.apk (built by .github/workflows/android-apk.yml)
.github/workflows/pinger.yml   wakes the server every 5 min
```
Each platform module exports `authUrl / callback` (OAuth) or `connect` (token), plus `validate`, `publish` and optional `refresh`, so adding a network means adding one file and listing it in `lib/platforms/index.js`.

Testing without real accounts: start with `ENABLE_DEMO=1` to get a fake “Demo” network that writes to `data/demo-outbox.log` (type `fail` in its form to test error handling).
