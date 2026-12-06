-- Migration 0010: Add explicit WHERE id IS NOT NULL clauses inside reset_cmp_event_data
-- Satisfies PostgreSQL pg_safeupdate ("DELETE requires a WHERE clause") in hosted Supabase.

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

  -- Execute deletes strictly in foreign-key leaf-to-parent order with explicit WHERE id IS NOT NULL
  DELETE FROM public.lead_call_history WHERE id IS NOT NULL;
  GET DIAGNOSTICS v_del_lead_calls = ROW_COUNT;

  DELETE FROM public.potential_customers WHERE id IS NOT NULL;
  GET DIAGNOSTICS v_del_leads = ROW_COUNT;

  DELETE FROM public.entry_reversals WHERE id IS NOT NULL;
  GET DIAGNOSTICS v_del_reversals = ROW_COUNT;

  DELETE FROM public.guest_checkouts WHERE id IS NOT NULL;
  GET DIAGNOSTICS v_del_checkouts = ROW_COUNT;

  DELETE FROM public.payment_transactions WHERE id IS NOT NULL;
  GET DIAGNOSTICS v_del_payments = ROW_COUNT;

  DELETE FROM public.entry_logs WHERE id IS NOT NULL;
  GET DIAGNOSTICS v_del_entry_logs = ROW_COUNT;

  DELETE FROM public.bookings WHERE id IS NOT NULL;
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

REVOKE ALL ON FUNCTION public.reset_cmp_event_data(UUID[], UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_cmp_event_data(UUID[], UUID, TEXT, TEXT) TO service_role;
