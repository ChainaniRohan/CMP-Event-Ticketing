-- Hotel CM Park Event Ticketing – Version 2 Upgrade
-- Safe, backward-compatible migration.
-- Preserves all existing `bookings` and `entry_logs` tables and V1 records.

-- 1. Create `events` table if it does not exist yet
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

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

-- Seed the flagship V1/V2 event idempotently
INSERT INTO public.events (slug, name, event_date, event_timing, venue, description, is_active)
VALUES (
  'new-year-bash-2027',
  'New Year Bash 2027',
  '31 December 2026',
  '8:00 PM Onwards',
  'Terrace Cafe, Hotel CM Park',
  'New Year Eve celebration at Hotel CM Park featuring dining, music, and curated hospitality.',
  true
)
ON CONFLICT (slug) DO NOTHING;

-- 2. Add optional V2 columns to existing `bookings` table without breaking V1 rows
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS event_id UUID REFERENCES public.events(id),
  ADD COLUMN IF NOT EXISTS meal_preference TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_meal_preference'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_meal_preference
      CHECK (
        meal_preference IS NULL
        OR meal_preference IN ('Veg', 'Non-Veg', 'Veg & Non-Veg')
      );
  END IF;
END $$;

-- Associate any existing V1 bookings without an event_id to the flagship event
UPDATE public.bookings
SET event_id = (SELECT id FROM public.events WHERE slug = 'new-year-bash-2027' LIMIT 1)
WHERE event_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_event_id
  ON public.bookings (event_id);

-- 3. Backward-compatible `create_cmp_booking` update
-- Drops the exact 6-arg signature before recreating with 8 args (last 2 defaulted to NULL)
-- so both 6-arg and 8-arg callers work seamlessly.
DROP FUNCTION IF EXISTS public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.create_cmp_booking(
  p_customer_name TEXT,
  p_mobile TEXT,
  p_total_tickets INTEGER,
  p_amount_received NUMERIC DEFAULT 0,
  p_payment_status TEXT DEFAULT 'Pending',
  p_comments TEXT DEFAULT NULL,
  p_meal_preference TEXT DEFAULT NULL,
  p_event_id UUID DEFAULT NULL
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
  v_meal TEXT;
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
    event_id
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
    v_event_id
  )
  RETURNING * INTO v_created;

  RETURN v_created;
END;
$$;

-- 4. Live Check-in Overview & Dashboard RPC (derived strictly from bookings & entry_logs)
CREATE OR REPLACE FUNCTION public.get_cmp_dashboard_overview(p_event_id UUID DEFAULT NULL)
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
    'total_bookings', COUNT(*),
    'total_guests', COALESCE(SUM(total_tickets), 0),
    'checked_in_guests', COALESCE(SUM(admitted_tickets), 0),
    'pending_guests', COALESCE(SUM(GREATEST(total_tickets - admitted_tickets, 0)), 0),
    'not_checked_in_bookings', COUNT(*) FILTER (WHERE admitted_tickets = 0),
    'in_process_bookings', COUNT(*) FILTER (WHERE admitted_tickets > 0 AND admitted_tickets < total_tickets),
    'fully_checked_in_bookings', COUNT(*) FILTER (WHERE admitted_tickets >= total_tickets)
  )
  INTO v_stats
  FROM public.bookings b
  WHERE p_event_id IS NULL OR b.event_id = p_event_id;

  SELECT COALESCE(
    jsonb_agg(to_jsonb(b) ORDER BY b.created_at DESC),
    '[]'::JSONB
  )
  INTO v_bookings
  FROM (
    SELECT *
    FROM public.bookings b
    WHERE p_event_id IS NULL OR b.event_id = p_event_id
    ORDER BY b.created_at DESC
    LIMIT 250
  ) b;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'booking_id', l.booking_id,
        'admitted_now', l.admitted_now,
        'entry_time', l.entry_time,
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
    WHERE p_event_id IS NULL OR bk2.event_id = p_event_id
    ORDER BY el.entry_time DESC
    LIMIT 30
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

-- 5. Lock down RPC execution strictly to service_role
REVOKE ALL ON FUNCTION public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.get_cmp_dashboard_overview(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_cmp_dashboard_overview(UUID) TO service_role;
