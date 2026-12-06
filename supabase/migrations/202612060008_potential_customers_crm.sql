-- Migration 0008: Potential Customers / Lead Management (Additive V2.3)
-- Creates potential_customers & lead_call_history tables with strict RLS and service_role-only grants.

CREATE TABLE IF NOT EXISTS public.potential_customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name TEXT NOT NULL CHECK (char_length(trim(customer_name)) >= 2),
  mobile_number TEXT NOT NULL CHECK (char_length(trim(mobile_number)) >= 8),
  normalized_mobile TEXT NOT NULL CHECK (char_length(trim(normalized_mobile)) >= 8),
  alternate_mobile TEXT,
  email TEXT,
  source TEXT NOT NULL DEFAULT 'Walk-in' CHECK (
    source IN ('Walk-in', 'Phone Call', 'WhatsApp', 'Instagram', 'Referral', 'Previous Guest', 'Other')
  ),
  event_id UUID REFERENCES public.events(id) ON DELETE SET NULL,
  interested_guests INTEGER NOT NULL DEFAULT 1 CHECK (interested_guests >= 1 AND interested_guests <= 100),
  budget_quoted NUMERIC CHECK (budget_quoted IS NULL OR budget_quoted >= 0),
  lead_status TEXT NOT NULL DEFAULT 'New Lead' CHECK (
    lead_status IN (
      'New Lead',
      'Contacted',
      'Interested',
      'Follow-up Required',
      'Hot Lead',
      'Confirmed',
      'Not Interested',
      'Lost'
    )
  ),
  assigned_staff_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_staff_name TEXT,
  next_follow_up_at TIMESTAMPTZ,
  last_contacted_at TIMESTAMPTZ,
  notes TEXT,
  converted_booking_id TEXT REFERENCES public.bookings(booking_id) ON DELETE SET NULL,
  converted_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.lead_call_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.potential_customers(id) ON DELETE CASCADE,
  call_type TEXT NOT NULL DEFAULT 'Outbound Call' CHECK (
    call_type IN ('Outbound Call', 'Inbound Call', 'WhatsApp Message', 'Follow-up Note')
  ),
  call_outcome TEXT NOT NULL CHECK (
    call_outcome IN (
      'Answered - Interested',
      'Answered - Call Back Later',
      'No Answer / Ringing',
      'Busy / Unavailable',
      'Wrong / Invalid Number',
      'Confirmed Booking',
      'Not Interested'
    )
  ),
  discussion_notes TEXT,
  next_follow_up_at TIMESTAMPTZ,
  staff_user_id UUID,
  staff_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_leads_normalized_mobile
  ON public.potential_customers (normalized_mobile);

CREATE INDEX IF NOT EXISTS idx_leads_status_followup
  ON public.potential_customers (lead_status, next_follow_up_at);

CREATE INDEX IF NOT EXISTS idx_leads_event_id
  ON public.potential_customers (event_id);

CREATE INDEX IF NOT EXISTS idx_leads_assigned_staff
  ON public.potential_customers (assigned_staff_id);

CREATE INDEX IF NOT EXISTS idx_leads_converted_booking_id
  ON public.potential_customers (converted_booking_id);

CREATE INDEX IF NOT EXISTS idx_lead_calls_lead_id_created
  ON public.lead_call_history (lead_id, created_at DESC);

ALTER TABLE public.potential_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_call_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.potential_customers FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.lead_call_history FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.potential_customers,
  public.lead_call_history
TO service_role;
