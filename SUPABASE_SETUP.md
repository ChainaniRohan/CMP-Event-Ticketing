# Supabase Setup & Production Upgrade Guide – Hotel CM Park

This guide covers upgrading your existing Supabase project safely without losing any existing `bookings`, `entry_logs`, or `events` records.

## 1. Exact Migration Execution Order

Apply migrations in numerical order via `supabase db push` or the **Supabase SQL Editor**:

1. [`202612060001_cmp_ticketing_constraints_and_rpc.sql`](./supabase/migrations/202612060001_cmp_ticketing_constraints_and_rpc.sql) — Base constraints, indexes, sequence, and V1 atomic RPCs *(if V1 was applied manually via SQL Editor, mark it applied with `supabase migration repair --status applied 202612060001 --linked` before `db push`)*.
2. [`202612060002_v2_events_meal_and_dashboard.sql`](./supabase/migrations/202612060002_v2_events_meal_and_dashboard.sql) — `events` table, `meal_preference`, and dashboard overview RPC.
3. [`202612060003_v21_platform_upgrade.sql`](./supabase/migrations/202612060003_v21_platform_upgrade.sql) — Multi-event attributes, booking editing/cancellation, `staff_profiles`, `staff_activity_logs`, and staff-attributed RPCs.
   - Rollback: [`202612060003_v21_platform_upgrade.rollback.sql`](./supabase/rollbacks/202612060003_v21_platform_upgrade.rollback.sql)
4. [`202612060004_v22_production_readiness.sql`](./supabase/migrations/202612060004_v22_production_readiness.sql) — Cryptographically random Booking IDs (`CMP-XXXX-YYYY`, preserving V1 sequential IDs), `payment_transactions` ledger, discount/waiver/refund settlement, hardened `update_cmp_booking`, `entry_reversals`, `guest_checkouts`, configurable `allow_unpaid_entry` policy, and full financial dashboard metrics.
   - Rollback: [`202612060004_v22_production_readiness.rollback.sql`](./supabase/rollbacks/202612060004_v22_production_readiness.rollback.sql) *(run `0004.rollback` before `0003.rollback` if reverting both)*.

## 2. Enable Supabase Realtime

In Supabase Dashboard → **Database → Replication** (`supabase_realtime` publication), enable:
- `public.bookings`
- `public.entry_logs`
- `public.events`
- `public.payment_transactions`

## 3. Deploy Edge Functions

```bash
supabase functions deploy verify-access create-booking update-booking verify-ticket redeem-ticket get-dashboard manage-events admin-staff settle-payment reverse-checkin guest-checkout --no-verify-jwt
```

## 4. Security & Authentication Transition

- Once at least one active account exists in `public.staff_profiles`, shared `x-access-code` fallback is automatically disabled unless `ALLOW_LEGACY_ACCESS_CODES=true` is explicitly set during migration transition.
- Use **First-Time Admin Account Setup** (verified by `FRONT_OFFICE_ACCESS_CODE`) to create the initial Admin Supabase Auth user, then add Manager and Gate Staff accounts from `/staff`.
