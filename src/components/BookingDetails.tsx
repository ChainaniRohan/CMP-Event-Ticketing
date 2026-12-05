import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  UserCheck,
  Users,
} from 'lucide-react';
import type { Booking } from '../types/booking';
import type { EntryLog } from '../types/entry';
import { formatDateTime, maskMobileNumber } from '../utils/formatters';
import { validateAdmissionQuantity } from '../utils/validation';
import { PaymentStatusBadge } from './PaymentStatusBadge';

interface BookingDetailsProps {
  booking: Booking;
  remainingTickets: number;
  lastEntryTime: string | null;
  entryLogs: EntryLog[];
  isRedeeming: boolean;
  actionError: string | null;
  onConfirmEntry: (admitCount: number) => Promise<void>;
  onScanNext: () => void;
}

export function BookingDetails({
  booking,
  remainingTickets,
  lastEntryTime,
  entryLogs,
  isRedeeming,
  actionError,
  onConfirmEntry,
  onScanNext,
}: BookingDetailsProps) {
  const [admitCount, setAdmitCount] = useState<number>(remainingTickets > 0 ? 1 : 0);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setAdmitCount(remainingTickets > 0 ? Math.min(1, remainingTickets) : 0);
    setLocalError(null);
  }, [booking.booking_id, remainingTickets]);

  const isFullyRedeemed = remainingTickets <= 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const validationError = validateAdmissionQuantity(admitCount, remainingTickets);
    if (validationError) {
      setLocalError(validationError);
      return;
    }

    await onConfirmEntry(admitCount);
  };

  const adjustQuantity = (delta: number) => {
    setLocalError(null);
    setAdmitCount((prev) => Math.max(1, Math.min(remainingTickets, prev + delta)));
  };

  return (
    <div className="cmp-card overflow-hidden" data-testid="verified-booking-card">
      {/* Header Banner */}
      <div
        className={`border-b px-5 py-4 sm:px-6 ${
          isFullyRedeemed
            ? 'border-rose-200 bg-rose-50'
            : 'border-champagne/40 bg-champagne-muted'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-charcoal-muted">
              Verified Booking
            </p>
            <h3 className="font-mono text-2xl font-bold text-burgundy">
              {booking.booking_id}
            </h3>
          </div>
          <PaymentStatusBadge status={booking.payment_status} />
        </div>
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        {/* Guest Identity */}
        <div className="grid grid-cols-1 gap-4 rounded-2xl bg-warmwhite p-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
              Customer Name
            </p>
            <p className="mt-0.5 text-lg font-bold text-charcoal">{booking.customer_name}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
              Mobile Number
            </p>
            <p className="mt-0.5 font-mono text-base font-semibold text-charcoal">
              {maskMobileNumber(booking.mobile)}
            </p>
          </div>
        </div>

        {/* Ticket Counters */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
          <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
              Total Tickets
            </p>
            <p
              data-testid="total-tickets-count"
              className="mt-1 text-2xl font-extrabold text-charcoal sm:text-3xl"
            >
              {booking.total_tickets}
            </p>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
              Already Admitted
            </p>
            <p
              data-testid="admitted-tickets-count"
              className="mt-1 text-2xl font-extrabold text-burgundy sm:text-3xl"
            >
              {booking.admitted_tickets}
            </p>
          </div>

          <div
            className={`rounded-2xl border p-3.5 text-center ${
              isFullyRedeemed
                ? 'border-rose-200 bg-rose-50'
                : 'border-emerald-200 bg-emerald-50'
            }`}
          >
            <p className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
              Remaining
            </p>
            <p
              data-testid="remaining-tickets-count"
              className={`mt-1 text-2xl font-extrabold sm:text-3xl ${
                isFullyRedeemed ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {remainingTickets}
            </p>
          </div>
        </div>

        {booking.comments && (
          <div className="rounded-xl border border-champagne/40 bg-champagne-muted/40 px-4 py-3 text-sm text-charcoal-soft">
            <span className="font-semibold text-charcoal">Front Office Note: </span>
            {booking.comments}
          </div>
        )}

        {/* Duplicate / Fully Redeemed Handling */}
        {isFullyRedeemed ? (
          <div
            role="alert"
            data-testid="already-redeemed-alert"
            className="space-y-3 rounded-2xl border-2 border-rose-300 bg-rose-50 p-5 text-center"
          >
            <AlertTriangle className="mx-auto h-9 w-9 text-rose-600" />
            <p className="text-lg font-extrabold tracking-wide text-rose-900">
              ALL TICKETS ALREADY REDEEMED
            </p>
            <p className="text-sm text-rose-800">
              All {booking.total_tickets} ticket(s) for this booking have already been admitted. No further entry is permitted on this QR pass.
            </p>
            {lastEntryTime && (
              <p className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/80 px-3 py-1.5 text-xs font-semibold text-rose-900">
                <Clock className="h-3.5 w-3.5" />
                <span>Previous admission: {formatDateTime(lastEntryTime)}</span>
              </p>
            )}

            <div className="pt-2">
              <button type="button" onClick={onScanNext} className="cmp-btn-primary w-full">
                <RefreshCw className="h-4 w-4" />
                <span>Scan Next Ticket</span>
              </button>
            </div>
          </div>
        ) : (
          /* Partial or Full Entry Admission Form */
          <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-stone-200 bg-warmwhite/60 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="admit-quantity"
                className="flex items-center gap-2 text-sm font-bold text-charcoal"
              >
                <Users className="h-4 w-4 text-burgundy" />
                <span>Guests Arriving Now</span>
              </label>

              {remainingTickets > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setLocalError(null);
                    setAdmitCount(remainingTickets);
                  }}
                  className="rounded-lg border border-champagne bg-champagne-muted px-3 py-1 text-xs font-bold text-burgundy-dark transition-colors hover:bg-champagne-light"
                >
                  Admit All ({remainingTickets})
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Decrease admission count"
                onClick={() => adjustQuantity(-1)}
                disabled={admitCount <= 1 || isRedeeming}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-stone-300 bg-white text-charcoal transition-colors hover:bg-lightgrey disabled:opacity-40"
              >
                <Minus className="h-5 w-5" />
              </button>

              <input
                id="admit-quantity"
                type="number"
                min={1}
                step={1}
                value={Number.isNaN(admitCount) ? '' : admitCount}
                onChange={(e) => {
                  setLocalError(null);
                  const val = parseInt(e.target.value, 10);
                  setAdmitCount(Number.isNaN(val) ? 0 : val);
                }}
                className="cmp-input h-14 text-center text-2xl font-extrabold text-burgundy"
              />

              <button
                type="button"
                aria-label="Increase admission count"
                onClick={() => adjustQuantity(1)}
                disabled={admitCount >= remainingTickets || isRedeeming}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-stone-300 bg-white text-charcoal transition-colors hover:bg-lightgrey disabled:opacity-40"
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>

            {(localError || actionError) && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
              >
                {localError || actionError}
              </div>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="submit"
                disabled={isRedeeming}
                className="cmp-btn-primary flex-1 text-base tracking-wide"
              >
                {isRedeeming ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>Recording Entry...</span>
                  </>
                ) : (
                  <>
                    <UserCheck className="h-5 w-5" />
                    <span>CONFIRM ENTRY</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onScanNext}
                disabled={isRedeeming}
                className="cmp-btn-secondary sm:w-40"
              >
                <span>Cancel</span>
              </button>
            </div>
          </form>
        )}

        {/* Previous Entry Logs */}
        {entryLogs.length > 0 && (
          <div className="border-t border-stone-200 pt-4">
            <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-charcoal-muted">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              <span>Admission History ({entryLogs.length})</span>
            </h4>
            <ul className="space-y-2">
              {entryLogs.map((log) => (
                <li
                  key={log.id}
                  className="flex items-center justify-between rounded-xl bg-warmwhite px-3.5 py-2 text-xs text-charcoal-soft"
                >
                  <span className="font-semibold text-charcoal">
                    +{log.admitted_now} {log.admitted_now === 1 ? 'Guest' : 'Guests'} admitted
                  </span>
                  <span className="text-charcoal-muted">{formatDateTime(log.entry_time)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
