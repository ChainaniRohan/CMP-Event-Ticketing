/**
 * Masks an Indian 10-digit mobile number for display on tickets and scanner cards.
 * Example: "9876543210" -> "98****3210"
 */
export function maskMobileNumber(mobile: string): string {
  const cleaned = mobile.replace(/\D/g, '');
  if (cleaned.length < 6) {
    return mobile;
  }
  const firstTwo = cleaned.slice(0, 2);
  const lastFour = cleaned.slice(-4);
  const maskedMiddle = '*'.repeat(Math.max(4, cleaned.length - 6));
  return `${firstTwo}${maskedMiddle}${lastFour}`;
}

/**
 * Formats an amount in INR using Indian numbering conventions.
 */
export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

/**
 * Formats an ISO timestamp into a concise, readable local date-time string.
 */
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
