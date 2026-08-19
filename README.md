# DailyTrack — Habit & Study Tracker

A static site (no Node server needed) backed entirely by Supabase for
authentication and the database. Deploys as plain HTML/CSS/JS to any
static host.

## Files

```
habit-tracker-app/
├── index.html          Login / sign up page
├── dashboard.html       Main app (habits, timer, lectures, charts)
├── css/style.css        All styling (light blue theme)
├── js/supabase-client.js  Your Supabase project keys go here
├── js/auth.js            Sign up / login logic
├── js/dashboard.js       All app logic (habits, timer, subjects, charts)
└── supabase/schema.sql   Database schema — run this in Supabase once
```

## 1. Create your Supabase project

1. Go to https://supabase.com, sign in, click **New project**.
2. Pick a name, database password (save it somewhere), and region. Wait
   for it to finish provisioning (~2 min).

## 2. Set up the database

1. In the Supabase dashboard, open **SQL Editor** → **New query**.
2. Paste the entire contents of `supabase/schema.sql` and click **Run**.
   This creates every table (habits, habit_logs, subjects, lectures,
   study_sessions, quotes, profiles), turns on Row Level Security so
   each user only ever sees their own data, and sets up the
   username → email lookup used for login.

## 3. Configure email auth

1. Go to **Authentication → Providers → Email** and make sure it's
   enabled (it is by default).
2. For fast personal testing, go to **Authentication → Settings** and
   turn **off** "Confirm email" — this lets you sign up and log
   straight in without checking an inbox. Leave it on if you want the
   normal email-confirmation flow.

## 4. Connect the frontend to your project

1. In Supabase, go to **Project Settings → API**.
2. Copy the **Project URL** and the **anon public** key.
3. Open `js/supabase-client.js` and paste them in:
   ```js
   const SUPABASE_URL = "https://xxxxxxxx.supabase.co";
   const SUPABASE_ANON_KEY = "eyJhbGciOi...";
   ```

## 5. Run it locally to test

Any static server works, e.g. from inside the folder:
```bash
npx serve .
```
or just open `index.html` directly in a browser (Supabase's JS client
works fine from a local file too, but a local server avoids CORS
quirks).

Sign up with a username, email, and password on the page — that
creates your real account and password in Supabase's `auth.users`
table. There is no shared or default login; each person who signs up
gets their own account.

## 6. Deploy it online (pick one, all free)

**Netlify (easiest)**
1. Go to https://app.netlify.com/drop
2. Drag the whole `habit-tracker-app` folder onto the page.
3. Done — you get a live URL immediately.

**Vercel**
1. `npm i -g vercel` then run `vercel` inside the folder and follow
   the prompts. Or connect the folder as a GitHub repo and import it
   at https://vercel.com/new.

**GitHub Pages**
1. Push the folder to a GitHub repo.
2. Repo **Settings → Pages → Deploy from a branch**, pick `main` and
   `/ (root)`.
3. Your site is live at `https://<username>.github.io/<repo>`.

No build step is required for any of these — it's plain HTML/CSS/JS
with the Supabase client loaded from a CDN `<script>` tag.

## How the data model works

- **habits** — your list of daily habits (name + optional time label).
- **habit_logs** — one row per habit per day, so history isn't lost
  when you check things off.
- **subjects** / **lectures** — created by the "Generate" button;
  each subject holds N lecture checkboxes.
- **study_sessions** — every time you Pause or Reset the timer with
  time on the clock, that chunk is saved as a row (date, duration,
  mode, optional subject). The week chart, subject split, heatmap,
  and streak are all computed live from this table.
- **quotes** — one row per user per day for the quote of the day.

## Notes / things you may want to change later

- The study goal is hardcoded to 8 hours in `dashboard.js`
  (`FULL_GOAL_SECONDS`) and the pomodoro block to 45 minutes
  (`POMO_FOCUS_SECONDS`) — change those constants if you want
  different defaults, or turn them into a per-user setting later.
- Habit "Add" and "Remove" currently use browser `prompt()`/`confirm()`
  dialogs to keep the code simple — swap for a proper modal whenever
  you want a nicer flow.
- Row Level Security means even if someone got your anon key, they
  can only ever read/write their own rows — never anyone else's.
