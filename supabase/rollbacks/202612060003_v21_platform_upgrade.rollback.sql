-- Rollback script for 202612060003_v21_platform_upgrade.sql
-- Non-destructive to existing V1 `bookings` and `entry_logs` rows.
-- Run only if you need to revert V2.1 database additions.

DROP FUNCTION IF EXISTS public.get_cmp_dashboard_overview(UUID, TIMESTAMPTZ, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.update_cmp_booking(TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.redeem_cmp_ticket(TEXT, INTEGER, UUID, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.verify_cmp_ticket(TEXT, UUID);
DROP FUNCTION IF EXISTS public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, NUMERIC, UUID, TEXT, TEXT);

DROP INDEX IF EXISTS public.idx_staff_activity_user;
DROP INDEX IF EXISTS public.idx_staff_activity_created;
DROP INDEX IF EXISTS public.idx_staff_profiles_role_active;
DROP INDEX IF EXISTS public.idx_events_status;
DROP INDEX IF EXISTS public.idx_bookings_event_created;
DROP INDEX IF EXISTS public.idx_bookings_payment_status;
DROP INDEX IF EXISTS public.idx_bookings_status;

DROP TABLE IF EXISTS public.staff_activity_logs;
DROP TABLE IF EXISTS public.staff_profiles;

ALTER TABLE public.entry_logs
  DROP COLUMN IF EXISTS staff_role,
  DROP COLUMN IF EXISTS staff_name,
  DROP COLUMN IF EXISTS staff_user_id;

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS chk_bookings_refunded_amount_nonnegative,
  DROP CONSTRAINT IF EXISTS chk_bookings_total_amount_nonnegative,
  DROP CONSTRAINT IF EXISTS chk_bookings_status;

ALTER TABLE public.bookings
  DROP COLUMN IF EXISTS updated_at,
  DROP COLUMN IF EXISTS refunded_amount,
  DROP COLUMN IF EXISTS total_amount,
  DROP COLUMN IF EXISTS booking_status;
