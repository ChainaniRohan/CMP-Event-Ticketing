-- Hotel CM Park Event Management System – Version 2.1 Upgrade Migration
-- Safe, additive, backward-compatible migration.
-- Preserves all existing `bookings`, `entry_logs`, and `events` tables and records.

-- 1. Ensure `events` table exists (for instances upgrading directly from V1) and add V2.1 columns
CREATE TABLE IF NOT EXISTS public.events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  event_date TEXT NOT NULL,
  event_timing TEXT NOT NULL DEFAULT '8:00 PM Onwards',
  venue TEXT NOT NULL DEFAULT 'Hotel CM Park',
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS start_time TEXT NOT NULL DEFAULT '8:00 PM',
  ADD COLUMN IF NOT EXISTS end_time TEXT NOT NULL DEFAULT '1:00 AM',
  ADD COLUMN IF NOT EXISTS capacity INTEGER NOT NULL DEFAULT 300,
  ADD COLUMN IF NOT EXISTS ticket_price NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS veg_nonveg_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Upcoming';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_events_capacity_positive'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT chk_events_capacity_positive CHECK (capacity >= 1);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_events_ticket_price_nonnegative'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT chk_events_ticket_price_nonnegative CHECK (ticket_price >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_events_status'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT chk_events_status CHECK (status IN ('Upcoming', 'Ongoing', 'Completed', 'Cancelled'));
  END IF;
END $$;

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

INSERT INTO public.events (
  slug, name, event_date, event_timing, start_time, end_time,
  venue, description, capacity, ticket_price, veg_nonveg_enabled, status, is_active
)
VALUES (
  'new-year-bash-2027',
  'New Year Bash 2027',
  '31 December 2026',
  '8:00 PM – 1:00 AM',
  '8:00 PM',
  '1:00 AM',
  'Terrace Cafe, Hotel CM Park',
  'New Year Eve celebration at Hotel CM Park featuring dining, music, and curated hospitality.',
  300,
  0,
  true,
  'Upcoming',
  true
)
ON CONFLICT (slug) DO NOTHING;

-- 2. Extend `bookings` safely with nullable/defaulted V2.1 columns
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS event_id UUID REFERENCES public.events(id),
  ADD COLUMN IF NOT EXISTS meal_preference TEXT,
  ADD COLUMN IF NOT EXISTS booking_status TEXT NOT NULL DEFAULT 'Confirmed',
  ADD COLUMN IF NOT EXISTS total_amount NUMERIC,
  ADD COLUMN IF NOT EXISTS refunded_amount NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_meal_preference'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_meal_preference
      CHECK (meal_preference IS NULL OR meal_preference IN ('Veg', 'Non-Veg', 'Veg & Non-Veg'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_status'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_status
      CHECK (booking_status IN ('Confirmed', 'Pending', 'Cancelled'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_total_amount_nonnegative'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_total_amount_nonnegative
      CHECK (total_amount IS NULL OR total_amount >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_refunded_amount_nonnegative'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_refunded_amount_nonnegative
      CHECK (refunded_amount >= 0);
  END IF;
END $$;

UPDATE public.bookings
SET event_id = (SELECT id FROM public.events WHERE slug = 'new-year-bash-2027' LIMIT 1)
WHERE event_id IS NULL;

-- 3. Extend `entry_logs` with optional staff attribution
ALTER TABLE public.entry_logs
  ADD COLUMN IF NOT EXISTS staff_user_id UUID,
  ADD COLUMN IF NOT EXISTS staff_name TEXT,
  ADD COLUMN IF NOT EXISTS staff_role TEXT;

-- 4. Staff Profiles & Staff Activity Logs
CREATE TABLE IF NOT EXISTS public.staff_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'gate_staff')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'staff_profiles'
      AND policyname = 'staff_profiles_self_select'
  ) THEN
    CREATE POLICY staff_profiles_self_select
      ON public.staff_profiles
      FOR SELECT
      TO authenticated
      USING (auth.uid() = user_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.staff_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_user_id UUID,
  staff_name TEXT NOT NULL,
  staff_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  details JSONB DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.staff_activity_logs ENABLE ROW LEVEL SECURITY;

-- 5. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_bookings_event_id ON public.bookings (event_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON public.bookings (booking_status);
CREATE INDEX IF NOT EXISTS idx_bookings_payment_status ON public.bookings (payment_status);
CREATE INDEX IF NOT EXISTS idx_bookings_event_created ON public.bookings (event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_status ON public.events (status);
CREATE INDEX IF NOT EXISTS idx_staff_profiles_role_active ON public.staff_profiles (role, is_active);
CREATE INDEX IF NOT EXISTS idx_staff_activity_created ON public.staff_activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_staff_activity_user ON public.staff_activity_logs (staff_user_id, created_at DESC);

-- 6. Updated Create Booking RPC (supports V2.1 fields + optional staff logging)
DROP FUNCTION IF EXISTS public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID);
DROP FUNCTION IF EXISTS public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, NUMERIC, UUID, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.create_cmp_booking(
  p_customer_name TEXT,
  p_mobile TEXT,
  p_total_tickets INTEGER,
  p_amount_received NUMERIC DEFAULT 0,
  p_payment_status TEXT DEFAULT 'Pending',
  p_comments TEXT DEFAULT NULL,
  p_meal_preference TEXT DEFAULT NULL,
  p_event_id UUID DEFAULT NULL,
  p_booking_status TEXT DEFAULT 'Confirmed',
  p_total_amount NUMERIC DEFAULT NULL,
  p_staff_user_id UUID DEFAULT NULL,
  p_staff_name TEXT DEFAULT NULL,
  p_staff_role TEXT DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq BIGINT;
  v_booking_id TEXT;
  v_event_id UUID;
  v_event_capacity INTEGER;
  v_booked_guests INTEGER;
  v_meal TEXT;
  v_booking_status TEXT;
  v_created public.bookings;
BEGIN
  IF p_customer_name IS NULL OR length(trim(p_customer_name)) < 2 THEN
    RAISE EXCEPTION 'Customer name is required (at least 2 characters)';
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

  v_booking_status := COALESCE(NULLIF(trim(COALESCE(p_booking_status, '')), ''), 'Confirmed');
  IF v_booking_status NOT IN ('Confirmed', 'Pending', 'Cancelled') THEN
    RAISE EXCEPTION 'Invalid booking status';
  END IF;

  v_meal := NULLIF(trim(COALESCE(p_meal_preference, '')), '');
  IF v_meal IS NOT NULL AND v_meal NOT IN ('Veg', 'Non-Veg', 'Veg & Non-Veg') THEN
    RAISE EXCEPTION 'Invalid meal preference';
  END IF;

  v_event_id := p_event_id;
  IF v_event_id IS NULL THEN
    SELECT id INTO v_event_id
    FROM public.events
    WHERE slug = 'new-year-bash-2027'
    LIMIT 1;
  END IF;

  IF v_event_id IS NOT NULL THEN
    SELECT capacity INTO v_event_capacity
    FROM public.events
    WHERE id = v_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected event not found';
    END IF;

    SELECT COALESCE(SUM(total_tickets), 0)
    INTO v_booked_guests
    FROM public.bookings
    WHERE event_id = v_event_id
      AND booking_status <> 'Cancelled';

    IF v_booking_status <> 'Cancelled' AND (v_booked_guests + p_total_tickets) > v_event_capacity THEN
      RAISE EXCEPTION 'Event capacity exceeded (% remaining)', GREATEST(v_event_capacity - v_booked_guests, 0);
    END IF;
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
    comments,
    meal_preference,
    event_id,
    booking_status,
    total_amount,
    refunded_amount,
    updated_at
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
    NULLIF(trim(COALESCE(p_comments, '')), ''),
    v_meal,
    v_event_id,
    v_booking_status,
    p_total_amount,
    0,
    now()
  )
  RETURNING * INTO v_created;

  IF p_staff_name IS NOT NULL THEN
    INSERT INTO public.staff_activity_logs (
      staff_user_id, staff_name, staff_role, action, target_type, target_id, details
    )
    VALUES (
      p_staff_user_id,
      p_staff_name,
      COALESCE(p_staff_role, 'staff'),
      'CREATE_BOOKING',
      'booking',
      v_created.booking_id,
      jsonb_build_object(
        'customer_name', v_created.customer_name,
        'total_tickets', v_created.total_tickets,
        'event_id', v_created.event_id
      )
    );
  END IF;

  RETURN v_created;
END;
$$;

-- 7. Update / Cancel Booking RPC
CREATE OR REPLACE FUNCTION public.update_cmp_booking(
  p_booking_id TEXT,
  p_customer_name TEXT DEFAULT NULL,
  p_mobile TEXT DEFAULT NULL,
  p_total_tickets INTEGER DEFAULT NULL,
  p_amount_received NUMERIC DEFAULT NULL,
  p_payment_status TEXT DEFAULT NULL,
  p_booking_status TEXT DEFAULT NULL,
  p_meal_preference TEXT DEFAULT NULL,
  p_comments TEXT DEFAULT NULL,
  p_total_amount NUMERIC DEFAULT NULL,
  p_refunded_amount NUMERIC DEFAULT NULL,
  p_staff_user_id UUID DEFAULT NULL,
  p_staff_name TEXT DEFAULT NULL,
  p_staff_role TEXT DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.bookings;
  v_updated public.bookings;
  v_new_tickets INTEGER;
  v_new_status TEXT;
BEGIN
  SELECT * INTO v_existing
  FROM public.bookings
  WHERE booking_id = trim(p_booking_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking % not found', p_booking_id;
  END IF;

  v_new_tickets := COALESCE(p_total_tickets, v_existing.total_tickets);
  IF v_new_tickets < 1 THEN
    RAISE EXCEPTION 'Total tickets must be at least 1';
  END IF;

  IF v_new_tickets < v_existing.admitted_tickets THEN
    RAISE EXCEPTION 'Cannot reduce tickets below already admitted count (%)', v_existing.admitted_tickets;
  END IF;

  v_new_status := COALESCE(p_booking_status, v_existing.booking_status);
  IF v_new_status NOT IN ('Confirmed', 'Pending', 'Cancelled') THEN
    RAISE EXCEPTION 'Invalid booking status';
  END IF;

  IF p_mobile IS NOT NULL AND trim(p_mobile) !~ '^[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Valid 10-digit Indian mobile number is required';
  END IF;

  UPDATE public.bookings
  SET
    customer_name = COALESCE(NULLIF(trim(p_customer_name), ''), customer_name),
    mobile = COALESCE(NULLIF(trim(p_mobile), ''), mobile),
    total_tickets = v_new_tickets,
    amount_received = COALESCE(p_amount_received, amount_received),
    payment_status = COALESCE(p_payment_status, payment_status),
    booking_status = v_new_status,
    meal_preference = CASE WHEN p_meal_preference IS NULL THEN meal_preference ELSE NULLIF(trim(p_meal_preference), '') END,
    comments = CASE WHEN p_comments IS NULL THEN comments ELSE NULLIF(trim(p_comments), '') END,
    total_amount = COALESCE(p_total_amount, total_amount),
    refunded_amount = COALESCE(p_refunded_amount, refunded_amount),
    updated_at = now()
  WHERE id = v_existing.id
  RETURNING * INTO v_updated;

  IF p_staff_name IS NOT NULL THEN
    INSERT INTO public.staff_activity_logs (
      staff_user_id, staff_name, staff_role, action, target_type, target_id, details
    )
    VALUES (
      p_staff_user_id,
      p_staff_name,
      COALESCE(p_staff_role, 'staff'),
      CASE WHEN v_new_status = 'Cancelled' AND v_existing.booking_status <> 'Cancelled' THEN 'CANCEL_BOOKING' ELSE 'UPDATE_BOOKING' END,
      'booking',
      v_updated.booking_id,
      jsonb_build_object(
        'booking_status', v_updated.booking_status,
        'total_tickets', v_updated.total_tickets,
        'payment_status', v_updated.payment_status
      )
    );
  END IF;

  RETURN v_updated;
END;
$$;

-- 8. Verify Ticket RPC (checks Cancelled Booking & Event mismatch)
DROP FUNCTION IF EXISTS public.verify_cmp_ticket(TEXT);
DROP FUNCTION IF EXISTS public.verify_cmp_ticket(TEXT, UUID);

CREATE OR REPLACE FUNCTION public.verify_cmp_ticket(
  p_lookup TEXT,
  p_expected_event_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trimmed TEXT;
  v_booking public.bookings;
  v_event public.events;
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

  IF v_booking.event_id IS NOT NULL THEN
    SELECT * INTO v_event FROM public.events WHERE id = v_booking.event_id LIMIT 1;
  END IF;

  IF v_booking.booking_status = 'Cancelled' THEN
    RETURN jsonb_build_object(
      'found', true,
      'code', 'BOOKING_CANCELLED',
      'message', 'This booking has been cancelled and cannot be used for entry.',
      'booking', to_jsonb(v_booking),
      'event', CASE WHEN v_event.id IS NOT NULL THEN to_jsonb(v_event) ELSE NULL END,
      'remaining_tickets', 0,
      'last_entry_time', NULL,
      'entry_logs', '[]'::JSONB
    );
  END IF;

  IF p_expected_event_id IS NOT NULL AND v_booking.event_id IS DISTINCT FROM p_expected_event_id THEN
    RETURN jsonb_build_object(
      'found', true,
      'code', 'WRONG_EVENT',
      'message', format('This pass belongs to another event (%s).', COALESCE(v_event.name, 'Different Event')),
      'booking', to_jsonb(v_booking),
      'event', CASE WHEN v_event.id IS NOT NULL THEN to_jsonb(v_event) ELSE NULL END,
      'remaining_tickets', GREATEST(v_booking.total_tickets - v_booking.admitted_tickets, 0),
      'last_entry_time', NULL,
      'entry_logs', '[]'::JSONB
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
        'entry_time', l.entry_time,
        'staff_name', l.staff_name,
        'staff_role', l.staff_role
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
    'code', 'FOUND',
    'booking', to_jsonb(v_booking),
    'event', CASE WHEN v_event.id IS NOT NULL THEN to_jsonb(v_event) ELSE NULL END,
    'remaining_tickets', GREATEST(v_booking.total_tickets - v_booking.admitted_tickets, 0),
    'last_entry_time', v_last_entry,
    'entry_logs', v_logs
  );
END;
$$;

-- 9. Atomic Redeem Ticket RPC with row lock + staff attribution + cancelled/event checks
DROP FUNCTION IF EXISTS public.redeem_cmp_ticket(TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.redeem_cmp_ticket(TEXT, INTEGER, UUID, UUID, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.redeem_cmp_ticket(
  p_lookup TEXT,
  p_admit_count INTEGER,
  p_expected_event_id UUID DEFAULT NULL,
  p_staff_user_id UUID DEFAULT NULL,
  p_staff_name TEXT DEFAULT NULL,
  p_staff_role TEXT DEFAULT NULL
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

  IF v_booking.booking_status = 'Cancelled' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'BOOKING_CANCELLED',
      'message', 'This booking has been cancelled and cannot be admitted.',
      'booking', to_jsonb(v_booking),
      'remaining_tickets', 0
    );
  END IF;

  IF p_expected_event_id IS NOT NULL AND v_booking.event_id IS DISTINCT FROM p_expected_event_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'WRONG_EVENT',
      'message', 'Ticket does not belong to the currently selected event.',
      'booking', to_jsonb(v_booking),
      'remaining_tickets', GREATEST(v_booking.total_tickets - v_booking.admitted_tickets, 0)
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

  UPDATE public.bookings
  SET
    admitted_tickets = admitted_tickets + p_admit_count,
    updated_at = now()
  WHERE id = v_booking.id
  RETURNING * INTO v_updated;

  INSERT INTO public.entry_logs (booking_id, admitted_now, staff_user_id, staff_name, staff_role)
  VALUES (v_updated.booking_id, p_admit_count, p_staff_user_id, p_staff_name, p_staff_role)
  RETURNING * INTO v_log;

  IF p_staff_name IS NOT NULL THEN
    INSERT INTO public.staff_activity_logs (
      staff_user_id, staff_name, staff_role, action, target_type, target_id, details
    )
    VALUES (
      p_staff_user_id,
      p_staff_name,
      COALESCE(p_staff_role, 'gate_staff'),
      CASE WHEN v_updated.admitted_tickets >= v_updated.total_tickets THEN 'FULL_CHECK_IN' ELSE 'PARTIAL_CHECK_IN' END,
      'booking',
      v_updated.booking_id,
      jsonb_build_object(
        'customer_name', v_updated.customer_name,
        'admitted_now', p_admit_count,
        'total_admitted', v_updated.admitted_tickets,
        'total_tickets', v_updated.total_tickets
      )
    );
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'booking_id', l.booking_id,
        'admitted_now', l.admitted_now,
        'entry_time', l.entry_time,
        'staff_name', l.staff_name,
        'staff_role', l.staff_role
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

-- 10. Comprehensive Dashboard Overview RPC
DROP FUNCTION IF EXISTS public.get_cmp_dashboard_overview(UUID);
DROP FUNCTION IF EXISTS public.get_cmp_dashboard_overview(UUID, TIMESTAMPTZ, TIMESTAMPTZ);

CREATE OR REPLACE FUNCTION public.get_cmp_dashboard_overview(
  p_event_id UUID DEFAULT NULL,
  p_date_from TIMESTAMPTZ DEFAULT NULL,
  p_date_to TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stats JSONB;
  v_bookings JSONB;
  v_recent_logs JSONB;
  v_events JSONB;
BEGIN
  SELECT jsonb_build_object(
    'total_events', (SELECT COUNT(*) FROM public.events),
    'upcoming_events', (SELECT COUNT(*) FROM public.events WHERE status = 'Upcoming'),
    'ongoing_events', (SELECT COUNT(*) FROM public.events WHERE status = 'Ongoing'),
    'completed_events', (SELECT COUNT(*) FROM public.events WHERE status = 'Completed'),
    'total_bookings', COUNT(*),
    'confirmed_bookings', COUNT(*) FILTER (WHERE booking_status = 'Confirmed'),
    'pending_bookings', COUNT(*) FILTER (WHERE booking_status = 'Pending'),
    'cancelled_bookings', COUNT(*) FILTER (WHERE booking_status = 'Cancelled'),
    'total_guests', COALESCE(SUM(total_tickets) FILTER (WHERE booking_status <> 'Cancelled'), 0),
    'checked_in_guests', COALESCE(SUM(admitted_tickets) FILTER (WHERE booking_status <> 'Cancelled'), 0),
    'pending_guests', COALESCE(SUM(GREATEST(total_tickets - admitted_tickets, 0)) FILTER (WHERE booking_status <> 'Cancelled'), 0),
    'not_checked_in_bookings', COUNT(*) FILTER (WHERE booking_status <> 'Cancelled' AND admitted_tickets = 0),
    'in_process_bookings', COUNT(*) FILTER (WHERE booking_status <> 'Cancelled' AND admitted_tickets > 0 AND admitted_tickets < total_tickets),
    'fully_checked_in_bookings', COUNT(*) FILTER (WHERE booking_status <> 'Cancelled' AND admitted_tickets >= total_tickets),
    'amount_received', COALESCE(SUM(amount_received), 0),
    'refunded_amount', COALESCE(SUM(refunded_amount), 0),
    'total_booking_value', COALESCE(SUM(total_amount) FILTER (WHERE total_amount IS NOT NULL AND booking_status <> 'Cancelled'), 0),
    'bookings_with_total_value', COUNT(*) FILTER (WHERE total_amount IS NOT NULL AND booking_status <> 'Cancelled')
  )
  INTO v_stats
  FROM public.bookings b
  WHERE (p_event_id IS NULL OR b.event_id = p_event_id)
    AND (p_date_from IS NULL OR b.created_at >= p_date_from)
    AND (p_date_to IS NULL OR b.created_at <= p_date_to);

  SELECT COALESCE(
    jsonb_agg(to_jsonb(b) ORDER BY b.created_at DESC),
    '[]'::JSONB
  )
  INTO v_bookings
  FROM (
    SELECT *
    FROM public.bookings b
    WHERE (p_event_id IS NULL OR b.event_id = p_event_id)
      AND (p_date_from IS NULL OR b.created_at >= p_date_from)
      AND (p_date_to IS NULL OR b.created_at <= p_date_to)
    ORDER BY b.created_at DESC
    LIMIT 500
  ) b;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'booking_id', l.booking_id,
        'admitted_now', l.admitted_now,
        'entry_time', l.entry_time,
        'staff_user_id', l.staff_user_id,
        'staff_name', l.staff_name,
        'staff_role', l.staff_role,
        'customer_name', bk.customer_name
      )
      ORDER BY l.entry_time DESC
    ),
    '[]'::JSONB
  )
  INTO v_recent_logs
  FROM (
    SELECT el.*
    FROM public.entry_logs el
    JOIN public.bookings bk2 ON bk2.booking_id = el.booking_id
    WHERE (p_event_id IS NULL OR bk2.event_id = p_event_id)
      AND (p_date_from IS NULL OR el.entry_time >= p_date_from)
      AND (p_date_to IS NULL OR el.entry_time <= p_date_to)
    ORDER BY el.entry_time DESC
    LIMIT 100
  ) l
  LEFT JOIN public.bookings bk ON bk.booking_id = l.booking_id;

  SELECT COALESCE(
    jsonb_agg(to_jsonb(e) ORDER BY e.created_at ASC),
    '[]'::JSONB
  )
  INTO v_events
  FROM public.events e;

  RETURN jsonb_build_object(
    'stats', v_stats,
    'bookings', v_bookings,
    'recent_logs', v_recent_logs,
    'events', v_events,
    'fetched_at', now()
  );
END;
$$;

-- 11. Lock down RPC execution strictly to service_role
REVOKE ALL ON FUNCTION public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, NUMERIC, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, NUMERIC, UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.update_cmp_booking(TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_cmp_booking(TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.verify_cmp_ticket(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_cmp_ticket(TEXT, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.redeem_cmp_ticket(TEXT, INTEGER, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_cmp_ticket(TEXT, INTEGER, UUID, UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.get_cmp_dashboard_overview(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_cmp_dashboard_overview(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
