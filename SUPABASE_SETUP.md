# Supabase Setup Guide – Hotel CM Park New Year Bash 2027

This guide explains how to connect the application to your Supabase project without recreating your existing `bookings` and `entry_logs` tables.

## 1. Existing Tables Expected

The migration assumes these two tables already exist in `public`:

- `public.bookings`: `id`, `booking_id` (unique), `customer_name`, `mobile`, `total_tickets`, `admitted_tickets`, `amount_received`, `payment_status`, `qr_token` (unique UUID), `comments`, `created_at`
- `public.entry_logs`: `id`, `booking_id` (FK -> `bookings.booking_id`), `admitted_now`, `entry_time`

## 2. Apply the Incremental Migration

The migration file [`supabase/migrations/202612060001_cmp_ticketing_constraints_and_rpc.sql`](./supabase/migrations/202612060001_cmp_ticketing_constraints_and_rpc.sql) safely adds:
- Column defaults and `NOT NULL` constraints
- `CHECK` constraints (`total_tickets >= 1`, `0 <= admitted_tickets <= total_tickets`, valid `payment_status`, `CMP-2027-XXXX` format)
- Performance indexes
- Atomic sequence `public.cmp_booking_seq`
- Atomic `SECURITY DEFINER` RPCs restricted to `service_role`:
  - `create_cmp_booking`
  - `verify_cmp_ticket`
  - `redeem_cmp_ticket` (uses `FOR UPDATE` row-level locking so booking counter updates and `entry_logs` inserts succeed or fail atomically)

Run via Supabase CLI:
```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```
Or paste the contents of `supabase/migrations/202612060001_cmp_ticketing_constraints_and_rpc.sql` into the **Supabase SQL Editor** and execute it once.

## 3. Configure Server-Side Staff Access Codes

Never put staff access codes in `VITE_*` frontend variables. Set them as Supabase Edge Function secrets:

```bash
supabase secrets set \
  FRONT_OFFICE_ACCESS_CODE="your-strong-front-office-code" \
  GATE_SCANNER_ACCESS_CODE="your-strong-gate-scanner-code"
```

(`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically into Supabase Edge Functions.)

## 4. Deploy Edge Functions

```bash
supabase functions deploy verify-access --no-verify-jwt
supabase functions deploy create-booking --no-verify-jwt
supabase functions deploy verify-ticket --no-verify-jwt
supabase functions deploy redeem-ticket --no-verify-jwt
```

> Note: `--no-verify-jwt` allows the frontend to invoke the functions using the publishable key while custom role authorization is enforced server-side via the `x-access-code` header against `FRONT_OFFICE_ACCESS_CODE` and `GATE_SCANNER_ACCESS_CODE`.

## 5. Connect Frontend Environment Variables

Copy `.env.example` to `.env.local` and fill in your Supabase project values:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

Restart `npm run dev` (or redeploy on Vercel). The header status pill will automatically change from `DEMO MODE` to `LIVE SUPABASE`.
