-- Hotel CM Park Event Management – Production Readiness Upgrade (V2.2)
-- Safe, additive, backward-compatible migration.
-- Preserves all existing V1/V2 bookings, entry_logs, and events records.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Update booking_id format constraint to support BOTH existing V1 sequential IDs
--    and new cryptographically random IDs (CMP-XXXX-YYYY).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_booking_id_format'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings DROP CONSTRAINT chk_bookings_booking_id_format;
  END IF;

  ALTER TABLE public.bookings
    ADD CONSTRAINT chk_bookings_booking_id_format
    CHECK (
      booking_id ~ '^CMP-2027-[0-9]{4,}$'
      OR booking_id ~ '^CMP-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$'
    );
END $$;

-- 2. Expand payment_status constraint safely to support full payment lifecycle
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_payment_status'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings DROP CONSTRAINT chk_bookings_payment_status;
  END IF;

  ALTER TABLE public.bookings
    ADD CONSTRAINT chk_bookings_payment_status
    CHECK (
      payment_status IN (
        'Paid', 'Partial', 'Pending',
        'Unpaid', 'Partially Paid', 'Fully Paid', 'Discounted', 'Refunded'
      )
    );
END $$;

-- 3. Add discount & checkout tracking columns to bookings
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_reason TEXT,
  ADD COLUMN IF NOT EXISTS checked_out_tickets INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_discount_nonnegative'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_discount_nonnegative CHECK (discount_amount >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_bookings_checked_out_range'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_checked_out_range
      CHECK (checked_out_tickets >= 0 AND checked_out_tickets <= admitted_tickets);
  END IF;
END $$;

-- 4. Add configurable unpaid-entry admission policy on events
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS allow_unpaid_entry BOOLEAN NOT NULL DEFAULT false;

-- 5. Immutable Payment Transactions Ledger
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id TEXT NOT NULL REFERENCES public.bookings(booking_id) ON DELETE RESTRICT,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('payment', 'discount', 'waiver', 'refund')),
  amount NUMERIC NOT NULL CHECK (amount >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Cash', 'UPI', 'Card', 'Bank Transfer', 'Other', 'Adjustment')),
  transaction_ref TEXT,
  reason TEXT,
  idempotency_key TEXT UNIQUE,
  staff_user_id UUID,
  staff_name TEXT NOT NULL,
  staff_role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_payment_tx_booking_time
  ON public.payment_transactions (booking_id, created_at DESC);

-- 6. Immutable Check-in Reversals Audit Table (preserves original entry_logs)
CREATE TABLE IF NOT EXISTS public.entry_reversals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id TEXT NOT NULL REFERENCES public.bookings(booking_id) ON DELETE RESTRICT,
  entry_log_id UUID REFERENCES public.entry_logs(id) ON DELETE RESTRICT,
  reversed_count INTEGER NOT NULL CHECK (reversed_count >= 1),
  reason TEXT NOT NULL,
  staff_user_id UUID,
  staff_name TEXT NOT NULL,
  staff_role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.entry_reversals ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_entry_reversals_booking_time
  ON public.entry_reversals (booking_id, created_at DESC);

-- 7. Separate Guest Checkouts Audit Table (preserves entry_logs and admitted_tickets)
CREATE TABLE IF NOT EXISTS public.guest_checkouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id TEXT NOT NULL REFERENCES public.bookings(booking_id) ON DELETE RESTRICT,
  checked_out_now INTEGER NOT NULL CHECK (checked_out_now >= 1),
  notes TEXT,
  staff_user_id UUID,
  staff_name TEXT NOT NULL,
  staff_role TEXT NOT NULL,
  checkout_time TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.guest_checkouts ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_guest_checkouts_booking_time
  ON public.guest_checkouts (booking_id, checkout_time DESC);

-- 8. Cryptographically Random Non-Sequential Booking ID Generator (CMP-XXXX-YYYY)
CREATE OR REPLACE FUNCTION public.generate_random_cmp_booking_id()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
    v_bytes := gen_random_bytes(8);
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

-- Helper: Derive normalized payment status from financial totals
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
BEGIN
  IF p_booking_status = 'Cancelled' AND COALESCE(p_refunded_amount, 0) > 0 THEN
    RETURN 'Refunded';
  END IF;

  IF p_total_amount IS NULL THEN
    RETURN COALESCE(p_requested_status, CASE WHEN COALESCE(p_amount_received, 0) > 0 THEN 'Paid' ELSE 'Pending' END);
  END IF;

  v_final_payable := GREATEST(p_total_amount - COALESCE(p_discount_amount, 0), 0);

  IF v_final_payable = 0 AND COALESCE(p_discount_amount, 0) > 0 AND COALESCE(p_amount_received, 0) = 0 THEN
    RETURN 'Discounted';
  END IF;

  IF COALESCE(p_amount_received, 0) >= v_final_payable THEN
    RETURN 'Fully Paid';
  ELSIF COALESCE(p_amount_received, 0) > 0 THEN
    RETURN 'Partially Paid';
  ELSE
    RETURN 'Unpaid';
  END IF;
END;
$$;

-- 9. Updated Create Booking RPC using cryptographically random Booking IDs + payment ledger
DROP FUNCTION IF EXISTS public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, NUMERIC, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, TEXT);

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
  p_discount_amount NUMERIC DEFAULT 0,
  p_discount_reason TEXT DEFAULT NULL,
  p_payment_method TEXT DEFAULT 'Cash',
  p_transaction_ref TEXT DEFAULT NULL,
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
  v_booking_id TEXT;
  v_event_id UUID;
  v_event public.events;
  v_booked_guests INTEGER;
  v_meal TEXT;
  v_booking_status TEXT;
  v_total_amount NUMERIC;
  v_discount NUMERIC;
  v_received NUMERIC;
  v_final_status TEXT;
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

  v_received := COALESCE(p_amount_received, 0);
  v_discount := COALESCE(p_discount_amount, 0);

  IF v_received < 0 OR v_discount < 0 THEN
    RAISE EXCEPTION 'Payment and discount amounts cannot be negative';
  END IF;

  IF COALESCE(NULLIF(trim(COALESCE(p_payment_status, '')), ''), 'Pending') NOT IN ('Paid', 'Partial', 'Pending') THEN
    RAISE EXCEPTION 'Payment status must be Paid, Partial, or Pending';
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
    SELECT * INTO v_event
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

    IF v_booking_status <> 'Cancelled' AND (v_booked_guests + p_total_tickets) > v_event.capacity THEN
      RAISE EXCEPTION 'Event capacity exceeded (% remaining)', GREATEST(v_event.capacity - v_booked_guests, 0);
    END IF;
  END IF;

  v_total_amount := p_total_amount;
  IF v_total_amount IS NULL AND v_event.id IS NOT NULL AND COALESCE(v_event.ticket_price, 0) > 0 THEN
    v_total_amount := v_event.ticket_price * p_total_tickets;
  END IF;

  IF v_discount > 0 AND (p_discount_reason IS NULL OR length(trim(p_discount_reason)) = 0) THEN
    RAISE EXCEPTION 'A reason is required when applying a discount';
  END IF;

  v_final_status := public.compute_cmp_payment_status(
    v_total_amount, v_received, v_discount, 0, v_booking_status, p_payment_status
  );

  v_booking_id := public.generate_random_cmp_booking_id();

  INSERT INTO public.bookings (
    booking_id, customer_name, mobile, total_tickets, admitted_tickets, checked_out_tickets,
    amount_received, total_amount, discount_amount, discount_reason, refunded_amount,
    payment_status, booking_status, qr_token, comments, meal_preference, event_id, updated_at
  )
  VALUES (
    v_booking_id,
    trim(p_customer_name),
    trim(p_mobile),
    p_total_tickets,
    0,
    0,
    v_received,
    v_total_amount,
    v_discount,
    NULLIF(trim(COALESCE(p_discount_reason, '')), ''),
    0,
    v_final_status,
    v_booking_status,
    gen_random_uuid(),
    NULLIF(trim(COALESCE(p_comments, '')), ''),
    v_meal,
    v_event_id,
    now()
  )
  RETURNING * INTO v_created;

  IF v_received > 0 THEN
    INSERT INTO public.payment_transactions (
      booking_id, transaction_type, amount, payment_method, transaction_ref,
      reason, staff_user_id, staff_name, staff_role
    )
    VALUES (
      v_created.booking_id,
      'payment',
      v_received,
      COALESCE(NULLIF(trim(COALESCE(p_payment_method, '')), ''), 'Cash'),
      NULLIF(trim(COALESCE(p_transaction_ref, '')), ''),
      'Initial booking payment',
      p_staff_user_id,
      COALESCE(p_staff_name, 'Staff'),
      COALESCE(p_staff_role, 'manager')
    );
  END IF;

  IF v_discount > 0 THEN
    INSERT INTO public.payment_transactions (
      booking_id, transaction_type, amount, payment_method, reason,
      staff_user_id, staff_name, staff_role
    )
    VALUES (
      v_created.booking_id,
      'discount',
      v_discount,
      'Adjustment',
      trim(p_discount_reason),
      p_staff_user_id,
      COALESCE(p_staff_name, 'Staff'),
      COALESCE(p_staff_role, 'manager')
    );
  END IF;

  IF p_staff_name IS NOT NULL THEN
    INSERT INTO public.staff_activity_logs (
      staff_user_id, staff_name, staff_role, action, target_type, target_id, details
    )
    VALUES (
      p_staff_user_id,
      p_staff_name,
      COALESCE(p_staff_role, 'manager'),
      'CREATE_BOOKING',
      'booking',
      v_created.booking_id,
      jsonb_build_object(
        'customer_name', v_created.customer_name,
        'total_tickets', v_created.total_tickets,
        'amount_received', v_received,
        'discount_amount', v_discount
      )
    );
  END IF;

  RETURN v_created;
END;
$$;

-- 10. Atomic Payment Settlement / Discount / Waiver / Refund RPC
CREATE OR REPLACE FUNCTION public.settle_cmp_payment(
  p_booking_id TEXT,
  p_transaction_type TEXT,
  p_amount NUMERIC,
  p_payment_method TEXT DEFAULT 'Cash',
  p_transaction_ref TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_staff_user_id UUID DEFAULT NULL,
  p_staff_name TEXT DEFAULT 'Staff',
  p_staff_role TEXT DEFAULT 'gate_staff'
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
  v_final_payable NUMERIC;
  v_remaining NUMERIC;
  v_new_status TEXT;
BEGIN
  IF p_transaction_type NOT IN ('payment', 'discount', 'waiver', 'refund') THEN
    RAISE EXCEPTION 'Invalid transaction type';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than 0';
  END IF;

  IF p_transaction_type IN ('discount', 'waiver', 'refund') AND p_staff_role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only Admin or Manager can approve discounts, waivers, or refunds';
  END IF;

  IF p_transaction_type IN ('discount', 'waiver', 'refund') AND (p_reason IS NULL OR length(trim(p_reason)) < 2) THEN
    RAISE EXCEPTION 'A mandatory reason is required for discounts, waivers, or refunds';
  END IF;

  -- Idempotency check to prevent duplicate payment entries on double-clicks/retries
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing_tx
    FROM public.payment_transactions
    WHERE idempotency_key = trim(p_idempotency_key)
    LIMIT 1;

    IF FOUND THEN
      SELECT * INTO v_booking FROM public.bookings WHERE booking_id = v_existing_tx.booking_id;
      RETURN jsonb_build_object(
        'success', true,
        'duplicate_prevented', true,
        'booking', to_jsonb(v_booking),
        'transaction', to_jsonb(v_existing_tx)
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
      RAISE EXCEPTION 'Refund cannot exceed net received amount';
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
  v_remaining := CASE WHEN v_final_payable IS NOT NULL THEN GREATEST(v_final_payable - v_updated.amount_received, 0) ELSE NULL END;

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

-- 10b. Harden Update / Cancel Booking RPC (V2.2: prevent ledger bypass via update_cmp_booking)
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
  v_new_total_amount NUMERIC;
  v_derived_payment_status TEXT;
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
        'payment_status', v_updated.payment_status,
        'total_amount', v_updated.total_amount
      )
    );
  END IF;

  RETURN v_updated;
END;
$$;

-- 11. Check-in Reversal RPC (Admin/Manager only; preserves original entry_logs)
CREATE OR REPLACE FUNCTION public.reverse_cmp_checkin(
  p_booking_id TEXT,
  p_reverse_count INTEGER,
  p_reason TEXT,
  p_entry_log_id UUID DEFAULT NULL,
  p_staff_user_id UUID DEFAULT NULL,
  p_staff_name TEXT DEFAULT 'Admin',
  p_staff_role TEXT DEFAULT 'admin'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings;
  v_updated public.bookings;
  v_reversal public.entry_reversals;
BEGIN
  IF p_staff_role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Only Admin or Manager can reverse check-ins';
  END IF;

  IF p_reverse_count IS NULL OR p_reverse_count < 1 THEN
    RAISE EXCEPTION 'Reversal count must be at least 1';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'A mandatory reason (at least 3 characters) is required for check-in reversal';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE upper(booking_id) = upper(trim(p_booking_id))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking % not found', p_booking_id;
  END IF;

  IF p_reverse_count > v_booking.admitted_tickets THEN
    RAISE EXCEPTION 'Cannot reverse % guests; only % currently checked in', p_reverse_count, v_booking.admitted_tickets;
  END IF;

  UPDATE public.bookings
  SET
    admitted_tickets = admitted_tickets - p_reverse_count,
    checked_out_tickets = LEAST(checked_out_tickets, admitted_tickets - p_reverse_count),
    updated_at = now()
  WHERE id = v_booking.id
  RETURNING * INTO v_updated;

  INSERT INTO public.entry_reversals (
    booking_id, entry_log_id, reversed_count, reason,
    staff_user_id, staff_name, staff_role
  )
  VALUES (
    v_updated.booking_id,
    p_entry_log_id,
    p_reverse_count,
    trim(p_reason),
    p_staff_user_id,
    COALESCE(p_staff_name, 'Admin'),
    p_staff_role
  )
  RETURNING * INTO v_reversal;

  INSERT INTO public.staff_activity_logs (
    staff_user_id, staff_name, staff_role, action, target_type, target_id, details
  )
  VALUES (
    p_staff_user_id,
    COALESCE(p_staff_name, 'Admin'),
    p_staff_role,
    'REVERSE_CHECK_IN',
    'booking',
    v_updated.booking_id,
    jsonb_build_object(
      'reversed_count', p_reverse_count,
      'reason', trim(p_reason),
      'admitted_tickets_after', v_updated.admitted_tickets
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'booking', to_jsonb(v_updated),
    'reversal', to_jsonb(v_reversal)
  );
END;
$$;

-- 12. Separate Guest Checkout RPC (preserves admitted_tickets and entry_logs)
CREATE OR REPLACE FUNCTION public.checkout_cmp_guests(
  p_booking_id TEXT,
  p_checkout_count INTEGER,
  p_notes TEXT DEFAULT NULL,
  p_staff_user_id UUID DEFAULT NULL,
  p_staff_name TEXT DEFAULT 'Gate Staff',
  p_staff_role TEXT DEFAULT 'gate_staff'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings;
  v_updated public.bookings;
  v_checkout public.guest_checkouts;
  v_eligible INTEGER;
BEGIN
  IF p_checkout_count IS NULL OR p_checkout_count < 1 THEN
    RAISE EXCEPTION 'Checkout quantity must be at least 1';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE upper(booking_id) = upper(trim(p_booking_id))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking % not found', p_booking_id;
  END IF;

  v_eligible := GREATEST(v_booking.admitted_tickets - v_booking.checked_out_tickets, 0);
  IF v_eligible <= 0 THEN
    RAISE EXCEPTION 'No checked-in guests remaining to check out';
  END IF;

  IF p_checkout_count > v_eligible THEN
    RAISE EXCEPTION 'Cannot check out % guests; only % currently inside venue', p_checkout_count, v_eligible;
  END IF;

  UPDATE public.bookings
  SET
    checked_out_tickets = checked_out_tickets + p_checkout_count,
    updated_at = now()
  WHERE id = v_booking.id
  RETURNING * INTO v_updated;

  INSERT INTO public.guest_checkouts (
    booking_id, checked_out_now, notes,
    staff_user_id, staff_name, staff_role
  )
  VALUES (
    v_updated.booking_id,
    p_checkout_count,
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    p_staff_user_id,
    COALESCE(p_staff_name, 'Gate Staff'),
    COALESCE(p_staff_role, 'gate_staff')
  )
  RETURNING * INTO v_checkout;

  INSERT INTO public.staff_activity_logs (
    staff_user_id, staff_name, staff_role, action, target_type, target_id, details
  )
  VALUES (
    p_staff_user_id,
    COALESCE(p_staff_name, 'Gate Staff'),
    COALESCE(p_staff_role, 'gate_staff'),
    'GUEST_CHECKOUT',
    'booking',
    v_updated.booking_id,
    jsonb_build_object(
      'checked_out_now', p_checkout_count,
      'total_checked_out', v_updated.checked_out_tickets,
      'admitted_tickets', v_updated.admitted_tickets
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'booking', to_jsonb(v_updated),
    'checkout', to_jsonb(v_checkout)
  );
END;
$$;

-- 13. Updated Verify & Redeem RPCs returning financial settlement + reversal + checkout state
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
  v_txs JSONB;
  v_reversals JSONB;
  v_checkouts JSONB;
  v_final_payable NUMERIC;
  v_remaining_balance NUMERIC;
BEGIN
  v_trimmed := trim(COALESCE(p_lookup, ''));
  IF length(v_trimmed) = 0 THEN
    RETURN jsonb_build_object('found', false, 'code', 'INVALID_INPUT', 'message', 'Booking ID or QR token is required.');
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE qr_token::TEXT = v_trimmed
     OR upper(booking_id) = upper(v_trimmed)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'code', 'TICKET_NOT_FOUND', 'message', 'Invalid or unknown ticket. No matching booking found.');
  END IF;

  IF v_booking.event_id IS NOT NULL THEN
    SELECT * INTO v_event FROM public.events WHERE id = v_booking.event_id LIMIT 1;
  END IF;

  IF v_booking.booking_status = 'Cancelled' THEN
    RETURN jsonb_build_object(
      'found', true, 'code', 'BOOKING_CANCELLED',
      'message', 'This booking has been cancelled and cannot be used for entry.',
      'booking', to_jsonb(v_booking),
      'event', CASE WHEN v_event.id IS NOT NULL THEN to_jsonb(v_event) ELSE NULL END,
      'remaining_tickets', 0, 'entry_logs', '[]'::JSONB
    );
  END IF;

  IF p_expected_event_id IS NOT NULL AND v_booking.event_id IS DISTINCT FROM p_expected_event_id THEN
    RETURN jsonb_build_object(
      'found', true, 'code', 'WRONG_EVENT',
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

  v_final_payable := CASE WHEN v_booking.total_amount IS NOT NULL THEN GREATEST(v_booking.total_amount - v_booking.discount_amount, 0) ELSE NULL END;
  v_remaining_balance := CASE WHEN v_final_payable IS NOT NULL THEN GREATEST(v_final_payable - v_booking.amount_received, 0) ELSE NULL END;

  RETURN jsonb_build_object(
    'found', true,
    'code', 'FOUND',
    'booking', to_jsonb(v_booking),
    'event', CASE WHEN v_event.id IS NOT NULL THEN to_jsonb(v_event) ELSE NULL END,
    'remaining_tickets', GREATEST(v_booking.total_tickets - v_booking.admitted_tickets, 0),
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

DROP FUNCTION IF EXISTS public.redeem_cmp_ticket(TEXT, INTEGER, UUID, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.redeem_cmp_ticket(TEXT, INTEGER, UUID, BOOLEAN, UUID, TEXT, TEXT);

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
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_INPUT', 'message', 'Booking ID or QR token is required.');
  END IF;

  IF p_admit_count IS NULL OR p_admit_count < 1 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_QUANTITY', 'message', 'Admission quantity must be at least 1.');
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE qr_token::TEXT = v_trimmed
     OR upper(booking_id) = upper(v_trimmed)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'TICKET_NOT_FOUND', 'message', 'Invalid or unknown QR ticket.');
  END IF;

  IF v_booking.event_id IS NOT NULL THEN
    SELECT * INTO v_event FROM public.events WHERE id = v_booking.event_id LIMIT 1;
  END IF;

  IF v_booking.booking_status = 'Cancelled' THEN
    RETURN jsonb_build_object(
      'success', false, 'code', 'BOOKING_CANCELLED',
      'message', 'This booking has been cancelled and cannot be admitted.',
      'booking', to_jsonb(v_booking), 'remaining_tickets', 0
    );
  END IF;

  IF p_expected_event_id IS NOT NULL AND v_booking.event_id IS DISTINCT FROM p_expected_event_id THEN
    RETURN jsonb_build_object(
      'success', false, 'code', 'WRONG_EVENT',
      'message', 'Ticket does not belong to the currently selected event.',
      'booking', to_jsonb(v_booking),
      'remaining_tickets', GREATEST(v_booking.total_tickets - v_booking.admitted_tickets, 0)
    );
  END IF;

  v_remaining := v_booking.total_tickets - v_booking.admitted_tickets;
  SELECT MAX(entry_time) INTO v_last_entry FROM public.entry_logs WHERE booking_id = v_booking.booking_id;

  IF v_remaining <= 0 THEN
    RETURN jsonb_build_object(
      'success', false, 'code', 'ALREADY_REDEEMED',
      'message', 'ALL TICKETS ALREADY REDEEMED',
      'booking', to_jsonb(v_booking), 'remaining_tickets', 0, 'last_entry_time', v_last_entry
    );
  END IF;

  IF p_admit_count > v_remaining THEN
    RETURN jsonb_build_object(
      'success', false, 'code', 'EXCEEDS_REMAINING',
      'message', format('Cannot admit %s guests. Only %s ticket(s) remaining.', p_admit_count, v_remaining),
      'booking', to_jsonb(v_booking), 'remaining_tickets', v_remaining, 'last_entry_time', v_last_entry
    );
  END IF;

  -- Configurable Admission Policy for Outstanding Balances
  v_final_payable := CASE WHEN v_booking.total_amount IS NOT NULL THEN GREATEST(v_booking.total_amount - v_booking.discount_amount, 0) ELSE NULL END;
  v_balance_due := CASE WHEN v_final_payable IS NOT NULL THEN GREATEST(v_final_payable - v_booking.amount_received, 0) ELSE 0 END;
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

  -- Never automatically mark an unpaid booking as paid upon scan!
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
      p_staff_user_id, p_staff_name, COALESCE(p_staff_role, 'gate_staff'),
      CASE WHEN v_updated.admitted_tickets >= v_updated.total_tickets THEN 'FULL_CHECK_IN' ELSE 'PARTIAL_CHECK_IN' END,
      'booking', v_updated.booking_id,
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

-- 14. Updated Dashboard Overview RPC with full financial, payment status, discount, and checkout totals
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
    'amount_received', COALESCE(SUM(amount_received), 0),
    'discount_amount', COALESCE(SUM(discount_amount) FILTER (WHERE booking_status <> 'Cancelled'), 0),
    'refunded_amount', COALESCE(SUM(refunded_amount), 0),
    'total_booking_value', COALESCE(SUM(total_amount) FILTER (WHERE total_amount IS NOT NULL AND booking_status <> 'Cancelled'), 0),
    'outstanding_balance', COALESCE(SUM(GREATEST(total_amount - discount_amount - amount_received, 0)) FILTER (WHERE total_amount IS NOT NULL AND booking_status <> 'Cancelled'), 0),
    'bookings_with_total_value', COUNT(*) FILTER (WHERE total_amount IS NOT NULL AND booking_status <> 'Cancelled')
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
    LIMIT 100
  ) t;

  SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.created_at ASC), '[]'::JSONB)
  INTO v_events FROM public.events e;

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

-- 15. Lock down RPC execution strictly to service_role
REVOKE ALL ON FUNCTION public.generate_random_cmp_booking_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_random_cmp_booking_id() TO service_role;

REVOKE ALL ON FUNCTION public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_cmp_booking(TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.update_cmp_booking(TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_cmp_booking(TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.settle_cmp_payment(TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_cmp_payment(TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.reverse_cmp_checkin(TEXT, INTEGER, TEXT, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_cmp_checkin(TEXT, INTEGER, TEXT, UUID, UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.checkout_cmp_guests(TEXT, INTEGER, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_cmp_guests(TEXT, INTEGER, TEXT, UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.verify_cmp_ticket(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_cmp_ticket(TEXT, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.redeem_cmp_ticket(TEXT, INTEGER, UUID, BOOLEAN, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_cmp_ticket(TEXT, INTEGER, UUID, BOOLEAN, UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.get_cmp_dashboard_overview(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_cmp_dashboard_overview(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
