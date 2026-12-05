import type { PaymentStatus } from '../types/booking';

interface PaymentStatusBadgeProps {
  status: PaymentStatus;
  size?: 'sm' | 'md';
}

const STATUS_STYLES: Record<PaymentStatus, string> = {
  Paid: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  Partial: 'border-amber-200 bg-amber-50 text-amber-800',
  Pending: 'border-rose-200 bg-rose-50 text-rose-800',
};

export function PaymentStatusBadge({ status, size = 'md' }: PaymentStatusBadgeProps) {
  const padding = size === 'sm' ? 'px-2.5 py-0.5 text-xs' : 'px-3 py-1 text-xs sm:text-sm';
  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold uppercase tracking-wide ${padding} ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}
