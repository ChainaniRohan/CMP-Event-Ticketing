import type { Booking, HotelEvent, PaymentTransaction } from './booking';
import type { LeadMetricsSummary } from './leads';

export interface EntryLog {
  id: string;
  booking_id: string;
  admitted_now: number;
  entry_time: string;
  staff_user_id?: string | null;
  staff_name?: string | null;
  staff_role?: string | null;
}

export interface EntryReversal {
  id: string;
  booking_id: string;
  entry_log_id?: string | null;
  reversed_count: number;
  reason: string;
  staff_user_id?: string | null;
  staff_name: string;
  staff_role: string;
  created_at: string;
}

export interface GuestCheckout {
  id: string;
  booking_id: string;
  checked_out_now: number;
  notes?: string | null;
  staff_user_id?: string | null;
  staff_name: string;
  staff_role: string;
  checkout_time: string;
}

export interface DashboardEntryLog extends EntryLog {
  customer_name?: string;
}

export interface DashboardStats {
  total_events: number;
  upcoming_events: number;
  ongoing_events: number;
  completed_events: number;
  total_bookings: number;
  confirmed_bookings: number;
  pending_bookings: number;
  cancelled_bookings: number;
  total_guests: number;
  checked_in_guests: number;
  checked_out_guests: number;
  pending_guests: number;
  not_checked_in_bookings: number;
  in_process_bookings: number;
  fully_checked_in_bookings: number;
  fully_paid_bookings: number;
  partially_paid_bookings: number;
  pending_payment_bookings: number;
  amount_received: number;
  discount_amount: number;
  refunded_amount: number;
  total_booking_value: number;
  outstanding_balance: number;
  bookings_with_total_value: number;
  cancelled_booking_value?: number;
  cancelled_collected?: number;
  refund_due?: number;
}

export interface DashboardOverview {
  stats: DashboardStats;
  bookings: Booking[];
  recent_logs: DashboardEntryLog[];
  payment_transactions?: PaymentTransaction[];
  events: HotelEvent[];
  lead_metrics?: LeadMetricsSummary | null;
  fetched_at: string;
}

export type VerifyTicketCode =
  | 'FOUND'
  | 'INVALID_INPUT'
  | 'TICKET_NOT_FOUND'
  | 'BOOKING_CANCELLED'
  | 'WRONG_EVENT';

export interface VerifyTicketResult {
  found: boolean;
  code?: string;
  message?: string;
  booking?: Booking;
  event?: HotelEvent | null;
  remaining_tickets?: number;
  final_payable?: number | null;
  remaining_balance?: number | null;
  last_entry_time?: string | null;
  entry_logs?: EntryLog[];
  payment_transactions?: PaymentTransaction[];
  entry_reversals?: EntryReversal[];
  guest_checkouts?: GuestCheckout[];
}

export type RedeemTicketCode =
  | 'ENTRY_SUCCESSFUL'
  | 'INVALID_INPUT'
  | 'INVALID_QUANTITY'
  | 'TICKET_NOT_FOUND'
  | 'BOOKING_CANCELLED'
  | 'WRONG_EVENT'
  | 'PAYMENT_REQUIRED'
  | 'ALREADY_REDEEMED'
  | 'EXCEEDS_REMAINING';

export interface RedeemTicketResult {
  success: boolean;
  code: RedeemTicketCode | string;
  message: string;
  admitted_now?: number;
  remaining_tickets?: number;
  remaining_balance?: number | null;
  booking?: Booking;
  entry_log?: EntryLog;
  last_entry_time?: string | null;
  entry_logs?: EntryLog[];
}
