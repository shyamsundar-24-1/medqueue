# CareConnect — Dev & Production Deployment Guide (Vercel + Supabase)

This project uses:
- **GitHub Repository**: `https://github.com/shyamsundar-24-1/medqueue.git`
- **`dev` branch** → triggers **Vercel Preview / Dev Deployment**
- **`main` branch** → triggers **Vercel Production Deployment**
- **Supabase** → PostgreSQL database, RLS policies, RPCs, and Edge Functions

> **Typical Vercel Deploy Time:** Once you run `git push`, Vercel typically builds and deploys this Vite React app in **30 to 60 seconds**.

---

## Step 1: Pre-Deploy Checks (Run Locally)

Before pushing to either `dev` or `main`:

```powershell
cd c:\Users\hp\Desktop\medqueue-indore
npm run lint
npm run test:unit
npm run build
```

Verify all 3 finish cleanly (`build` exit code `0`, `test:unit` all passing).

---

## Step 2: Apply Pending Supabase SQL Migrations

Always run any new `.sql` files in `supabase/migrations/` in your **Supabase SQL Editor** (in filename order) **before** testing or promoting to production:

For the current release, make sure these migrations are applied:
1. `supabase/migrations/20261202000024_enforce_verified_clinic_booking.sql`
2. `supabase/migrations/20261202000025_cross_clinic_conflict_and_parallel_queue.sql`
3. `supabase/migrations/20261202000026_enforce_accepted_receptionist_rls.sql`

*(Tip: If you use separate Dev and Prod Supabase projects, run the SQL migrations on **Dev Supabase** first, verify on Dev Vercel, then run them on **Prod Supabase** before pushing `main`.)*

---

## Step 3: Deploy to Dev / Preview Vercel (`dev` branch)

Make sure you are on `dev` and have committed your changes:

```powershell
cd c:\Users\hp\Desktop\medqueue-indore
git status
git checkout dev
git add -A
git commit -m "your commit message"
git push origin dev
```

*(Note: Changes from the latest session are already committed locally on `dev`, so for this release you only need `git push origin dev`.)*

### Verify Dev Deployment
1. Open the **Vercel Dashboard** → your project → **Deployments** (or the GitHub commit status).
2. Wait **~30–60 seconds** for the Preview build on `dev` to turn **Ready**.
3. Open the **Dev / Preview URL** and run through `MANUAL_TESTING_GUIDE.md`.

---

## Step 4: Promote to Production Vercel (`main` branch)

Only after Dev Vercel verification succeeds (and Prod Supabase migrations/env vars are ready):

```powershell
cd c:\Users\hp\Desktop\medqueue-indore
git checkout main
git pull origin main
git merge dev
git push origin main
```

Then switch back to `dev` so future work stays off `main`:

```powershell
git checkout dev
```

### Verify Production Deployment
1. In **Vercel Dashboard → Deployments**, wait **~30–60 seconds** for the `main` Production build to turn **Ready**.
2. Confirm **Environment Variables** in **Vercel → Settings → Environment Variables** (`Production` & `Preview`):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - Any Razorpay public key env var if configured.
3. Open the Production domain and run a quick smoke test (Landing Page load, Doctor search, Sign In).

---

## Step 5: Rollback (If Needed)

- **Instant Vercel Rollback**: In **Vercel Dashboard → Deployments**, open the `...` menu on the previous working Production deployment and click **Instant Rollback**.
- **Git Rollback**:
  ```powershell
  git checkout main
  git revert <bad-commit-sha>
  git push origin main
  ```
