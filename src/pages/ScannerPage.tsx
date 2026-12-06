import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Ban,
  CalendarDays,
  FlaskConical,
  RefreshCw,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { BookingDetails } from '../components/BookingDetails';
import { EntryConfirmation } from '../components/EntryConfirmation';
import { QRScanner } from '../components/QRScanner';
import { StaffAccessGate } from '../components/StaffAccessGate';
import { APP_CONFIG, EVENT_CONFIG } from '../lib/config';
import { AccessUnauthorizedError, authService, ROLE_PERMISSIONS } from '../services/authService';
import { bookingService } from '../services/bookingService';
import { dashboardService } from '../services/dashboardService';
import { entryService } from '../services/entryService';
import type { HotelEvent, SettlePaymentInput } from '../types/booking';
import type { RedeemTicketResult, VerifyTicketResult } from '../types/entry';

type ScannerViewState =
  | { kind: 'ready' }
  | { kind: 'invalid'; title: string; message: string; isCancelled?: boolean }
  | { kind: 'verified'; verification: VerifyTicketResult; lookup: string }
  | { kind: 'confirmed'; redemption: RedeemTicketResult };

export function ScannerPage() {
  const [isUnlocked, setIsUnlocked] = useState(() => authService.isRoleUnlocked('gate_scanner'));
  const [events, setEvents] = useState<HotelEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [viewState, setViewState] = useState<ScannerViewState>({ kind: 'ready' });
  const [isVerifying, setIsVerifying] = useState(false);
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [systemError, setSystemError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const actor = authService.getCurrentActor();
  const canViewDashboard = !actor || ROLE_PERMISSIONS.canViewDashboardAndReports(actor.role);

  useEffect(() => {
    if (APP_CONFIG.isSupabaseConfigured && !isUnlocked) return;
    dashboardService
      .listEvents()
      .then((list) => setEvents(list))
      .catch(() => {});
  }, [isUnlocked]);

  const handleTokenCaptured = useCallback(
    async (rawValue: string) => {
      setIsVerifying(true);
      setSystemError(null);
      setActionError(null);

      try {
        const result = await entryService.verifyTicket(rawValue, selectedEventId || null);
        if (!result.found || !result.booking) {
          setViewState({
            kind: 'invalid',
            title: 'INVALID TICKET',
            message: result.message || 'No matching booking found for this QR code.',
          });
          return;
        }

        if (result.code === 'BOOKING_CANCELLED') {
          setViewState({
            kind: 'invalid',
            isCancelled: true,
            title: 'TICKET CANCELLED — ENTRY DENIED',
            message:
              result.message ||
              `Booking ${result.booking.booking_id} (${result.booking.customer_name}) has been cancelled.`,
          });
          return;
        }

        if (result.code === 'WRONG_EVENT') {
          setViewState({
            kind: 'invalid',
            title: 'INCORRECT EVENT PASS',
            message:
              result.message ||
              `Booking ${result.booking.booking_id} belongs to a different event.`,
          });
          return;
        }

        setViewState({
          kind: 'verified',
          verification: result,
          lookup: result.booking.qr_token,
        });
      } catch (err) {
        if (err instanceof AccessUnauthorizedError) {
          setIsUnlocked(false);
          return;
        }
        setSystemError(
          err instanceof Error
            ? err.message
            : 'Network error while verifying ticket. Please check connection and retry.'
        );
      } finally {
        setIsVerifying(false);
      }
    },
    [selectedEventId]
  );

  const refreshVerifiedBooking = useCallback(
    async (lookup: string) => {
      const updated = await entryService.verifyTicket(lookup, selectedEventId || null);
      if (updated.found && updated.booking) {
        setViewState({
          kind: 'verified',
          verification: updated,
          lookup: updated.booking.qr_token,
        });
      }
    },
    [selectedEventId]
  );

  const handleConfirmEntry = useCallback(
    async (admitCount: number, allowBalanceOverride = false) => {
      if (viewState.kind !== 'verified' || !viewState.verification.booking) return;

      setIsRedeeming(true);
      setActionError(null);
      setSystemError(null);

      try {
        const result = await entryService.redeemTicket(
          viewState.lookup,
          admitCount,
          selectedEventId || null,
          allowBalanceOverride
        );
        if (result.success) {
          setViewState({
            kind: 'confirmed',
            redemption: result,
          });
          return;
        }

        if (result.code === 'BOOKING_CANCELLED') {
          setViewState({
            kind: 'invalid',
            isCancelled: true,
            title: 'TICKET CANCELLED — ENTRY DENIED',
            message: result.message,
          });
          return;
        }

        await refreshVerifiedBooking(viewState.lookup);
        setActionError(result.message || 'Unable to admit guests.');
      } catch (err) {
        if (err instanceof AccessUnauthorizedError) {
          setIsUnlocked(false);
          return;
        }
        setActionError(
          err instanceof Error
            ? err.message
            : 'Entry recording failed due to a network or server error. Entry was NOT recorded.'
        );
      } finally {
        setIsRedeeming(false);
      }
    },
    [refreshVerifiedBooking, selectedEventId, viewState]
  );

  const handleSettlePayment = useCallback(
    async (input: SettlePaymentInput) => {
      if (viewState.kind !== 'verified') return;
      await bookingService.settlePayment(input);
      setActionError(null);
      await refreshVerifiedBooking(viewState.lookup);
    },
    [refreshVerifiedBooking, viewState]
  );

  const handleReverseCheckin = useCallback(
    async (reverseCount: number, reason: string) => {
      if (viewState.kind !== 'verified' || !viewState.verification.booking) return;
      await entryService.reverseCheckin({
        booking_id: viewState.verification.booking.booking_id,
        reverse_count: reverseCount,
        reason,
      });
      await refreshVerifiedBooking(viewState.lookup);
    },
    [refreshVerifiedBooking, viewState]
  );

  const handleCheckoutGuests = useCallback(
    async (checkoutCount: number, notes?: string) => {
      if (viewState.kind !== 'verified' || !viewState.verification.booking) return;
      await entryService.checkoutGuests({
        booking_id: viewState.verification.booking.booking_id,
        checkout_count: checkoutCount,
        notes,
      });
      await refreshVerifiedBooking(viewState.lookup);
    },
    [refreshVerifiedBooking, viewState]
  );

  const handleResetToScanner = useCallback(() => {
    setViewState({ kind: 'ready' });
    setActionError(null);
    setSystemError(null);
  }, []);

  if (APP_CONFIG.isSupabaseConfigured && !isUnlocked) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <StaffAccessGate
          role="gate_scanner"
          title="Gate Scanner Sign In"
          description="Sign in with a Gate Staff, Manager, or Admin account to verify passes, settle balances, and record entries."
          onUnlocked={() => setIsUnlocked(true)}
        />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-charcoal sm:text-3xl">
            Gate Entry Scanner
          </h2>
          <p className="text-sm text-charcoal-muted">{EVENT_CONFIG.gateInstruction}</p>
        </div>

        {canViewDashboard && (
          <Link
            to="/check-in"
            className="inline-flex items-center gap-1.5 rounded-xl border border-champagne bg-champagne-muted px-3.5 py-2 text-xs font-bold text-burgundy-dark hover:bg-champagne-light"
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Live Overview</span>
          </Link>
        )}
      </div>

      {events.length > 0 && (
        <div className="cmp-card flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
          <label
            htmlFor="scanner-event-select"
            className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-charcoal-muted"
          >
            <CalendarDays className="h-4 w-4 text-burgundy" />
            <span>Scanning Gate Event:</span>
          </label>
          <select
            id="scanner-event-select"
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="cmp-input py-2 text-sm sm:w-72"
          >
            <option value="">All Active Events</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name} ({ev.event_date})
              </option>
            ))}
          </select>
        </div>
      )}

      {!APP_CONFIG.isSupabaseConfigured && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-2xl border border-champagne bg-champagne-muted px-4 py-3 text-sm text-charcoal"
        >
          <FlaskConical className="h-5 w-5 shrink-0 text-burgundy" />
          <span>
            <strong>Demo Mode Active:</strong> Verifying against local browser bookings.
          </span>
        </div>
      )}

      {systemError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-4 text-sm font-medium text-rose-900"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div>
            <p className="font-bold">Network / Verification Error</p>
            <p className="mt-0.5">{systemError}</p>
          </div>
        </div>
      )}

      {viewState.kind === 'confirmed' ? (
        <EntryConfirmation result={viewState.redemption} onScanNext={handleResetToScanner} />
      ) : viewState.kind === 'verified' && viewState.verification.booking ? (
        <BookingDetails
          booking={viewState.verification.booking}
          eventInfo={viewState.verification.event}
          remainingTickets={
            viewState.verification.remaining_tickets ??
            Math.max(
              0,
              viewState.verification.booking.total_tickets -
                viewState.verification.booking.admitted_tickets
            )
          }
          lastEntryTime={viewState.verification.last_entry_time ?? null}
          entryLogs={viewState.verification.entry_logs ?? []}
          paymentTransactions={viewState.verification.payment_transactions ?? []}
          entryReversals={viewState.verification.entry_reversals ?? []}
          guestCheckouts={viewState.verification.guest_checkouts ?? []}
          isRedeeming={isRedeeming}
          actionError={actionError}
          onConfirmEntry={handleConfirmEntry}
          onSettlePayment={handleSettlePayment}
          onReverseCheckin={handleReverseCheckin}
          onCheckoutGuests={handleCheckoutGuests}
          onScanNext={handleResetToScanner}
        />
      ) : (
        <div className="space-y-5">
          {viewState.kind === 'invalid' && (
            <div
              role="alert"
              data-testid="invalid-ticket-alert"
              className="cmp-card border-2 border-rose-300 bg-rose-50 p-5 text-center"
            >
              {viewState.isCancelled ? (
                <Ban className="mx-auto h-9 w-9 text-rose-600" />
              ) : (
                <AlertCircle className="mx-auto h-9 w-9 text-rose-600" />
              )}
              <h3 className="mt-2 text-lg font-extrabold text-rose-900">{viewState.title}</h3>
              <p className="mt-1 text-sm text-rose-800">{viewState.message}</p>
              <button
                type="button"
                onClick={handleResetToScanner}
                className="cmp-btn-secondary mt-4 w-full sm:w-auto"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Dismiss &amp; Scan Again</span>
              </button>
            </div>
          )}

          <QRScanner isBusy={isVerifying} onTokenCaptured={handleTokenCaptured} />
        </div>
      )}
    </main>
  );
}
