import type { LeadStatus } from '../types/leads';

const LEAD_STATUS_STYLES: Record<LeadStatus, string> = {
  'New Lead': 'border-sky-200 bg-sky-50 text-sky-800',
  Contacted: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  Interested: 'border-teal-200 bg-teal-50 text-teal-800',
  'Follow-up Required': 'border-amber-300 bg-amber-50 text-amber-900',
  'Hot Lead': 'border-rose-300 bg-rose-50 text-rose-800',
  Confirmed: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  'Not Interested': 'border-stone-300 bg-stone-100 text-stone-700',
  Lost: 'border-stone-300 bg-stone-200 text-stone-700',
};

interface LeadStatusBadgeProps {
  status: LeadStatus;
  size?: 'sm' | 'md';
}

export function LeadStatusBadge({ status, size = 'sm' }: LeadStatusBadgeProps) {
  const pad = size === 'sm' ? 'px-2.5 py-0.5 text-[11px]' : 'px-3 py-1 text-xs';
  const style = LEAD_STATUS_STYLES[status] ?? 'border-stone-200 bg-stone-50 text-stone-700';
  return (
    <span className={`inline-flex items-center rounded-full border font-bold ${pad} ${style}`}>
      {status}
    </span>
  );
}
