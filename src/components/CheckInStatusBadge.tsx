import type { CheckInStatus } from '../types/booking';

interface CheckInStatusBadgeProps {
  status: CheckInStatus;
  size?: 'sm' | 'md';
}

const CHECKIN_STYLES: Record<CheckInStatus, string> = {
  'Not Checked In': 'border-stone-300 bg-stone-100 text-charcoal-soft',
  'Partially Checked In': 'border-amber-300 bg-amber-50 text-amber-900',
  'Fully Checked In': 'border-emerald-300 bg-emerald-50 text-emerald-800',
};

export function CheckInStatusBadge({ status, size = 'md' }: CheckInStatusBadgeProps) {
  const padding = size === 'sm' ? 'px-2.5 py-0.5 text-[11px]' : 'px-3 py-1 text-xs';
  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold tracking-wide ${padding} ${CHECKIN_STYLES[status]}`}
    >
      {status}
    </span>
  );
}
