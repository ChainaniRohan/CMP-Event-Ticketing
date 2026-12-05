# Vercel Deployment Guide – Hotel CM Park New Year Bash 2027

The repository includes [`vercel.json`](./vercel.json) with SPA fallback rewrites (`/booking` and `/scanner`) and `Permissions-Policy: camera=(self)` so mobile browsers can access the camera over HTTPS.

## 1. Push Code to Git Repository

Push this project to GitHub, GitLab, or Bitbucket.

## 2. Create Project in Vercel

1. Go to [Vercel](https://vercel.com) and import the repository.
2. Confirm build settings:
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`

## 3. Configure Environment Variables

Add the following **Environment Variables** in Vercel Project Settings (for Production/Preview as needed):

- `VITE_SUPABASE_URL` = `https://YOUR_PROJECT_REF.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` = `YOUR_SUPABASE_PUBLISHABLE_KEY`

*(Leave these unset if deploying a Demo Mode preview.)*

> **Security Reminder:** Never add `SUPABASE_SERVICE_ROLE_KEY`, `FRONT_OFFICE_ACCESS_CODE`, or `GATE_SCANNER_ACCESS_CODE` to Vercel frontend `VITE_*` variables. Those belong exclusively in Supabase Edge Function secrets.

## 4. Deploy & Verify

1. Trigger deployment.
2. Open `https://your-domain.vercel.app/booking` on desktop/tablet and unlock with the Front Office access code.
3. Open `https://your-domain.vercel.app/scanner` on an Android/iOS mobile device over **HTTPS**, unlock with the Gate Scanner access code, allow camera permission, and scan a generated QR ticket.
