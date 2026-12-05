-- Hotel CM Park – New Year Bash 2027
-- Incremental migration for existing `bookings` and `entry_logs` tables.
-- Does NOT drop or recreate existing tables.

-- 1. Ensure pgcrypto is available for gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Safely normalize column defaults on existing `bookings` table
ALTER TABLE public.bookings
  ALTER COLUMN id SET DEFAULT gen_random_uuid(),
  ALTER COLUMN admitted_tickets SET DEFAULT 0,
  ALTER COLUMN amount_received SET DEFAULT 0,
  ALTER COLUMN qr_token SET DEFAULT gen_random_uuid(),
  ALTER COLUMN created_at SET DEFAULT now();

UPDATE public.bookings
SET
  admitted_tickets = COALESCE(admitted_tickets, 0),
  amount_received = COALESCE(amount_received, 0),
  created_at = COALESCE(created_at, now())
WHERE admitted_tickets IS NULL
   OR amount_received IS NULL
   OR created_at IS NULL;

ALTER TABLE public.bookings
  ALTER COLUMN booking_id SET NOT NULL,
  ALTER COLUMN customer_name SET NOT NULL,
  ALTER COLUMN mobile SET NOT NULL,
  ALTER COLUMN total_tickets SET NOT NULL,
  ALTER COLUMN admitted_tickets SET NOT NULL,
  ALTER COLUMN amount_received SET NOT NULL,
  ALTER COLUMN payment_status SET NOT NULL,
  ALTER COLUMN qr_token SET NOT NULL,
  ALTER COLUMN created_at SET NOT NULL;

-- 3. Safely normalize column defaults on existing `entry_logs` table
ALTER TABLE public.entry_logs
  ALTER COLUMN id SET DEFAULT gen_random_uuid(),
  ALTER COLUMN entry_time SET DEFAULT now();

UPDATE public.entry_logs
SET entry_time = COALESCE(entry_time, now())
WHERE entry_time IS NULL;

ALTER TABLE public.entry_logs
  ALTER COLUMN booking_id SET NOT NULL,
  ALTER COLUMN admitted_now SET NOT NULL,
  ALTER COLUMN entry_time SET NOT NULL;

-- 4. Add CHECK constraints idempotently
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_total_tickets_positive'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_total_tickets_positive
      CHECK (total_tickets >= 1);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_admitted_range'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_admitted_range
      CHECK (admitted_tickets >= 0 AND admitted_tickets <= total_tickets);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_amount_nonnegative'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_amount_nonnegative
      CHECK (amount_received >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_payment_status'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_payment_status
      CHECK (payment_status IN ('Paid', 'Partial', 'Pending'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_booking_id_format'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_booking_id_format
      CHECK (booking_id ~ '^CMP-2027-[0-9]{4,}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_entry_logs_admitted_now_positive'
      AND conrelid = 'public.entry_logs'::regclass
  ) THEN
    ALTER TABLE public.entry_logs
      ADD CONSTRAINT chk_entry_logs_admitted_now_positive
      CHECK (admitted_now >= 1);
  END IF;
END $$;

-- 5. Add performance indexes idempotently
CREATE INDEX IF NOT EXISTS idx_bookings_created_at
  ON public.bookings (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_mobile
  ON public.bookings (mobile);

CREATE INDEX IF NOT EXISTS idx_entry_logs_booking_id_time
  ON public.entry_logs (booking_id, entry_time DESC);

-- 6. Ensure Row Level Security stays enabled without unrestricted public policies
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entry_logs ENABLE ROW LEVEL SECURITY;

-- 7. Atomic sequence for Booking ID generation (CMP-2027-0001, CMP-2027-0002, ...)
CREATE SEQUENCE IF NOT EXISTS public.cmp_booking_seq
  AS BIGINT
  INCREMENT BY 1
  MINVALUE 1
  START WITH 1;

DO $$
DECLARE
  v_max_num BIGINT;
BEGIN
  SELECT COALESCE(
    MAX((regexp_match(booking_id, '^CMP-2027-([0-9]+)$'))[1]::BIGINT),
    0
  )
  INTO v_max_num
  FROM public.bookings;

  IF v_max_num > 0 THEN
    PERFORM setval('public.cmp_booking_seq', v_max_num, true);
  ELSE
    PERFORM setval('public.cmp_booking_seq', 1, false);
  END IF;
END $$;

-- 8. Atomic RPC: Create Booking
CREATE OR REPLACE FUNCTION public.create_cmp_booking(
  p_customer_name TEXT,
  p_mobile TEXT,
  p_total_tickets INTEGER,
  p_amount_received NUMERIC DEFAULT 0,
  p_payment_status TEXT DEFAULT 'Pending',
  p_comments TEXT DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq BIGINT;
  v_booking_id TEXT;
  v_created public.bookings;
BEGIN
  IF p_customer_name IS NULL OR length(trim(p_customer_name)) = 0 THEN
    RAISE EXCEPTION 'Customer name is required';
  END IF;

  IF p_mobile IS NULL OR trim(p_mobile) !~ '^[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Valid 10-digit Indian mobile number is required';
  END IF;

  IF p_total_tickets IS NULL OR p_total_tickets < 1 THEN
    RAISE EXCEPTION 'Total tickets must be at least 1';
  END IF;

  IF p_amount_received IS NULL OR p_amount_received < 0 THEN
    RAISE EXCEPTION 'Amount received cannot be negative';
  END IF;

  IF p_payment_status NOT IN ('Paid', 'Partial', 'Pending') THEN
    RAISE EXCEPTION 'Invalid payment status';
  END IF;

  v_seq := nextval('public.cmp_booking_seq');
  v_booking_id := 'CMP-2027-' || lpad(v_seq::TEXT, 4, '0');

  INSERT INTO public.bookings (
    booking_id,
    customer_name,
    mobile,
    total_tickets,
    admitted_tickets,
    amount_received,
    payment_status,
    qr_token,
    comments
  )
  VALUES (
    v_booking_id,
    trim(p_customer_name),
    trim(p_mobile),
    p_total_tickets,
    0,
    COALESCE(p_amount_received, 0),
    p_payment_status,
    gen_random_uuid(),
    NULLIF(trim(COALESCE(p_comments, '')), '')
  )
  RETURNING * INTO v_created;

  RETURN v_created;
END;
$$;

-- 9. Read RPC: Verify Ticket by QR token or Booking ID
CREATE OR REPLACE FUNCTION public.verify_cmp_ticket(p_lookup TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trimmed TEXT;
  v_booking public.bookings;
  v_last_entry TIMESTAMPTZ;
  v_logs JSONB;
BEGIN
  v_trimmed := trim(COALESCE(p_lookup, ''));
  IF length(v_trimmed) = 0 THEN
    RETURN jsonb_build_object(
      'found', false,
      'code', 'INVALID_INPUT',
      'message', 'Booking ID or QR token is required.'
    );
  END IF;

  SELECT *
  INTO v_booking
  FROM public.bookings
  WHERE qr_token::TEXT = v_trimmed
     OR upper(booking_id) = upper(v_trimmed)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'found', false,
      'code', 'TICKET_NOT_FOUND',
      'message', 'Invalid or unknown ticket. No matching booking found.'
    );
  END IF;

  SELECT MAX(entry_time)
  INTO v_last_entry
  FROM public.entry_logs
  WHERE booking_id = v_booking.booking_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'booking_id', l.booking_id,
        'admitted_now', l.admitted_now,
        'entry_time', l.entry_time
      )
      ORDER BY l.entry_time DESC
    ),
    '[]'::JSONB
  )
  INTO v_logs
  FROM public.entry_logs l
  WHERE l.booking_id = v_booking.booking_id;

  RETURN jsonb_build_object(
    'found', true,
    'booking', to_jsonb(v_booking),
    'remaining_tickets', v_booking.total_tickets - v_booking.admitted_tickets,
    'last_entry_time', v_last_entry,
    'entry_logs', v_logs
  );
END;
$$;

-- 10. Atomic RPC with Row-Level Locking: Redeem Ticket (Partial or Full)
CREATE OR REPLACE FUNCTION public.redeem_cmp_ticket(
  p_lookup TEXT,
  p_admit_count INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trimmed TEXT;
  v_booking public.bookings;
  v_updated public.bookings;
  v_log public.entry_logs;
  v_remaining INTEGER;
  v_last_entry TIMESTAMPTZ;
  v_logs JSONB;
BEGIN
  v_trimmed := trim(COALESCE(p_lookup, ''));

  IF length(v_trimmed) = 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_INPUT',
      'message', 'Booking ID or QR token is required.'
    );
  END IF;

  IF p_admit_count IS NULL OR p_admit_count < 1 THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_QUANTITY',
      'message', 'Admission quantity must be at least 1.'
    );
  END IF;

  -- Row-level exclusive lock prevents concurrent scans from over-admitting
  SELECT *
  INTO v_booking
  FROM public.bookings
  WHERE qr_token::TEXT = v_trimmed
     OR upper(booking_id) = upper(v_trimmed)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'TICKET_NOT_FOUND',
      'message', 'Invalid or unknown QR ticket.'
    );
  END IF;

  v_remaining := v_booking.total_tickets - v_booking.admitted_tickets;

  SELECT MAX(entry_time)
  INTO v_last_entry
  FROM public.entry_logs
  WHERE booking_id = v_booking.booking_id;

  IF v_remaining <= 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ALREADY_REDEEMED',
      'message', 'ALL TICKETS ALREADY REDEEMED',
      'booking', to_jsonb(v_booking),
      'remaining_tickets', 0,
      'last_entry_time', v_last_entry
    );
  END IF;

  IF p_admit_count > v_remaining THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'EXCEEDS_REMAINING',
      'message', format('Cannot admit %s guests. Only %s ticket(s) remaining.', p_admit_count, v_remaining),
      'booking', to_jsonb(v_booking),
      'remaining_tickets', v_remaining,
      'last_entry_time', v_last_entry
    );
  END IF;

  -- Atomic update + entry log insert inside the same transaction
  UPDATE public.bookings
  SET admitted_tickets = admitted_tickets + p_admit_count
  WHERE id = v_booking.id
  RETURNING * INTO v_updated;

  INSERT INTO public.entry_logs (booking_id, admitted_now)
  VALUES (v_updated.booking_id, p_admit_count)
  RETURNING * INTO v_log;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'booking_id', l.booking_id,
        'admitted_now', l.admitted_now,
        'entry_time', l.entry_time
      )
      ORDER BY l.entry_time DESC
    ),
    '[]'::JSONB
  )
  INTO v_logs
  FROM public.entry_logs l
  WHERE l.booking_id = v_updated.booking_id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'ENTRY_SUCCESSFUL',
    'message', 'ENTRY SUCCESSFUL',
    'admitted_now', p_admit_count,
    'remaining_tickets', v_updated.total_tickets - v_updated.admitted_tickets,
    'booking', to_jsonb(v_updated),
    'entry_log', to_jsonb(v_log),
    'last_entry_time', v_log.entry_time,
    'entry_logs', v_logs
  );
END;
$$;

-- 11. Lock down RPC execution strictly to service_role (Edge Functions only)
REVOKE ALL ON FUNCTION public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.verify_cmp_ticket(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_cmp_ticket(TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.redeem_cmp_ticket(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_cmp_ticket(TEXT, INTEGER) TO service_role;
