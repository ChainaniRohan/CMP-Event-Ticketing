import type { Booking, CheckInStatus, MealPreference, PaymentStatus } from '../types/booking';

/**
 * Masks an Indian 10-digit mobile number for display on tickets and scanner cards.
 */
export function maskMobileNumber(mobile: string): string {
  const trimmed = mobile.trim();
  const hasPlus = trimmed.startsWith('+');
  const cleaned = trimmed.replace(/\D/g, '');
  if (cleaned.length < 6) {
    return mobile;
  }
  const firstTwo = cleaned.slice(0, 2);
  const lastFour = cleaned.slice(-4);
  const maskedMiddle = '*'.repeat(Math.max(4, cleaned.length - 6));
  return `${hasPlus ? '+' : ''}${firstTwo}${maskedMiddle}${lastFour}`;
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatDateTime(isoString: string | null | undefined): string {
  if (!isoString) {
    return '—';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function getBookingCheckInStatus(
  booking: Pick<Booking, 'admitted_tickets' | 'total_tickets'>
): CheckInStatus {
  if (booking.admitted_tickets <= 0) {
    return 'Not Checked In';
  }
  if (booking.admitted_tickets < booking.total_tickets) {
    return 'Partially Checked In';
  }
  return 'Fully Checked In';
}

export function calculateEntryProgress(checkedInGuests: number, totalBookedGuests: number): number {
  if (totalBookedGuests <= 0) {
    return 0;
  }
  const pct = (checkedInGuests / totalBookedGuests) * 100;
  return Math.min(100, Math.max(0, Math.round(pct * 10) / 10));
}

export function resolveMealPreference(
  booking: Pick<Booking, 'meal_preference' | 'comments'>
): MealPreference | null {
  if (booking.meal_preference) {
    return booking.meal_preference;
  }
  if (booking.comments) {
    const match = /Meal Preference:\s*(Veg & Non-Veg|Non-Veg|Veg)/i.exec(booking.comments);
    if (match) {
      const val = match[1].toLowerCase();
      if (val === 'veg & non-veg') return 'Veg & Non-Veg';
      if (val === 'non-veg') return 'Non-Veg';
      if (val === 'veg') return 'Veg';
    }
  }
  return null;
}

export function getPaymentFinancials(
  booking: Pick<
    Booking,
    | 'total_amount'
    | 'discount_amount'
    | 'amount_received'
    | 'refunded_amount'
    | 'payment_status'
    | 'booking_status'
  >
): {
  totalValue: number | null;
  discount: number;
  finalPayable: number | null;
  received: number;
  remainingBalance: number | null;
  refunded: number;
  refundDue: number;
  hasOutstandingBalance: boolean;
} {
  const discount = Number(booking.discount_amount) || 0;
  const received = Number(booking.amount_received) || 0;
  const refunded = Number(booking.refunded_amount) || 0;
  const totalValue =
    booking.total_amount !== null && booking.total_amount !== undefined
      ? Number(booking.total_amount)
      : null;
  const isCancelled = (booking.booking_status ?? 'Confirmed') === 'Cancelled';
  const finalPayable = totalValue !== null ? Math.max(0, totalValue - discount) : null;
  const remainingBalance = isCancelled
    ? 0
    : finalPayable !== null
    ? Math.max(0, finalPayable - received)
    : null;
  const refundDue = isCancelled ? Math.max(0, received - refunded) : 0;

  const unpaidStatus =
    booking.payment_status === 'Unpaid' ||
    booking.payment_status === 'Pending' ||
    booking.payment_status === 'Partial' ||
    booking.payment_status === 'Partially Paid';

  const hasOutstandingBalance = isCancelled
    ? false
    : remainingBalance !== null
    ? remainingBalance > 0
    : unpaidStatus;

  return {
    totalValue,
    discount,
    finalPayable,
    received,
    remainingBalance,
    refunded,
    refundDue,
    hasOutstandingBalance,
  };
}

export function normalizePaymentStatusLabel(status: PaymentStatus): string {
  switch (status) {
    case 'Paid':
      return 'Fully Paid';
    case 'Partial':
      return 'Partially Paid';
    case 'Pending':
      return 'Unpaid';
    default:
      return status;
  }
}
