export type LeadSource =
  | 'Walk-in'
  | 'Phone Call'
  | 'WhatsApp'
  | 'Instagram'
  | 'Referral'
  | 'Previous Guest'
  | 'Other';

export type LeadStatus =
  | 'New Lead'
  | 'Contacted'
  | 'Interested'
  | 'Follow-up Required'
  | 'Hot Lead'
  | 'Confirmed'
  | 'Not Interested'
  | 'Lost';

export type LeadCallType =
  | 'Outbound Call'
  | 'Inbound Call'
  | 'WhatsApp Message'
  | 'Follow-up Note';

export type LeadCallOutcome =
  | 'Answered - Interested'
  | 'Answered - Call Back Later'
  | 'No Answer / Ringing'
  | 'Busy / Unavailable'
  | 'Wrong / Invalid Number'
  | 'Confirmed Booking'
  | 'Not Interested';

export interface PotentialCustomer {
  id: string;
  customer_name: string;
  mobile_number: string;
  normalized_mobile: string;
  alternate_mobile?: string | null;
  email?: string | null;
  source: LeadSource;
  event_id?: string | null;
  interested_guests: number;
  budget_quoted?: number | null;
  lead_status: LeadStatus;
  assigned_staff_id?: string | null;
  assigned_staff_name?: string | null;
  next_follow_up_at?: string | null;
  last_contacted_at?: string | null;
  notes?: string | null;
  converted_booking_id?: string | null;
  converted_at?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface LeadCallHistory {
  id: string;
  lead_id: string;
  call_type: LeadCallType;
  call_outcome: LeadCallOutcome;
  discussion_notes?: string | null;
  next_follow_up_at?: string | null;
  staff_user_id?: string | null;
  staff_name: string;
  created_at: string;
}

export interface AssignableLeadStaff {
  user_id: string;
  full_name: string;
  role: string;
  is_active: boolean;
}

export interface LeadDuplicateMatches {
  other_leads: Array<
    Pick<
      PotentialCustomer,
      'id' | 'customer_name' | 'mobile_number' | 'lead_status' | 'converted_booking_id' | 'event_id' | 'created_at'
    >
  >;
  existing_bookings: Array<{
    booking_id: string;
    customer_name: string;
    mobile: string;
    booking_status?: string;
    payment_status?: string;
    event_id?: string | null;
    total_tickets: number;
    created_at: string;
  }>;
}

export interface LeadStaffConversionStat {
  staff_name: string;
  total: number;
  confirmed: number;
}

export interface LeadMetricsSummary {
  total_leads: number;
  hot_leads: number;
  confirmed_leads: number;
  due_today: number;
  overdue: number;
  conversion_rate: number;
  staff_stats: LeadStaffConversionStat[];
}

export interface LeadListResponse {
  leads: PotentialCustomer[];
  assignable_staff: AssignableLeadStaff[];
  call_counts: Record<string, number>;
  bookings_by_mobile: Record<
    string,
    Array<{ booking_id: string; booking_status: string; customer_name: string }>
  >;
  booking_status_by_id: Record<string, { booking_id: string; booking_status: string }>;
  summary: LeadMetricsSummary;
}

export interface CreateOrUpdateLeadInput {
  id?: string;
  customer_name: string;
  mobile_number: string;
  alternate_mobile?: string;
  email?: string;
  source: LeadSource;
  event_id?: string | null;
  interested_guests: number;
  budget_quoted?: number | null;
  lead_status: LeadStatus;
  assigned_staff_id?: string | null;
  next_follow_up_at?: string | null;
  notes?: string;
}

export interface LogLeadCallInput {
  lead_id: string;
  call_type: LeadCallType;
  call_outcome: LeadCallOutcome;
  discussion_notes?: string;
  next_follow_up_at?: string | null;
  clear_follow_up?: boolean;
  next_lead_status?: LeadStatus;
}
