-- Migration 0009: Fix Cancelled Booking Financial Accounting + Add Transactional Admin-Only Reset Event Data RPCs
-- Strictly additive & idempotent. Preserves all existing staff_profiles, auth.users, schemas, RLS, and real events.

-- 1. Cancellation audit metadata on public.bookings
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_by_user_id UUID,
  ADD COLUMN IF NOT EXISTS cancelled_by_name TEXT,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;

-- 2. Update compute_cmp_payment_status so Cancelled bookings track Refunded vs Partially Paid / Unpaid accurately
CREATE OR REPLACE FUNCTION public.compute_cmp_payment_status(
  p_total_amount NUMERIC,
  p_amount_received NUMERIC,
  p_discount_amount NUMERIC,
  p_refunded_amount NUMERIC,
  p_booking_status TEXT,
  p_requested_status TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_final_payable NUMERIC;
  v_received NUMERIC;
  v_refunded NUMERIC;
BEGIN
  v_received := COALESCE(p_amount_received, 0);
  v_refunded := COALESCE(p_refunded_amount, 0);

  IF p_booking_status = 'Cancelled' THEN
    IF v_refunded > 0 THEN
      RETURN 'Refunded';
    ELSIF v_received > 0 THEN
      IF p_total_amount IS NOT NULL THEN
        v_final_payable := GREATEST(p_total_amount - COALESCE(p_discount_amount, 0), 0);
        IF v_received >= v_final_payable THEN
          RETURN 'Fully Paid';
        END IF;
        RETURN 'Partially Paid';
      END IF;
      RETURN COALESCE(p_requested_status, 'Paid');
    ELSE
      RETURN CASE WHEN p_total_amount IS NOT NULL THEN 'Unpaid' ELSE 'Pending' END;
    END IF;
  END IF;

  IF p_total_amount IS NULL THEN
    RETURN COALESCE(p_requested_status, CASE WHEN v_received > 0 THEN 'Paid' ELSE 'Pending' END);
  END IF;

  v_final_payable := GREATEST(p_total_amount - COALESCE(p_discount_amount, 0), 0);

  IF v_final_payable = 0 AND COALESCE(p_discount_amount, 0) > 0 AND v_received = 0 THEN
    RETURN 'Discounted';
  END IF;

  IF v_received >= v_final_payable THEN
    RETURN 'Fully Paid';
  ELSIF v_received > 0 THEN
    RETURN 'Partially Paid';
  ELSE
    RETURN 'Unpaid';
  END IF;
END;
$$;

-- 3. Prevent payments/discounts/waivers on cancelled bookings inside settle_cmp_payment
CREATE OR REPLACE FUNCTION public.settle_cmp_payment(
  p_booking_id TEXT,
  p_transaction_type TEXT,
  p_amount NUMERIC,
  p_payment_method TEXT DEFAULT 'Cash',
  p_transaction_ref TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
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
  v_booking public.bookings;
  v_updated public.bookings;
  v_existing_tx public.payment_transactions;
  v_new_tx public.payment_transactions;
  v_new_received NUMERIC;
  v_new_discount NUMERIC;
  v_new_refunded NUMERIC;
  v_new_status TEXT;
  v_final_payable NUMERIC;
  v_remaining NUMERIC;
BEGIN
  IF p_transaction_type NOT IN ('payment', 'discount', 'waiver', 'refund') THEN
    RAISE EXCEPTION 'Invalid transaction type: %', p_transaction_type;
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Settlement amount must be greater than 0';
  END IF;

  IF p_transaction_type IN ('discount', 'waiver', 'refund') AND (p_reason IS NULL OR char_length(trim(p_reason)) < 2) THEN
    RAISE EXCEPTION 'A reason is required for discounts, waivers, and refunds';
  END IF;

  IF p_idempotency_key IS NOT NULL AND trim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing_tx
    FROM public.payment_transactions
    WHERE idempotency_key = trim(p_idempotency_key)
    LIMIT 1;

    IF FOUND THEN
      SELECT * INTO v_updated FROM public.bookings WHERE booking_id = v_existing_tx.booking_id;
      v_final_payable := CASE WHEN v_updated.total_amount IS NOT NULL THEN GREATEST(v_updated.total_amount - v_updated.discount_amount, 0) ELSE NULL END;
      v_remaining := CASE
        WHEN v_updated.booking_status = 'Cancelled' THEN 0
        WHEN v_final_payable IS NOT NULL THEN GREATEST(v_final_payable - v_updated.amount_received, 0)
        ELSE NULL
      END;
      RETURN jsonb_build_object(
        'success', true,
        'duplicate_prevented', true,
        'booking', to_jsonb(v_updated),
        'transaction', to_jsonb(v_existing_tx),
        'final_payable', v_final_payable,
        'remaining_balance', v_remaining
      );
    END IF;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE upper(booking_id) = upper(trim(p_booking_id))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking % not found', p_booking_id;
  END IF;

  IF v_booking.booking_status = 'Cancelled' AND p_transaction_type <> 'refund' THEN
    RAISE EXCEPTION 'Cannot record payments, discounts, or waivers on cancelled booking %. Only refund transactions are permitted.', v_booking.booking_id;
  END IF;

  v_new_received := v_booking.amount_received;
  v_new_discount := v_booking.discount_amount;
  v_new_refunded := v_booking.refunded_amount;

  IF p_transaction_type = 'payment' THEN
    IF v_booking.total_amount IS NOT NULL THEN
      v_remaining := GREATEST(v_booking.total_amount - v_booking.discount_amount - v_booking.amount_received, 0);
      IF p_amount > v_remaining THEN
        RAISE EXCEPTION 'Payment amount (%) exceeds remaining balance (%)', p_amount, v_remaining;
      END IF;
    END IF;
    v_new_received := v_booking.amount_received + p_amount;
  ELSIF p_transaction_type IN ('discount', 'waiver') THEN
    IF v_booking.total_amount IS NOT NULL THEN
      v_remaining := GREATEST(v_booking.total_amount - v_booking.discount_amount - v_booking.amount_received, 0);
      IF p_amount > v_remaining THEN
        RAISE EXCEPTION 'Adjustment (%) exceeds remaining balance (%)', p_amount, v_remaining;
      END IF;
    END IF;
    v_new_discount := v_booking.discount_amount + p_amount;
  ELSIF p_transaction_type = 'refund' THEN
    IF p_amount > (v_booking.amount_received - v_booking.refunded_amount) THEN
      RAISE EXCEPTION 'Refund cannot exceed refundable balance (collected minus refunded)';
    END IF;
    v_new_refunded := v_booking.refunded_amount + p_amount;
  END IF;

  v_new_status := public.compute_cmp_payment_status(
    v_booking.total_amount, v_new_received, v_new_discount, v_new_refunded, v_booking.booking_status, NULL
  );

  UPDATE public.bookings
  SET
    amount_received = v_new_received,
    discount_amount = v_new_discount,
    discount_reason = CASE
      WHEN p_transaction_type IN ('discount', 'waiver')
      THEN concat_ws(' | ', NULLIF(discount_reason, ''), trim(p_reason))
      ELSE discount_reason
    END,
    refunded_amount = v_new_refunded,
    payment_status = v_new_status,
    updated_at = now()
  WHERE id = v_booking.id
  RETURNING * INTO v_updated;

  INSERT INTO public.payment_transactions (
    booking_id, transaction_type, amount, payment_method, transaction_ref,
    reason, idempotency_key, staff_user_id, staff_name, staff_role
  )
  VALUES (
    v_updated.booking_id,
    p_transaction_type,
    p_amount,
    CASE WHEN p_transaction_type IN ('discount', 'waiver') THEN 'Adjustment' ELSE COALESCE(p_payment_method, 'Cash') END,
    NULLIF(trim(COALESCE(p_transaction_ref, '')), ''),
    NULLIF(trim(COALESCE(p_reason, '')), ''),
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    p_staff_user_id,
    COALESCE(p_staff_name, 'Staff'),
    COALESCE(p_staff_role, 'gate_staff')
  )
  RETURNING * INTO v_new_tx;

  INSERT INTO public.staff_activity_logs (
    staff_user_id, staff_name, staff_role, action, target_type, target_id, details
  )
  VALUES (
    p_staff_user_id,
    COALESCE(p_staff_name, 'Staff'),
    COALESCE(p_staff_role, 'gate_staff'),
    'SETTLE_' || upper(p_transaction_type),
    'booking',
    v_updated.booking_id,
    jsonb_build_object(
      'amount', p_amount,
      'method', v_new_tx.payment_method,
      'reason', p_reason,
      'payment_status', v_updated.payment_status
    )
  );

  v_final_payable := CASE WHEN v_updated.total_amount IS NOT NULL THEN GREATEST(v_updated.total_amount - v_updated.discount_amount, 0) ELSE NULL END;
  v_remaining := CASE
    WHEN v_updated.booking_status = 'Cancelled' THEN 0
    WHEN v_final_payable IS NOT NULL THEN GREATEST(v_final_payable - v_updated.amount_received, 0)
    ELSE NULL
  END;

  RETURN jsonb_build_object(
    'success', true,
    'duplicate_prevented', false,
    'booking', to_jsonb(v_updated),
    'transaction', to_jsonb(v_new_tx),
    'final_payable', v_final_payable,
    'remaining_balance', v_remaining
  );
END;
$$;

-- 4. Update update_cmp_booking to track cancellation audit fields and reject duplicate cancellations
DROP FUNCTION IF EXISTS public.update_cmp_booking(TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.update_cmp_booking(TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, UUID, TEXT, TEXT);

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
  p_cancellation_reason TEXT DEFAULT NULL,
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
  v_new_total_amount NUMERIC;
  v_derived_payment_status TEXT;
  v_is_cancelling_now BOOLEAN;
BEGIN
  IF p_amount_received IS NOT NULL OR p_payment_status IS NOT NULL OR p_refunded_amount IS NOT NULL THEN
    RAISE EXCEPTION 'Direct financial edits are not permitted on update_cmp_booking; use settle_cmp_payment to record payments, discounts, waivers, or refunds';
  END IF;

  SELECT * INTO v_existing
  FROM public.bookings
  WHERE upper(booking_id) = upper(trim(p_booking_id))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking % not found', p_booking_id;
  END IF;

  IF p_booking_status = 'Cancelled' AND v_existing.booking_status = 'Cancelled' THEN
    RAISE EXCEPTION 'Booking % is already cancelled.', v_existing.booking_id;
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

  IF p_total_amount IS NOT NULL AND p_total_amount < 0 THEN
    RAISE EXCEPTION 'Total booking value cannot be negative';
  END IF;

  v_is_cancelling_now := (v_new_status = 'Cancelled' AND v_existing.booking_status <> 'Cancelled');
  v_new_total_amount := COALESCE(p_total_amount, v_existing.total_amount);
  v_derived_payment_status := public.compute_cmp_payment_status(
    v_new_total_amount,
    v_existing.amount_received,
    v_existing.discount_amount,
    v_existing.refunded_amount,
    v_new_status,
    v_existing.payment_status
  );

  UPDATE public.bookings
  SET
    customer_name = COALESCE(NULLIF(trim(p_customer_name), ''), customer_name),
    mobile = COALESCE(NULLIF(trim(p_mobile), ''), mobile),
    total_tickets = v_new_tickets,
    booking_status = v_new_status,
    payment_status = v_derived_payment_status,
    meal_preference = CASE WHEN p_meal_preference IS NULL THEN meal_preference ELSE NULLIF(trim(p_meal_preference), '') END,
    comments = CASE WHEN p_comments IS NULL THEN comments ELSE NULLIF(trim(p_comments), '') END,
    total_amount = v_new_total_amount,
    cancelled_at = CASE WHEN v_is_cancelling_now THEN now() ELSE cancelled_at END,
    cancelled_by_user_id = CASE WHEN v_is_cancelling_now THEN p_staff_user_id ELSE cancelled_by_user_id END,
    cancelled_by_name = CASE WHEN v_is_cancelling_now THEN COALESCE(NULLIF(trim(p_staff_name), ''), 'Staff') ELSE cancelled_by_name END,
    cancellation_reason = CASE
      WHEN v_is_cancelling_now THEN COALESCE(NULLIF(trim(COALESCE(p_cancellation_reason, '')), ''), 'Cancelled by management')
      ELSE cancellation_reason
    END,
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
      CASE WHEN v_is_cancelling_now THEN 'CANCEL_BOOKING' ELSE 'UPDATE_BOOKING' END,
      'booking',
      v_updated.booking_id,
      jsonb_build_object(
        'booking_status', v_updated.booking_status,
        'total_tickets', v_updated.total_tickets,
        'payment_status', v_updated.payment_status,
        'total_amount', v_updated.total_amount,
        'cancellation_reason', v_updated.cancellation_reason
      )
    );
  END IF;

  RETURN v_updated;
END;
$$;

-- 5. Fix get_cmp_dashboard_overview: strictly exclude Cancelled bookings from active revenue / received / outstanding,
-- while surfacing cancelled_booking_value, cancelled_collected, refunded_amount, and refund_due separately.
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
  v_transactions JSONB;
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
    'checked_out_guests', COALESCE(SUM(checked_out_tickets) FILTER (WHERE booking_status <> 'Cancelled'), 0),
    'pending_guests', COALESCE(SUM(GREATEST(total_tickets - admitted_tickets, 0)) FILTER (WHERE booking_status <> 'Cancelled'), 0),
    'not_checked_in_bookings', COUNT(*) FILTER (WHERE booking_status <> 'Cancelled' AND admitted_tickets = 0),
    'in_process_bookings', COUNT(*) FILTER (WHERE booking_status <> 'Cancelled' AND admitted_tickets > 0 AND admitted_tickets < total_tickets),
    'fully_checked_in_bookings', COUNT(*) FILTER (WHERE booking_status <> 'Cancelled' AND admitted_tickets >= total_tickets),
    'fully_paid_bookings', COUNT(*) FILTER (WHERE booking_status <> 'Cancelled' AND payment_status IN ('Paid', 'Fully Paid', 'Discounted')),
    'partially_paid_bookings', COUNT(*) FILTER (WHERE booking_status <> 'Cancelled' AND payment_status IN ('Partial', 'Partially Paid')),
    'pending_payment_bookings', COUNT(*) FILTER (WHERE booking_status <> 'Cancelled' AND payment_status IN ('Pending', 'Unpaid')),
    'amount_received', COALESCE(SUM(amount_received) FILTER (WHERE booking_status <> 'Cancelled'), 0),
    'discount_amount', COALESCE(SUM(discount_amount) FILTER (WHERE booking_status <> 'Cancelled'), 0),
    'refunded_amount', COALESCE(SUM(refunded_amount), 0),
    'total_booking_value', COALESCE(SUM(total_amount) FILTER (WHERE total_amount IS NOT NULL AND booking_status <> 'Cancelled'), 0),
    'outstanding_balance', COALESCE(SUM(GREATEST(total_amount - discount_amount - amount_received, 0)) FILTER (WHERE total_amount IS NOT NULL AND booking_status <> 'Cancelled'), 0),
    'bookings_with_total_value', COUNT(*) FILTER (WHERE total_amount IS NOT NULL AND booking_status <> 'Cancelled'),
    'cancelled_booking_value', COALESCE(SUM(total_amount) FILTER (WHERE booking_status = 'Cancelled' AND total_amount IS NOT NULL), 0),
    'cancelled_collected', COALESCE(SUM(amount_received) FILTER (WHERE booking_status = 'Cancelled'), 0),
    'refund_due', COALESCE(SUM(GREATEST(amount_received - refunded_amount, 0)) FILTER (WHERE booking_status = 'Cancelled'), 0)
  )
  INTO v_stats
  FROM public.bookings b
  WHERE (p_event_id IS NULL OR b.event_id = p_event_id)
    AND (p_date_from IS NULL OR b.created_at >= p_date_from)
    AND (p_date_to IS NULL OR b.created_at <= p_date_to);

  SELECT COALESCE(jsonb_agg(to_jsonb(b) ORDER BY b.created_at DESC), '[]'::JSONB)
  INTO v_bookings
  FROM (
    SELECT * FROM public.bookings b
    WHERE (p_event_id IS NULL OR b.event_id = p_event_id)
      AND (p_date_from IS NULL OR b.created_at >= p_date_from)
      AND (p_date_to IS NULL OR b.created_at <= p_date_to)
    ORDER BY b.created_at DESC
    LIMIT 500
  ) b;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id, 'booking_id', l.booking_id, 'admitted_now', l.admitted_now,
        'entry_time', l.entry_time, 'staff_user_id', l.staff_user_id,
        'staff_name', l.staff_name, 'staff_role', l.staff_role,
        'customer_name', bk.customer_name
      )
      ORDER BY l.entry_time DESC
    ),
    '[]'::JSONB
  )
  INTO v_recent_logs
  FROM (
    SELECT el.* FROM public.entry_logs el
    JOIN public.bookings bk2 ON bk2.booking_id = el.booking_id
    WHERE (p_event_id IS NULL OR bk2.event_id = p_event_id)
      AND (p_date_from IS NULL OR el.entry_time >= p_date_from)
      AND (p_date_to IS NULL OR el.entry_time <= p_date_to)
    ORDER BY el.entry_time DESC
    LIMIT 100
  ) l
  LEFT JOIN public.bookings bk ON bk.booking_id = l.booking_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC), '[]'::JSONB)
  INTO v_transactions
  FROM (
    SELECT pt.* FROM public.payment_transactions pt
    JOIN public.bookings bk3 ON bk3.booking_id = pt.booking_id
    WHERE (p_event_id IS NULL OR bk3.event_id = p_event_id)
    ORDER BY pt.created_at DESC
    LIMIT 200
  ) t;

  SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.created_at ASC), '[]'::JSONB)
  INTO v_events
  FROM public.events e;

  RETURN jsonb_build_object(
    'stats', v_stats,
    'bookings', v_bookings,
    'recent_logs', v_recent_logs,
    'payment_transactions', v_transactions,
    'events', v_events,
    'fetched_at', now()
  );
END;
$$;

-- 6. Read-only Reset Preview RPC
CREATE OR REPLACE FUNCTION public.get_cmp_reset_preview()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_counts JSONB;
  v_qa_events JSONB;
  v_preserved_events JSONB;
  v_staff_preserved INTEGER;
BEGIN
  SELECT jsonb_build_object(
    'bookings', (SELECT COUNT(*) FROM public.bookings),
    'payment_transactions', (SELECT COUNT(*) FROM public.payment_transactions),
    'entry_logs', (SELECT COUNT(*) FROM public.entry_logs),
    'entry_reversals', (SELECT COUNT(*) FROM public.entry_reversals),
    'guest_checkouts', (SELECT COUNT(*) FROM public.guest_checkouts),
    'potential_customers', (SELECT COUNT(*) FROM public.potential_customers),
    'lead_call_history', (SELECT COUNT(*) FROM public.lead_call_history),
    'qa_events', (SELECT COUNT(*) FROM public.events WHERE name ~* '^QA\s*-')
  ) INTO v_counts;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', e.id,
        'name', e.name,
        'event_date', e.event_date,
        'status', e.status,
        'capacity', e.capacity,
        'ticket_price', e.ticket_price,
        'booking_count', (SELECT COUNT(*) FROM public.bookings b WHERE b.event_id = e.id),
        'lead_count', (SELECT COUNT(*) FROM public.potential_customers pc WHERE pc.event_id = e.id)
      )
      ORDER BY e.created_at ASC
    ),
    '[]'::JSONB
  )
  INTO v_qa_events
  FROM public.events e
  WHERE e.name ~* '^QA\s*-';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', e.id,
        'name', e.name,
        'event_date', e.event_date,
        'status', e.status,
        'capacity', e.capacity,
        'ticket_price', e.ticket_price,
        'booking_count', (SELECT COUNT(*) FROM public.bookings b WHERE b.event_id = e.id),
        'lead_count', (SELECT COUNT(*) FROM public.potential_customers pc WHERE pc.event_id = e.id)
      )
      ORDER BY e.created_at ASC
    ),
    '[]'::JSONB
  )
  INTO v_preserved_events
  FROM public.events e
  WHERE e.name !~* '^QA\s*-';

  SELECT COUNT(*) INTO v_staff_preserved FROM public.staff_profiles;

  RETURN jsonb_build_object(
    'counts', v_counts,
    'qa_events', v_qa_events,
    'preserved_events', v_preserved_events,
    'staff_preserved', v_staff_preserved,
    'previewed_at', now()
  );
END;
$$;

-- 7. Transactional Admin-Only Reset Execution RPC (FK-ordered deletes, strict QA event classification guard, audit logged)
CREATE OR REPLACE FUNCTION public.reset_cmp_event_data(
  p_approved_qa_event_ids UUID[],
  p_staff_user_id UUID,
  p_staff_name TEXT,
  p_staff_role TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_non_qa_count INTEGER := 0;
  v_del_lead_calls INTEGER := 0;
  v_del_leads INTEGER := 0;
  v_del_reversals INTEGER := 0;
  v_del_checkouts INTEGER := 0;
  v_del_payments INTEGER := 0;
  v_del_entry_logs INTEGER := 0;
  v_del_bookings INTEGER := 0;
  v_del_qa_events INTEGER := 0;
  v_deleted_event_names TEXT[] := ARRAY[]::TEXT[];
  v_preserved_event_names TEXT[] := ARRAY[]::TEXT[];
  v_staff_preserved INTEGER := 0;
  v_total_deleted INTEGER := 0;
BEGIN
  IF p_approved_qa_event_ids IS NOT NULL AND array_length(p_approved_qa_event_ids, 1) > 0 THEN
    SELECT COUNT(*)
    INTO v_non_qa_count
    FROM public.events
    WHERE id = ANY(p_approved_qa_event_ids)
      AND name !~* '^QA\s*-';

    IF v_non_qa_count > 0 THEN
      RAISE EXCEPTION 'Refused to delete non-QA event(s). Only events prefixed with "QA -" may be included in reset.';
    END IF;

    SELECT COALESCE(array_agg(name ORDER BY created_at ASC), ARRAY[]::TEXT[])
    INTO v_deleted_event_names
    FROM public.events
    WHERE id = ANY(p_approved_qa_event_ids)
      AND name ~* '^QA\s*-';
  END IF;

  -- Execute deletes strictly in foreign-key leaf-to-parent order
  DELETE FROM public.lead_call_history;
  GET DIAGNOSTICS v_del_lead_calls = ROW_COUNT;

  DELETE FROM public.potential_customers;
  GET DIAGNOSTICS v_del_leads = ROW_COUNT;

  DELETE FROM public.entry_reversals;
  GET DIAGNOSTICS v_del_reversals = ROW_COUNT;

  DELETE FROM public.guest_checkouts;
  GET DIAGNOSTICS v_del_checkouts = ROW_COUNT;

  DELETE FROM public.payment_transactions;
  GET DIAGNOSTICS v_del_payments = ROW_COUNT;

  DELETE FROM public.entry_logs;
  GET DIAGNOSTICS v_del_entry_logs = ROW_COUNT;

  DELETE FROM public.bookings;
  GET DIAGNOSTICS v_del_bookings = ROW_COUNT;

  IF p_approved_qa_event_ids IS NOT NULL AND array_length(p_approved_qa_event_ids, 1) > 0 THEN
    DELETE FROM public.events
    WHERE id = ANY(p_approved_qa_event_ids)
      AND name ~* '^QA\s*-';
    GET DIAGNOSTICS v_del_qa_events = ROW_COUNT;
  END IF;

  SELECT COALESCE(array_agg(name ORDER BY created_at ASC), ARRAY[]::TEXT[])
  INTO v_preserved_event_names
  FROM public.events;

  SELECT COUNT(*) INTO v_staff_preserved FROM public.staff_profiles;

  v_total_deleted := v_del_lead_calls + v_del_leads + v_del_reversals + v_del_checkouts +
                     v_del_payments + v_del_entry_logs + v_del_bookings + v_del_qa_events;

  INSERT INTO public.staff_activity_logs (
    staff_user_id, staff_name, staff_role, action, target_type, target_id, details
  )
  VALUES (
    p_staff_user_id,
    COALESCE(p_staff_name, 'Admin'),
    COALESCE(p_staff_role, 'admin'),
    'RESET_EVENT_DATA',
    'system',
    'operational_reset',
    jsonb_build_object(
      'already_clean', v_total_deleted = 0,
      'deleted', jsonb_build_object(
        'lead_call_history', v_del_lead_calls,
        'potential_customers', v_del_leads,
        'entry_reversals', v_del_reversals,
        'guest_checkouts', v_del_checkouts,
        'payment_transactions', v_del_payments,
        'entry_logs', v_del_entry_logs,
        'bookings', v_del_bookings,
        'qa_events', v_del_qa_events
      ),
      'deleted_event_names', v_deleted_event_names,
      'preserved_event_names', v_preserved_event_names,
      'staff_preserved', v_staff_preserved
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'already_clean', v_total_deleted = 0,
    'deleted', jsonb_build_object(
      'lead_call_history', v_del_lead_calls,
      'potential_customers', v_del_leads,
      'entry_reversals', v_del_reversals,
      'guest_checkouts', v_del_checkouts,
      'payment_transactions', v_del_payments,
      'entry_logs', v_del_entry_logs,
      'bookings', v_del_bookings,
      'qa_events', v_del_qa_events
    ),
    'deleted_event_names', v_deleted_event_names,
    'preserved_event_names', v_preserved_event_names,
    'staff_preserved', v_staff_preserved,
    'executed_at', now()
  );
END;
$$;

-- 8. Lock down RPC execution strictly to service_role
REVOKE ALL ON FUNCTION public.update_cmp_booking(TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_cmp_booking(TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.get_cmp_dashboard_overview(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_cmp_dashboard_overview(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;

REVOKE ALL ON FUNCTION public.get_cmp_reset_preview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_cmp_reset_preview() TO service_role;

REVOKE ALL ON FUNCTION public.reset_cmp_event_data(UUID[], UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_cmp_event_data(UUID[], UUID, TEXT, TEXT) TO service_role;
