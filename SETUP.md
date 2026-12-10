# MineManager XPL — Setup Guide
**Celestium Corporate Ltd | Njeni, Zimbabwe**

---

## Step 1 — Install Node.js

Download from **https://nodejs.org** — choose the LTS version (v20+).
After installing, open a new terminal and confirm:
```
node --version
npm --version
```

---

## Step 2 — Install Dependencies

Open a terminal in this folder (`C:\Users\LENOVO\MineManager XPL`) and run:
```
npm install
```

This downloads React, Tailwind, Supabase, jsPDF, Recharts, and all other packages (~2 minutes).

---

## Step 3 — Run in Demo Mode (No Supabase needed)

```
npm run dev
```

Open **http://localhost:5173** in your browser.

The app runs fully in **Demo Mode** — all data is stored in the browser's localStorage.
Log in with any demo account (password: `demo1234`):

| Name | Email | Role |
|------|-------|------|
| Earl | earl@celestium.zw | Owner |
| Piyo Chiradza | piyo@celestium.zw | Mine Manager |
| Kenneth | kenneth@celestium.zw | Shift Supervisor |
| Thomas | thomas@celestium.zw | HSE Officer |
| Tirika | tirika@celestium.zw | Metallurgist |
| Cloudias | cloudias@celestium.zw | HR/Admin |

---

## Step 4 — Connect Supabase (Production)

1. Create a project at **https://supabase.com**
2. SQL Editor → paste and run `supabase/setup_all.sql` (schema, seed data, security rules)
3. SQL Editor → open `supabase/create_accounts.sql`, replace `PASTE_DEFAULT_PASSWORD_HERE` with the default password, run it.
   Do not save the query and never commit the password.
4. Put the project URL and publishable key in `src/lib/supabase.js` (fallbacks) or in `.env.local`:

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-key
```

Never put the service role / secret key in any `VITE_` variable or in the repo.

### Accounts and access

| Login | Role | Access |
|---|---|---|
| manager@celestium.zw | Manager | Everything, incl. Gold Room and user management |
| engineer@celestium.zw | Engineer | Shift handover + production, maintenance, equipment, HSE, regulatory, reports, own attendance; can raise purchase requests |
| finance@celestium.zw | Finance | HR (employees, payroll, leave, notes), procurement + spend, hire billing, reports; shift view only |
| goldroom@celestium.zw | Goldroom | Gold Room, shift/production view |

The UI rules live in `src/lib/roles.js`; the database rules in `supabase/harden_rls.sql`.

---

## Step 5 — Build for Production (PWA)

```
npm run build
```

The `dist/` folder contains the installable PWA.

### Hosting: Cloudflare Pages (current)

The live app is a Cloudflare Pages project (`minemanager-xpl`) connected to this
GitHub repo. Every push to `main` deploys to production; other branches and PRs
get preview URLs.

| Setting | Value |
|---|---|
| Framework preset | None (Vite) |
| Build command | `npm run build` |
| Output directory | `dist` |
| Env `NODE_VERSION` | `20` |
| Env `VITE_SUPABASE_URL` | the Supabase project URL |
| Env `VITE_SUPABASE_ANON_KEY` | the Supabase publishable (anon) key |

Only public values go in these env vars: Vite bundles every `VITE_*` value into
the browser. Never add the service role key.

Client routes (e.g. `/shift/production`) work without a redirect rule: Pages
serves `index.html` for unknown paths when the build has no `404.html`.
`public/_headers` keeps `sw.js` and `index.html` uncached so installed PWAs
pick up new deploys.

After moving hosts, add the new site URL in Supabase under
Authentication > URL Configuration (Site URL / Redirect URLs) if password
reset or magic links are used.

`netlify.toml` is kept for the old Netlify site until it is shut down.

Once deployed, users can install it to their home screen on Android/iOS.

---

## PWA Icons

Replace the placeholder files in `public/icons/` with real PNG icons:
- `icon-192.png` — 192×192px, navy background with gold M
- `icon-512.png` — 512×512px, same design

---

## Module Summary

| Module | Path | Access |
|--------|------|--------|
| Dashboard | `/` | All roles |
| Shift Handover | `/shift` | All roles |
| Production Log | `/shift` → Production tab | Owner, Mine Mgr, Shift Sup |
| HR | `/hr` | Owner, Mine Mgr, HR/Admin |
| Operations | `/operations` | Owner, Mine Mgr, Shift Sup |
| Compliance | `/compliance` | Owner, Mine Mgr, HSE, Shift Sup |
| Gold Room | `/goldroom` | Owner, Mine Mgr, Metallurgist ONLY |

---

## Key Behaviours

- **Offline**: Works without internet — data auto-syncs when connection returns
- **Auto-save**: All forms save a draft every 30 seconds
- **SI 91**: Must be confirmed on the Dashboard before shift data entry
- **Voice Input**: Tap the microphone icon on any text field (Chrome/Android)
- **PDF Export**: Reports generated client-side, no server needed
- **Gold Room**: All records are locked on submission, no drafts allowed
