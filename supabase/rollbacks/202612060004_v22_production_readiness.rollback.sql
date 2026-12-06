-- Rollback script for 202612060004_v22_production_readiness.sql
-- Non-destructive to existing V1/V2 bookings, entry_logs, and events rows.

DROP FUNCTION IF EXISTS public.get_cmp_dashboard_overview(UUID, TIMESTAMPTZ, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.redeem_cmp_ticket(TEXT, INTEGER, UUID, BOOLEAN, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.verify_cmp_ticket(TEXT, UUID);
DROP FUNCTION IF EXISTS public.checkout_cmp_guests(TEXT, INTEGER, TEXT, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.reverse_cmp_checkin(TEXT, INTEGER, TEXT, UUID, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.settle_cmp_payment(TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.compute_cmp_payment_status(NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.generate_random_cmp_booking_id();

DROP TABLE IF EXISTS public.guest_checkouts;
DROP TABLE IF EXISTS public.entry_reversals;
DROP TABLE IF EXISTS public.payment_transactions;

ALTER TABLE public.events
  DROP COLUMN IF EXISTS allow_unpaid_entry;

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS chk_bookings_checked_out_range,
  DROP CONSTRAINT IF EXISTS chk_bookings_discount_nonnegative;

ALTER TABLE public.bookings
  DROP COLUMN IF EXISTS checked_out_tickets,
  DROP COLUMN IF EXISTS discount_reason,
  DROP COLUMN IF EXISTS discount_amount;
