export type PaymentStatus =
  | 'Paid'
  | 'Partial'
  | 'Pending'
  | 'Unpaid'
  | 'Partially Paid'
  | 'Fully Paid'
  | 'Discounted'
  | 'Refunded';

export type PaymentMethod =
  | 'Cash'
  | 'UPI'
  | 'Card'
  | 'Bank Transfer'
  | 'Other'
  | 'Adjustment';

export type PaymentTransactionType = 'payment' | 'discount' | 'waiver' | 'refund';

export type BookingStatus = 'Confirmed' | 'Pending' | 'Cancelled';

export type MealPreference = 'Veg' | 'Non-Veg' | 'Veg & Non-Veg';

export type CheckInStatus = 'Not Checked In' | 'Partially Checked In' | 'Fully Checked In';

export type EventStatus = 'Upcoming' | 'Ongoing' | 'Completed' | 'Cancelled';

export type AppUserRole = 'admin' | 'manager' | 'gate_staff';

export interface HotelEvent {
  id: string;
  slug: string;
  name: string;
  event_date: string;
  event_timing: string;
  start_time?: string;
  end_time?: string;
  venue: string;
  description: string | null;
  capacity?: number;
  ticket_price?: number;
  veg_nonveg_enabled?: boolean;
  allow_unpaid_entry?: boolean;
  status?: EventStatus;
  is_active: boolean;
  created_at: string;
}

export interface CreateEventInput {
  name: string;
  event_date: string;
  start_time: string;
  end_time: string;
  event_timing?: string;
  venue: string;
  description?: string;
  capacity: number;
  ticket_price: number;
  veg_nonveg_enabled: boolean;
  allow_unpaid_entry?: boolean;
  status: EventStatus;
}

export interface UpdateEventInput extends Partial<CreateEventInput> {
  id: string;
}

export interface Booking {
  id: string;
  booking_id: string;
  customer_name: string;
  mobile: string;
  total_tickets: number;
  admitted_tickets: number;
  checked_out_tickets?: number;
  amount_received: number;
  total_amount?: number | null;
  discount_amount?: number;
  discount_reason?: string | null;
  refunded_amount?: number;
  payment_status: PaymentStatus;
  booking_status?: BookingStatus;
  qr_token: string;
  comments: string | null;
  meal_preference?: MealPreference | null;
  event_id?: string | null;
  cancelled_at?: string | null;
  cancelled_by_user_id?: string | null;
  cancelled_by_name?: string | null;
  cancellation_reason?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface CreateBookingInput {
  customer_name: string;
  mobile: string;
  total_tickets: number;
  amount_received: number;
  total_amount?: number | null;
  discount_amount?: number;
  discount_reason?: string;
  payment_method?: PaymentMethod;
  transaction_ref?: string;
  payment_status: PaymentStatus;
  booking_status?: BookingStatus;
  comments?: string;
  meal_preference?: MealPreference | null;
  event_id?: string | null;
  source_lead_id?: string | null;
}

export interface UpdateBookingInput {
  booking_id: string;
  customer_name?: string;
  mobile?: string;
  total_tickets?: number;
  total_amount?: number | null;
  booking_status?: BookingStatus;
  meal_preference?: MealPreference | null;
  comments?: string;
  cancellation_reason?: string;
}

export interface PaymentTransaction {
  id: string;
  booking_id: string;
  transaction_type: PaymentTransactionType;
  amount: number;
  payment_method: PaymentMethod;
  transaction_ref: string | null;
  reason: string | null;
  idempotency_key?: string | null;
  staff_user_id: string | null;
  staff_name: string;
  staff_role: string;
  created_at: string;
}

export interface SettlePaymentInput {
  booking_id: string;
  transaction_type: PaymentTransactionType;
  amount: number;
  payment_method: PaymentMethod;
  transaction_ref?: string;
  reason?: string;
  idempotency_key?: string;
}

export interface BookingValidationErrors {
  customer_name?: string;
  mobile?: string;
  total_tickets?: string;
  amount_received?: string;
  payment_status?: string;
}

export interface StaffProfile {
  user_id: string;
  email: string;
  full_name: string;
  role: AppUserRole;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

export interface StaffActivityLog {
  id: string;
  staff_user_id: string | null;
  staff_name: string;
  staff_role: string;
  action: string;
  target_type: string;
  target_id: string | null;
  details?: Record<string, unknown>;
  created_at: string;
}
