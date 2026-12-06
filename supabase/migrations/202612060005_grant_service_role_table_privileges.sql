-- Hotel CM Park Event Management – V2.2 Production Service Role Grants
-- Grants table privileges strictly to `service_role` (used by Supabase Edge Functions).
-- Preserves all RLS policies and keeps `PUBLIC`, `anon`, and `authenticated` denied.

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.bookings,
  public.entry_logs,
  public.events,
  public.staff_profiles,
  public.staff_activity_logs,
  public.payment_transactions,
  public.entry_reversals,
  public.guest_checkouts
TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
