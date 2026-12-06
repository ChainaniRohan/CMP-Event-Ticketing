import type { BookingValidationErrors, CreateBookingInput, PaymentStatus } from '../types/booking';
import type { CreateOrUpdateLeadInput, LeadStatus } from '../types/leads';

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
const VALID_BOOKING_PAYMENT_STATUSES: PaymentStatus[] = ['Paid', 'Partial', 'Pending'];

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

  if (!VALID_BOOKING_PAYMENT_STATUSES.includes(input.payment_status)) {
    errors.payment_status = 'Payment status must be Paid, Partial, or Pending.';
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

export function normalizeLeadMobileKey(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();
  if (cleaned.startsWith('+91') && cleaned.length === 13 && INDIAN_MOBILE_REGEX.test(cleaned.slice(3))) {
    return cleaned.slice(3);
  }
  if (cleaned.startsWith('91') && cleaned.length === 12 && INDIAN_MOBILE_REGEX.test(cleaned.slice(2))) {
    return cleaned.slice(2);
  }
  if (cleaned.startsWith('0') && cleaned.length === 11 && INDIAN_MOBILE_REGEX.test(cleaned.slice(1))) {
    return cleaned.slice(1);
  }
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10 && INDIAN_MOBILE_REGEX.test(digits)) {
    return digits;
  }
  return cleaned.startsWith('+') ? `+${digits}` : digits;
}

export function isValidLeadPhone(raw: string): boolean {
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();
  if (!cleaned) return false;
  const key = normalizeLeadMobileKey(cleaned);
  if (INDIAN_MOBILE_REGEX.test(key)) return true;
  const digits = key.replace(/\D/g, '');
  return cleaned.startsWith('+')
    ? digits.length >= 8 && digits.length <= 15
    : digits.length >= 10 && digits.length <= 15;
}

export function validateLeadInput(input: CreateOrUpdateLeadInput): Partial<Record<string, string>> {
  const errors: Partial<Record<string, string>> = {};
  if (!input.customer_name || input.customer_name.trim().length < 2) {
    errors.customer_name = 'Customer name must be at least 2 characters.';
  }
  if (!input.mobile_number || !input.mobile_number.trim()) {
    errors.mobile_number = 'Mobile number is required.';
  } else if (!isValidLeadPhone(input.mobile_number)) {
    errors.mobile_number = 'Enter a valid 10-digit Indian mobile number or international phone (+code).';
  }
  if (input.email && input.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  if (!Number.isInteger(input.interested_guests) || input.interested_guests < 1 || input.interested_guests > 100) {
    errors.interested_guests = 'Guest count must be between 1 and 100.';
  }
  if (
    input.budget_quoted !== undefined &&
    input.budget_quoted !== null &&
    (!Number.isFinite(input.budget_quoted) || input.budget_quoted < 0)
  ) {
    errors.budget_quoted = 'Quoted budget cannot be negative.';
  }
  return errors;
}

export function buildTelHref(rawPhone: string): string {
  const key = normalizeLeadMobileKey(rawPhone);
  if (INDIAN_MOBILE_REGEX.test(key)) return `tel:+91${key}`;
  const digits = rawPhone.replace(/[^\d+]/g, '');
  return digits ? `tel:${digits.startsWith('+') ? digits : `+${digits}`}` : 'tel:';
}

export function buildWhatsAppHref(rawPhone: string, prefillText?: string): string {
  const key = normalizeLeadMobileKey(rawPhone);
  const waNumber = INDIAN_MOBILE_REGEX.test(key) ? `91${key}` : key.replace(/\D/g, '');
  const base = `https://wa.me/${waNumber}`;
  if (!prefillText?.trim()) return base;
  return `${base}?text=${encodeURIComponent(prefillText.trim())}`;
}

export function getFollowUpBucket(
  nextFollowUpAt: string | null | undefined,
  leadStatus: LeadStatus,
  nowMs = Date.now()
): 'overdue' | 'today' | 'upcoming' | 'none' {
  if (!nextFollowUpAt) return 'none';
  if (leadStatus === 'Confirmed' || leadStatus === 'Not Interested' || leadStatus === 'Lost') {
    return 'none';
  }
  const ts = new Date(nextFollowUpAt).getTime();
  if (Number.isNaN(ts)) return 'none';
  const now = new Date(nowMs);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endToday = startToday + 86_400_000 - 1;
  if (ts < startToday) return 'overdue';
  if (ts <= endToday) return 'today';
  return 'upcoming';
}
