import type { BookingValidationErrors, CreateBookingInput, PaymentStatus } from '../types/booking';

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
const VALID_PAYMENT_STATUSES: PaymentStatus[] = [
  'Paid',
  'Partial',
  'Pending',
  'Unpaid',
  'Partially Paid',
  'Fully Paid',
  'Discounted',
  'Refunded',
];

/**
 * Normalizes an Indian mobile number by stripping spaces, dashes, and optional +91/0 prefix.
 */
export function normalizeIndianMobile(raw: string): string {
  const digitsOnly = raw.replace(/[\s\-()]/g, '');
  if (digitsOnly.startsWith('+91') && digitsOnly.length === 13) {
    return digitsOnly.slice(3);
  }
  if (digitsOnly.startsWith('91') && digitsOnly.length === 12) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.startsWith('0') && digitsOnly.length === 11) {
    return digitsOnly.slice(1);
  }
  return digitsOnly;
}

export function isValidIndianMobile(mobile: string): boolean {
  return INDIAN_MOBILE_REGEX.test(normalizeIndianMobile(mobile));
}

export function validateBookingInput(input: CreateBookingInput): BookingValidationErrors {
  const errors: BookingValidationErrors = {};

  const trimmedName = input.customer_name.trim();
  if (!trimmedName) {
    errors.customer_name = 'Customer name is required.';
  } else if (trimmedName.length < 2) {
    errors.customer_name = 'Customer name must be at least 2 characters.';
  }

  const normalizedMobile = normalizeIndianMobile(input.mobile);
  if (!normalizedMobile) {
    errors.mobile = 'Mobile number is required.';
  } else if (!INDIAN_MOBILE_REGEX.test(normalizedMobile)) {
    errors.mobile = 'Enter a valid 10-digit Indian mobile number (starting with 6–9).';
  }

  if (!Number.isInteger(input.total_tickets) || input.total_tickets < 1) {
    errors.total_tickets = 'Number of tickets must be a whole number of at least 1.';
  } else if (input.total_tickets > 100) {
    errors.total_tickets = 'For more than 100 tickets, please split into separate bookings.';
  }

  if (!Number.isFinite(input.amount_received) || input.amount_received < 0) {
    errors.amount_received = 'Amount received cannot be negative.';
  }

  if (!VALID_PAYMENT_STATUSES.includes(input.payment_status)) {
    errors.payment_status = 'Select a valid payment status.';
  }

  return errors;
}

export function validateAdmissionQuantity(
  quantity: number,
  remainingTickets: number
): string | null {
  if (!Number.isInteger(quantity) || quantity < 1) {
    return 'Admission quantity must be at least 1 guest.';
  }
  if (remainingTickets <= 0) {
    return 'All tickets for this booking have already been redeemed.';
  }
  if (quantity > remainingTickets) {
    return `Cannot admit ${quantity} guests. Only ${remainingTickets} ticket(s) remaining.`;
  }
  return null;
}
