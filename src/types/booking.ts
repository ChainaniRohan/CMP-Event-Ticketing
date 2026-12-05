export type PaymentStatus = 'Paid' | 'Partial' | 'Pending';

export interface Booking {
  id: string;
  booking_id: string;
  customer_name: string;
  mobile: string;
  total_tickets: number;
  admitted_tickets: number;
  amount_received: number;
  payment_status: PaymentStatus;
  qr_token: string;
  comments: string | null;
  created_at: string;
}

export interface CreateBookingInput {
  customer_name: string;
  mobile: string;
  total_tickets: number;
  amount_received: number;
  payment_status: PaymentStatus;
  comments?: string;
}

export interface BookingValidationErrors {
  customer_name?: string;
  mobile?: string;
  total_tickets?: string;
  amount_received?: string;
  payment_status?: string;
}
