-- ============================================================================
-- Hotel CM Park Event Management - Migration 0011
-- Shared Access Code Hashing, Expiring Sessions, Rate Limiting, and
-- Strict One-Time QR Ticket Redemption / Exact Scanner Status Responses
-- ============================================================================

-- 1. Shared access code records (salted PBKDF2-SHA256 hashes stored server-side only)
CREATE TABLE IF NOT EXISTS public.shared_access_codes (
  role TEXT PRIMARY KEY CHECK (role IN ('front_office', 'gate_scanner')),
  code_salt TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  code_version INTEGER NOT NULL DEFAULT 1,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID NULL,
  updated_by_name TEXT NULL
);

-- 2. Short-lived revocable shared access sessions (opaque token hashes only)
CREATE TABLE IF NOT EXISTS public.shared_access_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role TEXT NOT NULL CHECK (role IN ('front_office', 'gate_scanner')),
  app_role TEXT NOT NULL CHECK (app_role IN ('manager', 'gate_staff')),
  token_hash TEXT NOT NULL UNIQUE,
  code_version INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_shared_access_sessions_role_version
  ON public.shared_access_sessions (role, code_version);

CREATE INDEX IF NOT EXISTS idx_shared_access_sessions_expires_at
  ON public.shared_access_sessions (expires_at);

-- 3. Rate limiting and temporary lockout tracking for shared access logins
CREATE TABLE IF NOT EXISTS public.shared_access_attempts (
  attempt_key TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('front_office', 'gate_scanner')),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  first_failed_at TIMESTAMPTZ NULL,
  locked_until TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Strictly isolate all three security tables from anon / authenticated clients
ALTER TABLE public.shared_access_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_access_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_access_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.shared_access_codes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.shared_access_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.shared_access_attempts FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.shared_access_codes TO service_role;
GRANT ALL ON TABLE public.shared_access_sessions TO service_role;
GRANT ALL ON TABLE public.shared_access_attempts TO service_role;

-- 4. Harden verify_cmp_ticket & redeem_cmp_ticket for exact scanner denial reasons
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
  v_txs JSONB;
  v_reversals JSONB;
  v_checkouts JSONB;
  v_final_payable NUMERIC;
  v_remaining_balance NUMERIC;
  v_remaining INTEGER;
BEGIN
  v_trimmed := trim(COALESCE(p_lookup, ''));
  IF length(v_trimmed) = 0 THEN
    RETURN jsonb_build_object(
      'found', false,
      'code', 'INVALID_INPUT',
      'message', 'Booking ID or QR token is required.'
    );
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE qr_token::TEXT = v_trimmed
     OR upper(booking_id) = upper(v_trimmed)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'found', false,
      'code', 'TICKET_NOT_FOUND',
      'message', 'INVALID TICKET — No matching booking found for this QR pass.'
    );
  END IF;

  IF v_booking.event_id IS NOT NULL THEN
    SELECT * INTO v_event FROM public.events WHERE id = v_booking.event_id LIMIT 1;
  END IF;

  IF v_booking.booking_status = 'Cancelled' OR v_booking.payment_status = 'Refunded' THEN
    RETURN jsonb_build_object(
      'found', true,
      'code', 'BOOKING_CANCELLED',
      'message', 'TICKET CANCELLED — ENTRY DENIED. This booking has been cancelled or refunded and cannot be used for entry.',
      'booking', to_jsonb(v_booking),
      'event', CASE WHEN v_event.id IS NOT NULL THEN to_jsonb(v_event) ELSE NULL END,
      'remaining_tickets', 0,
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
      'entry_logs', '[]'::JSONB
    );
  END IF;

  SELECT MAX(entry_time) INTO v_last_entry FROM public.entry_logs WHERE booking_id = v_booking.booking_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.entry_time DESC), '[]'::JSONB)
  INTO v_logs FROM public.entry_logs l WHERE l.booking_id = v_booking.booking_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC), '[]'::JSONB)
  INTO v_txs FROM public.payment_transactions t WHERE t.booking_id = v_booking.booking_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::JSONB)
  INTO v_reversals FROM public.entry_reversals r WHERE r.booking_id = v_booking.booking_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.checkout_time DESC), '[]'::JSONB)
  INTO v_checkouts FROM public.guest_checkouts c WHERE c.booking_id = v_booking.booking_id;

  v_final_payable := CASE
    WHEN v_booking.total_amount IS NOT NULL THEN GREATEST(v_booking.total_amount - v_booking.discount_amount, 0)
    ELSE NULL
  END;
  v_remaining_balance := CASE
    WHEN v_final_payable IS NOT NULL THEN GREATEST(v_final_payable - v_booking.amount_received, 0)
    ELSE NULL
  END;
  v_remaining := GREATEST(v_booking.total_tickets - v_booking.admitted_tickets, 0);

  RETURN jsonb_build_object(
    'found', true,
    'code', 'FOUND',
    'already_redeemed', (v_remaining <= 0),
    'booking', to_jsonb(v_booking),
    'event', CASE WHEN v_event.id IS NOT NULL THEN to_jsonb(v_event) ELSE NULL END,
    'remaining_tickets', v_remaining,
    'final_payable', v_final_payable,
    'remaining_balance', v_remaining_balance,
    'last_entry_time', v_last_entry,
    'entry_logs', v_logs,
    'payment_transactions', v_txs,
    'entry_reversals', v_reversals,
    'guest_checkouts', v_checkouts
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.redeem_cmp_ticket(
  p_lookup TEXT,
  p_admit_count INTEGER,
  p_expected_event_id UUID DEFAULT NULL,
  p_allow_balance_override BOOLEAN DEFAULT false,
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
  v_event public.events;
  v_updated public.bookings;
  v_log public.entry_logs;
  v_remaining INTEGER;
  v_last_entry TIMESTAMPTZ;
  v_logs JSONB;
  v_final_payable NUMERIC;
  v_balance_due NUMERIC;
  v_unpaid_policy_allows BOOLEAN;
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

  -- Row-level lock prevents duplicate/concurrent gate admissions across devices
  SELECT * INTO v_booking
  FROM public.bookings
  WHERE qr_token::TEXT = v_trimmed
     OR upper(booking_id) = upper(v_trimmed)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'TICKET_NOT_FOUND',
      'message', 'INVALID TICKET — No matching booking found for this QR pass.'
    );
  END IF;

  IF v_booking.event_id IS NOT NULL THEN
    SELECT * INTO v_event FROM public.events WHERE id = v_booking.event_id LIMIT 1;
  END IF;

  IF v_booking.booking_status = 'Cancelled' OR v_booking.payment_status = 'Refunded' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'BOOKING_CANCELLED',
      'message', 'TICKET CANCELLED — ENTRY DENIED. This booking has been cancelled or refunded and cannot be admitted.',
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
  SELECT MAX(entry_time) INTO v_last_entry FROM public.entry_logs WHERE booking_id = v_booking.booking_id;

  IF v_remaining <= 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ALREADY_REDEEMED',
      'message', 'ALREADY REDEEMED — ENTRY DENIED. GUEST LIMIT REACHED (0 passes remaining).',
      'booking', to_jsonb(v_booking),
      'remaining_tickets', 0,
      'last_entry_time', v_last_entry
    );
  END IF;

  IF p_admit_count > v_remaining THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'EXCEEDS_REMAINING',
      'message', format('GUEST LIMIT REACHED — Cannot admit %s guests. Only %s ticket(s) remaining.', p_admit_count, v_remaining),
      'booking', to_jsonb(v_booking),
      'remaining_tickets', v_remaining,
      'last_entry_time', v_last_entry
    );
  END IF;

  -- Configurable admission policy for outstanding balances
  v_final_payable := CASE
    WHEN v_booking.total_amount IS NOT NULL THEN GREATEST(v_booking.total_amount - v_booking.discount_amount, 0)
    ELSE NULL
  END;
  v_balance_due := CASE
    WHEN v_final_payable IS NOT NULL THEN GREATEST(v_final_payable - v_booking.amount_received, 0)
    ELSE 0
  END;
  v_unpaid_policy_allows := COALESCE(v_event.allow_unpaid_entry, false);

  IF (
    (v_balance_due > 0 OR v_booking.payment_status IN ('Unpaid', 'Pending', 'Partial', 'Partially Paid'))
    AND NOT v_unpaid_policy_allows
    AND NOT (p_allow_balance_override AND p_staff_role IN ('admin', 'manager'))
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PAYMENT_REQUIRED',
      'message', format('Outstanding balance (%s) must be settled or waived before entry.', v_balance_due),
      'booking', to_jsonb(v_booking),
      'remaining_tickets', v_remaining,
      'remaining_balance', v_balance_due
    );
  END IF;

  UPDATE public.bookings
  SET admitted_tickets = admitted_tickets + p_admit_count, updated_at = now()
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
      jsonb_build_object('admitted_now', p_admit_count, 'total_admitted', v_updated.admitted_tickets)
    );
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.entry_time DESC), '[]'::JSONB)
  INTO v_logs FROM public.entry_logs l WHERE l.booking_id = v_updated.booking_id;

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

REVOKE ALL ON FUNCTION public.verify_cmp_ticket(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_cmp_ticket(TEXT, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.redeem_cmp_ticket(TEXT, INTEGER, UUID, BOOLEAN, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_cmp_ticket(TEXT, INTEGER, UUID, BOOLEAN, UUID, TEXT, TEXT) TO service_role;
