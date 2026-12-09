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

1. Go to **console.cloud.google.com** and sign in with the Google account that holds your calendar and contacts. Accept the terms if asked.
2. Top bar → project picker → **New project** → name it `Stone Table Desk` → **Create**, then make sure it's selected in the top bar.
3. **APIs & Services → Library**: search for **Google Calendar API** → **Enable**. Go back, search for **People API** → **Enable**.
4. **Google Auth Platform** (search for it in the top search bar) → **Get started**:
   - **App information**: app name `Stone Table Desk`, user support email: yours → **Next**.
   - **Audience**: **External** → **Next**.
   - **Contact information**: your email → **Next** → tick the agreement → **Continue** → **Create**.
5. Still in Google Auth Platform → **Audience** → under **Test users** → **Add users** → your own Gmail address → **Save**. Leave the app in **Testing**: that needs no verification by Google, and only the test users you list can ever use it.
6. **Clients** → **Create client**:
   - **Application type**: **Web application**, name `Stone Table Desk website`.
   - **Authorised JavaScript origins** → **Add URI** → `https://stonetabletech.github.io` (exactly this: no slash or path at the end). No redirect URIs are needed.
   - **Create**, then copy the **Client ID** (it ends in `.apps.googleusercontent.com`). No client secret is needed; ignore it.
7. In the app: **More → Settings → Google Calendar & Contacts** → paste the Client ID (you only do this once; your other devices get it through cloud sync) → **Connect Google**.
   - Google warns **"Google hasn't verified this app"**: that's expected for your own Testing app → **Continue**.
   - On the permissions screen, **tick every box** (Calendar and Contacts) → **Continue**. The app tells you if one was missed.
8. Then:
   - **Load my calendars**: choose where bookings go, and tick your personal and family calendars so they count as busy time.
   - **Load contact labels**: pick (or first create in Google Contacts) a label such as `Clients`.
   - **Import contacts…**: bring your existing clients in.

**Which devices to connect:** your **phone**, always. Bookings, changes and cancellations made on any computer reach Google Calendar through any connected device (after about a minute), and events can't be duplicated. Connect your **own computer** too if you want to see your personal calendar there. On **someone else's** computer, don't: Google stays signed in in that browser after you sign out of Stone Table Desk.

> Google's sign-in lasts about an hour at a time. When it expires the app asks you to tap **Reconnect** (usually no password needed). Anything booked in the meantime is queued and sent automatically.
>
> For development on your own PC, also add `http://localhost:5173` as an authorised JavaScript origin.

## 6. Cloud sync (backup + use on more than one device)

1. Create a free account at **supabase.com** (signing in with GitHub is easiest) → **New project**.
   - **Organization**: create one called `Stone Table Tech Solutions`, plan **Free**.
   - **Project name**: `stone-table-desk`. **Database password**: click **Generate a password** and save it in your password manager (the app never needs it).
   - **Region**: an EU region such as **Frankfurt** or **Ireland** (there is no South African region; the EU's GDPR is generally regarded as adequate protection under POPIA when clients' personal details are stored abroad).
   - Click **Create new project** and wait a minute or two.
2. **SQL Editor → New query** → open [`supabase/migrations/0001_sync.sql`](../supabase/migrations/0001_sync.sql) on GitHub, click the **copy** button (top right of the file), paste it into the editor → **Run**. If Supabase warns about "destructive operations", that is the script safely replacing its own rules: click **Run this query**. You should see "Success. No rows returned".
3. **Authentication → Sign In / Providers → Email**: keep Email on, and switch **Confirm email** off → **Save** (you are the only user, and the confirmation link would not open the app correctly).
4. Copy two things into a note on your phone:
   - **Project URL**: **Project Settings → Data API** (looks like `https://abcdefgh.supabase.co`). Copy only up to `.supabase.co`, not any `/rest/v1/` after it (the app now trims that off for you).
   - **Publishable key**: **Project Settings → API Keys** (starts with `sb_publishable_`; older projects show an **anon public** key starting `eyJ` instead). **Never** copy the *secret* / *service_role* key; the app refuses it.
5. In the app on your phone: **More → Settings → Cloud sync & backup** → paste the URL and key → enter your email and a strong new password → **Create account** → tick **Sync this device**.
6. Back in Supabase, lock the door behind you: **Authentication → Sign In / Providers** → switch **Allow new users to sign up** off → **Save**. (Your account keeps working; nobody else can create one.)
7. **Make the website open with a sign-in page on any computer**: put the Project URL and publishable key in [`apps/web/.env.production`](../apps/web/.env.production) (both are designed to be public; your data is protected by your password and the database's security rules) and publish. From then on, any browser (your laptop, your PC, someone else's computer) just shows **email + password**.
   - On **your own** computer, tick **This is my own computer: keep me signed in**.
   - On **someone else's** computer, leave it unticked: closing the browser, or 30 minutes without use, signs you out and erases everything from that browser. A private / incognito window is safer still.
   - **Sign out of this device** (Settings → Cloud sync & backup) only signs out that one device; your phone stays signed in. It won't erase a device that still has changes waiting to upload.

Changes appear on your other open devices within a second or two (live updates), and every device also catches up whenever it opens, every 30 seconds while open, after changes, and the moment it's back online. A device signing in for the first time downloads before it uploads, and takes the business settings from the cloud, so it can never replace your phone's work with blank defaults. To check it worked: Supabase → **Table Editor → records** shows a row for each client, job, invoice and so on.

> **Already ran the SQL script before live updates existed?** Run it once more (SQL Editor → paste → Run). It's safe to re-run and switches on live updates for the `records` table.

> The free plan pauses a project after about a week with no activity. Normal daily use keeps it awake; if it ever pauses, open the project in Supabase and click **Restore**. Nothing is lost, and the phone keeps working offline in the meantime.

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
