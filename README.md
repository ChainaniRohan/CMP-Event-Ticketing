# Hotel CM Park – New Year Bash 2027 QR Ticketing & Entry Management System

A responsive web application built for **Hotel CM Park** to manage **New Year Bash 2027** (31 December 2026, Terrace Cafe) ticket bookings, QR-based digital pass generation, and partial/full guest gate entry verification.

## Features

- **Front Office Booking (`/booking`)**
  - Staff booking form with Indian mobile validation, ticket quantity stepper, INR amount tracking, payment status (`Paid`, `Partial`, `Pending`), and notes.
  - Sequential backend Booking ID generation (`CMP-2027-0001`, `CMP-2027-0002`, ...) and cryptographically secure UUID `qr_token` generation.
  - Branded digital ticket view with QR code, **Download QR Ticket as PNG** (WhatsApp-ready), **Print Ticket**, and **Create Another Booking**.
- **Gate Entry Scanner (`/scanner`)**
  - Mobile-first camera QR scanner (`html5-qrcode`) defaulting to the rear camera, with duplicate-scan cooldown protection and manual Booking ID / token lookup backup.
  - Full support for **partial group entry** (e.g., 4 tickets purchased -> admit 2 now -> admit remaining 2 later using the same QR code).
  - Atomic PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) to prevent over-admission under simultaneous scans, plus full `entry_logs` audit trail.
- **Dual Operating Modes**
  - **Demo Mode** (automatic when `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` are unset): uses `localStorage` mock repository with full QR generation, scanning, and partial admission support, plus a visible `DEMO MODE` badge.
  - **Supabase Production Mode**: persists to Supabase PostgreSQL via Edge Functions (`verify-access`, `create-booking`, `verify-ticket`, `redeem-ticket`) protected by server-side role access codes (`FRONT_OFFICE_ACCESS_CODE` and `GATE_SCANNER_ACCESS_CODE`). Production errors fail loudly without silently falling back to Demo Mode.

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router, Lucide React
- **QR:** `qrcode` (generation + PNG export), `html5-qrcode` (camera scanning)
- **Backend:** Supabase PostgreSQL, Supabase Edge Functions (Deno), `@supabase/supabase-js`
- **Testing:** Vitest, React Testing Library, jsdom

## Quick Start (Local Demo Mode)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the development server:
   ```bash
   npm run dev
   ```
3. Open:
   - Front Office Booking: `http://localhost:5173/booking`
   - Gate Entry Scanner: `http://localhost:5173/scanner`

No Supabase credentials are needed to run and test the entire workflow in **Demo Mode**.

## Running Tests & Build Verification

```bash
npm run lint
npm test
npm run build
```

## Documentation

- [Supabase Setup Guide](./SUPABASE_SETUP.md)
- [Vercel Deployment Guide](./DEPLOYMENT.md)
