import { useCallback, useState } from 'react';
import { AlertCircle, FlaskConical, Lock, RefreshCw } from 'lucide-react';
import { BookingDetails } from '../components/BookingDetails';
import { EntryConfirmation } from '../components/EntryConfirmation';
import { QRScanner } from '../components/QRScanner';
import { StaffAccessGate } from '../components/StaffAccessGate';
import { APP_CONFIG } from '../lib/config';
import { AccessUnauthorizedError, authService } from '../services/authService';
import { entryService } from '../services/entryService';
import type { RedeemTicketResult, VerifyTicketResult } from '../types/entry';

type ScannerViewState =
  | { kind: 'ready' }
  | { kind: 'invalid'; message: string }
  | { kind: 'verified'; verification: VerifyTicketResult; lookup: string }
  | { kind: 'confirmed'; redemption: RedeemTicketResult };

export function ScannerPage() {
  const [isUnlocked, setIsUnlocked] = useState(() => authService.isRoleUnlocked('gate_scanner'));
  const [viewState, setViewState] = useState<ScannerViewState>({ kind: 'ready' });
  const [isVerifying, setIsVerifying] = useState(false);
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [systemError, setSystemError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleTokenCaptured = useCallback(async (rawValue: string) => {
    setIsVerifying(true);
    setSystemError(null);
    setActionError(null);

    try {
      const result = await entryService.verifyTicket(rawValue);
      if (!result.found || !result.booking) {
        setViewState({
          kind: 'invalid',
          message: result.message || 'Invalid or unknown QR ticket.',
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
          : 'Unable to verify ticket with server. Please check connection and retry.'
      );
    } finally {
      setIsVerifying(false);
    }
  }, []);

  const handleConfirmEntry = useCallback(
    async (admitCount: number) => {
      if (viewState.kind !== 'verified' || !viewState.verification.booking) return;

      setIsRedeeming(true);
      setActionError(null);
      setSystemError(null);

      try {
        const result = await entryService.redeemTicket(viewState.lookup, admitCount);
        if (result.success) {
          setViewState({
            kind: 'confirmed',
            redemption: result,
          });
          return;
        }

        // Update view with latest authoritative counts on conflict (e.g. concurrent scan)
        if (result.booking) {
          setViewState({
            kind: 'verified',
            lookup: result.booking.qr_token,
            verification: {
              found: true,
              booking: result.booking,
              remaining_tickets: result.remaining_tickets ?? 0,
              last_entry_time: result.last_entry_time ?? null,
              entry_logs: result.entry_logs ?? [],
            },
          });
        }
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
    [viewState]
  );

  const handleResetToScanner = useCallback(() => {
    setViewState({ kind: 'ready' });
    setActionError(null);
    setSystemError(null);
  }, []);

  const handleLock = () => {
    authService.clearAccessCode('gate_scanner');
    setIsUnlocked(false);
    handleResetToScanner();
  };

  if (APP_CONFIG.isSupabaseConfigured && !isUnlocked) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <StaffAccessGate
          role="gate_scanner"
          title="Gate Scanner Access"
          description="Enter the Gate Scanner access code to verify guest QR passes and record Terrace Cafe admissions."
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
          <p className="text-sm text-charcoal-muted">
            Scan guest QR tickets to verify booking balance and admit arriving guests.
          </p>
        </div>

        {APP_CONFIG.isSupabaseConfigured && (
          <button
            type="button"
            onClick={handleLock}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-charcoal-soft hover:bg-lightgrey"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Lock Session</span>
          </button>
        )}
      </div>

      {!APP_CONFIG.isSupabaseConfigured && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-2xl border border-champagne bg-champagne-muted px-4 py-3 text-sm text-charcoal"
        >
          <FlaskConical className="h-5 w-5 shrink-0 text-burgundy" />
          <span>
            <strong>Demo Mode Active:</strong> Verifying against local browser bookings. Create a booking in Front Office first or paste its Booking ID / QR token below.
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
            <p className="font-bold">Verification Error</p>
            <p className="mt-0.5">{systemError}</p>
          </div>
        </div>
      )}

      {/* Scanner / Result Views */}
      {viewState.kind === 'confirmed' ? (
        <EntryConfirmation result={viewState.redemption} onScanNext={handleResetToScanner} />
      ) : viewState.kind === 'verified' && viewState.verification.booking ? (
        <BookingDetails
          booking={viewState.verification.booking}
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
          isRedeeming={isRedeeming}
          actionError={actionError}
          onConfirmEntry={handleConfirmEntry}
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
              <AlertCircle className="mx-auto h-9 w-9 text-rose-600" />
              <h3 className="mt-2 text-lg font-extrabold text-rose-900">
                INVALID OR UNKNOWN TICKET
              </h3>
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
