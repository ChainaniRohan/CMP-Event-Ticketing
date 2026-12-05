import { useState } from 'react';
import { Copy, Check, FlaskConical, Lock, Trash2, Ticket } from 'lucide-react';
import { BookingForm } from '../components/BookingForm';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { StaffAccessGate } from '../components/StaffAccessGate';
import { TicketCard } from '../components/TicketCard';
import { useBooking } from '../hooks/useBooking';
import { APP_CONFIG } from '../lib/config';
import { AccessUnauthorizedError, authService } from '../services/authService';
import type { CreateBookingInput } from '../types/booking';
import { maskMobileNumber } from '../utils/formatters';

export function BookingPage() {
  const [isUnlocked, setIsUnlocked] = useState(() => authService.isRoleUnlocked('front_office'));
  const [copiedTokenId, setCopiedTokenId] = useState<string | null>(null);

  const {
    createdBooking,
    recentDemoBookings,
    isSubmitting,
    error,
    setError,
    submitBooking,
    clearCreatedBooking,
    selectExistingDemoBooking,
    clearAllDemoBookings,
  } = useBooking();

  const handleSubmit = async (input: CreateBookingInput) => {
    try {
      await submitBooking(input);
    } catch (err) {
      if (err instanceof AccessUnauthorizedError) {
        setIsUnlocked(false);
      }
    }
  };

  const handleCopyToken = async (bookingId: string, token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      setCopiedTokenId(bookingId);
      setTimeout(() => setCopiedTokenId(null), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleLock = () => {
    authService.clearAccessCode('front_office');
    setIsUnlocked(false);
  };

  if (APP_CONFIG.isSupabaseConfigured && !isUnlocked) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <StaffAccessGate
          role="front_office"
          title="Front Office Access"
          description="Enter the Front Office access code to register New Year Bash 2027 bookings and issue QR tickets."
          onUnlocked={() => setIsUnlocked(true)}
        />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Mode / Session Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-charcoal sm:text-3xl">
            Front Office Ticketing
          </h2>
          <p className="text-sm text-charcoal-muted">
            Create guest bookings and generate shareable QR passes for Terrace Cafe entry.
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
          className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-champagne bg-champagne-muted px-4 py-3 text-sm text-charcoal"
        >
          <div className="flex items-center gap-2.5">
            <FlaskConical className="h-5 w-5 shrink-0 text-burgundy" />
            <span>
              <strong>Demo Mode Active:</strong> Bookings and QR passes are stored locally in this browser for testing. Connect Supabase credentials to enable live production persistence.
            </span>
          </div>
        </div>
      )}

      {/* Main Content: Either Ticket Card or Booking Form */}
      {createdBooking ? (
        <TicketCard booking={createdBooking} onCreateAnother={clearCreatedBooking} />
      ) : (
        <div className="mx-auto max-w-2xl">
          <BookingForm
            isSubmitting={isSubmitting}
            serverError={error}
            onSubmit={handleSubmit}
            onClearServerError={() => setError(null)}
          />
        </div>
      )}

      {/* Demo Mode Recent Bookings Quick Access */}
      {!APP_CONFIG.isSupabaseConfigured && recentDemoBookings.length > 0 && (
        <section className="no-print cmp-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-warmwhite px-5 py-3.5 sm:px-6">
            <div className="flex items-center gap-2">
              <Ticket className="h-4 w-4 text-burgundy" />
              <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal">
                Demo Bookings ({recentDemoBookings.length})
              </h3>
            </div>

            <button
              type="button"
              onClick={clearAllDemoBookings}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Demo Data</span>
            </button>
          </div>

          <div className="divide-y divide-stone-200">
            {recentDemoBookings.map((b) => (
              <div
                key={b.id}
                className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:px-6"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-burgundy">
                      {b.booking_id}
                    </span>
                    <PaymentStatusBadge status={b.payment_status} size="sm" />
                    <span className="text-xs font-semibold text-charcoal-muted">
                      {b.admitted_tickets}/{b.total_tickets} admitted
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-sm font-semibold text-charcoal">
                    {b.customer_name} •{' '}
                    <span className="font-mono font-normal text-charcoal-muted">
                      {maskMobileNumber(b.mobile)}
                    </span>
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyToken(b.booking_id, b.qr_token)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-charcoal hover:bg-lightgrey"
                    title="Copy QR token to test in Gate Scanner"
                  >
                    {copiedTokenId === b.booking_id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Copied Token</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy Token</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => selectExistingDemoBooking(b)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-burgundy px-3 py-2 text-xs font-semibold text-warmwhite hover:bg-burgundy-dark"
                  >
                    <span>View Pass</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
