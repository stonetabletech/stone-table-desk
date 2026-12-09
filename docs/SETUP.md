# Setup guide — step by step

Do these in order. Steps 1–4 get the app running on your phone. Steps 5–7 switch on Google, the cloud and AI. Step 9 is the Play Store.

---

## 1. Install the tools on your PC (once)

Open **PowerShell** (Start menu → type "PowerShell") and run each line. Accept the prompts.

```powershell
winget install OpenJS.NodeJS.LTS
```

```powershell
winget install Git.Git
```

Close PowerShell and open it again so it finds the new tools. Check them:

```powershell
node --version; git --version
```

Tell Git who you are (this name and email appear on your saved changes; GitHub shows them publicly if the repository is public):

```powershell
git config --global user.name "Your Name"
```

```powershell
git config --global user.email "you@example.com"
```

## 2. Run the app on your PC

In PowerShell, go to the project folder and run:

```powershell
npm install
```

```powershell
npm run dev
```

Open **http://localhost:5173** in Chrome. Press `Ctrl+C` in PowerShell to stop it.

## 3. Put the code on GitHub (your online copy, with automatic publishing)

1. Create a free account at **github.com** (use your business email).
2. Click **+** (top right) → **New repository**.
   - Name: `stone-table-desk`
   - **Public** or **Private**: free GitHub Pages hosting needs a *public* repository. Only the code is public. Your clients' data is never in the repository, because it lives on your phone and in your own Supabase project. If you want the code private as well, either pay for GitHub Pro (Pages then works on private repos) or host on Cloudflare Pages or Netlify, which are free and work with private repos.
   - Leave "Add a README" **unticked**, then click **Create repository**.
3. In PowerShell, in the project folder, save the code as a first version (skip this if `git log` already shows a commit):

```powershell
git add -A; git commit -m "First version of Stone Table Desk"
```

   Then connect it to GitHub (swap in your GitHub username):

```powershell
git remote add origin https://github.com/YOUR-USERNAME/stone-table-desk.git
```

```powershell
git push -u origin main
```

   A browser window asks you to sign in to GitHub the first time.
4. On GitHub, open the repository → **Settings** → **Pages** → **Source: GitHub Actions**.
5. Open the **Actions** tab and wait for "Deploy to GitHub Pages" to go green (about 2 minutes). Your app is now at:
   **`https://YOUR-USERNAME.github.io/stone-table-desk/`**

From now on, every `git push` publishes the new version automatically. Installed phones show an **Update** prompt.

## 4. Install it on your Android phone

1. Open the GitHub Pages link above in **Chrome** on the phone.
2. Tap **⋮** → **Install app** (or **Add to Home screen**).
3. Open it from the home screen. It runs full-screen and works offline.
4. In the app, go to **More → Settings → Backup, restore & storage** and tap **Protect** if it shows. This stops Android from clearing the app's storage.

Then fill in **Settings → Business details, Banking details, Rates & charging rules and Business hours**.

## 5. Google Calendar & Contacts

This gives you a free "OAuth client ID". It lets the app, and only the app, ask your Google account for permission.

1. Go to **console.cloud.google.com** and sign in with the Google account that holds your calendar and contacts.
2. Top bar → project picker → **New project** → name it `Stone Table Desk` → **Create**, then select it.
3. **APIs & Services → Library**: search for and **Enable** both **Google Calendar API** and **People API**.
4. **APIs & Services → OAuth consent screen** (also called "Google Auth Platform"):
   - User type **External** → fill in the app name (`Stone Table Desk`), your email for support and developer contact → Save.
   - **Audience / Test users** → **Add users** → add your own Gmail address. Leave the app in **Testing**; you don't need Google's verification for your own use.
5. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**
   - **Authorised JavaScript origins**: add both
     - `http://localhost:5173`
     - `https://YOUR-USERNAME.github.io`
   - Click **Create** and copy the **Client ID** (it ends in `.apps.googleusercontent.com`).
6. In the app: **Settings → Google Calendar & Contacts** → paste the Client ID → **Connect Google** → allow access.
7. Then:
   - **Load my calendars**: choose where bookings go, and tick your personal and family calendars so they count as busy time.
   - **Load contact labels**: pick (or first create in Google Contacts) a label such as `Clients`.
   - **Import contacts…**: bring your existing clients in.

> Google's sign-in lasts about an hour at a time. When it expires the app asks you to tap **Reconnect**. Anything booked in the meantime is queued and sent automatically.

## 6. Cloud sync (backup + use on more than one device)

1. Create a free account at **supabase.com** → **New project** (region: closest to you, e.g. *Cape Town* if offered, else *Frankfurt* or *London*). Save the database password somewhere safe.
2. In the project: **SQL Editor → New query** → paste everything from [`supabase/migrations/0001_sync.sql`](../supabase/migrations/0001_sync.sql) → **Run**.
3. **Authentication → Sign In / Providers → Email**: leave it on. For simplicity, switch **Confirm email** off (you are the only user).
4. **Project Settings → API**: copy the **Project URL** and the **anon public** key.
5. In the app: **Settings → Cloud sync** → paste both → **Create account** (your email and a strong password) → tick **Sync this device**.
6. On any other device, do step 5 with **Sign in** instead.

The app syncs whenever it opens, every few minutes, after changes, and the moment you're back online.

## 7. Claude AI search (optional)

The built-in search already handles questions like *"afternoon RAM upgrade in Amber Valley last year for a female client"* offline. For trickier questions:

1. Go to **console.anthropic.com** → sign up → **Billing**: add credit and set a **monthly spend limit**.
2. **API keys → Create key** → copy it.
3. In the app: **Settings → AI search** → paste the key → tick **Use Claude for search questions**.

Only the question you type or say is sent to Anthropic. Client data stays on your phone. The key is stored on that phone only.

## 8. Backups

Even with cloud sync, every month or so: **Settings → Backup → Download backup** and save the file to Google Drive. **Restore from backup** merges a file back in.

---

## 9. Google Play Store (under Stone Table Tech Solutions)

You can publish the same app to the Play Store. There are two ways.

### Option A — Trusted Web Activity (recommended to start)

This wraps the installed web app in a Play Store package that runs on Chrome. Google sign-in, the microphone, the camera and offline mode work exactly as in the PWA. Updates still come from `git push`; you don't need to resubmit to the store for every change.

1. **Play Console**: sign up at **play.google.com/console** as an **Organisation** (Stone Table Tech Solutions). This needs a free **D-U-N-S number** for the business; apply for it first, because it can take a week or more. There is a once-off US$25 fee.
   *Organisation accounts skip the rule that new personal accounts must run a 14-day closed test with 12 testers before going public.*
2. **Your own domain (strongly recommended)**, e.g. `desk.stonetable.co.za`. Point it at GitHub Pages (repo **Settings → Pages → Custom domain**). Then build with `BASE_PATH=/` by changing `deploy.yml`.
   Play needs a file at `https://YOUR-DOMAIN/.well-known/assetlinks.json` proving you own the site. A custom domain makes that easy.
3. Go to **pwabuilder.com** → enter your app's URL → **Package for stores → Android**.
   - Package ID: `za.co.stonetable.desk`
   - Keep the **signing key** it generates *very safe* (back it up in 2 places). You need it for every update.
4. PWABuilder gives you an `.aab` file and an `assetlinks.json`. Put `assetlinks.json` in `apps/web/public/.well-known/`, then push.
5. **Play Console → Create app** → upload the `.aab` → fill in the store listing, privacy policy, content rating and data-safety form → submit for review.

### Option B — Native Capacitor app (later, when you want native extras)

Useful for fingerprint unlock of the vault, auto-starting the timer when you arrive at a client, or background sync. The project already has `apps/web/capacitor.config.json`.

```powershell
npm install -D @capacitor/cli @capacitor/core @capacitor/android -w @stt/web
```

```powershell
cd apps/web; npx cap add android; npm run build; npx cap sync android; npx cap open android
```

Then build a signed bundle in **Android Studio → Build → Generate Signed App Bundle**.

> Google blocks its sign-in page inside embedded web views, so the Capacitor build needs a native Google sign-in plugin before Calendar and Contacts work there (see ROADMAP). Option A doesn't have this limitation.

---

## Updating the app later

```powershell
git pull; npm install; npm run dev
```

Make or ask for changes, then:

```powershell
git add -A; git commit -m "Describe the change"; git push
```
