-- Hotel CM Park Event Management – V2.2 Cryptographic RNG Search Path Fix
-- Qualifies extensions.gen_random_bytes(8) and sets restricted search_path = public, extensions
-- while preserving SECURITY DEFINER, CMP-XXXX-YYYY format, collision retries, and service_role-only grants.

CREATE OR REPLACE FUNCTION public.generate_random_cmp_booking_id()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_alphabet CONSTANT TEXT := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes BYTEA;
  v_part1 TEXT;
  v_part2 TEXT;
  v_candidate TEXT;
  v_attempt INTEGER;
  i INTEGER;
BEGIN
  FOR v_attempt IN 1..15 LOOP
    v_bytes := extensions.gen_random_bytes(8);
    v_part1 := '';
    v_part2 := '';
    FOR i IN 0..3 LOOP
      v_part1 := v_part1 || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
      v_part2 := v_part2 || substr(v_alphabet, (get_byte(v_bytes, i + 4) % 32) + 1, 1);
    END LOOP;

    v_candidate := 'CMP-' || v_part1 || '-' || v_part2;

    IF NOT EXISTS (SELECT 1 FROM public.bookings WHERE booking_id = v_candidate) THEN
      RETURN v_candidate;
    END IF;
  END LOOP;

  RAISE EXCEPTION 'Unable to allocate unique random booking ID after retries';
END;
$$;

REVOKE ALL ON FUNCTION public.generate_random_cmp_booking_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_random_cmp_booking_id() TO service_role;
