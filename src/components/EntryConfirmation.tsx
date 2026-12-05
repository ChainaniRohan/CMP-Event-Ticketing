import { CheckCircle2, QrCode } from 'lucide-react';
import type { RedeemTicketResult } from '../types/entry';
import { formatDateTime } from '../utils/formatters';

interface EntryConfirmationProps {
  result: RedeemTicketResult;
  onScanNext: () => void;
}

export function EntryConfirmation({ result, onScanNext }: EntryConfirmationProps) {
  const admittedNow = result.admitted_now ?? 0;
  const remaining = result.remaining_tickets ?? 0;
  const booking = result.booking;

  return (
    <div
      data-testid="entry-confirmation-card"
      className="cmp-card overflow-hidden border-2 border-emerald-400 bg-white"
    >
      <div className="bg-emerald-600 px-6 py-7 text-center text-white">
        <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-white/20">
          <CheckCircle2 className="h-10 w-10 text-white" />
        </div>
        <h3 className="font-display text-2xl font-bold tracking-wide sm:text-3xl">
          ENTRY SUCCESSFUL
        </h3>
        <p className="mt-2 text-lg font-extrabold tracking-wide text-emerald-50">
          {admittedNow} {admittedNow === 1 ? 'GUEST' : 'GUESTS'} ADMITTED
        </p>
        <p className="mt-1 inline-block rounded-full bg-emerald-800/70 px-4 py-1 text-sm font-bold text-emerald-100">
          {remaining} {remaining === 1 ? 'TICKET' : 'TICKETS'} REMAINING
        </p>
      </div>

      {booking && (
        <div className="space-y-4 p-5 sm:p-6">
          <div className="grid grid-cols-2 gap-4 rounded-2xl bg-warmwhite p-4 text-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Guest Name
              </p>
              <p className="mt-0.5 font-bold text-charcoal">{booking.customer_name}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Booking ID
              </p>
              <p className="mt-0.5 font-mono font-bold text-burgundy">{booking.booking_id}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Total / Admitted
              </p>
              <p className="mt-0.5 font-bold text-charcoal">
                {booking.admitted_tickets} / {booking.total_tickets} Admitted
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Entry Recorded
              </p>
              <p className="mt-0.5 font-medium text-charcoal">
                {formatDateTime(result.last_entry_time)}
              </p>
            </div>
          </div>

          <button type="button" onClick={onScanNext} className="cmp-btn-primary w-full">
            <QrCode className="h-5 w-5" />
            <span>Scan Next Ticket</span>
          </button>
        </div>
      )}
    </div>
  );
}
