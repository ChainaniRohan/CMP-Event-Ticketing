import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  UserCheck,
  Users,
  Utensils,
} from 'lucide-react';
import { authService, ROLE_PERMISSIONS } from '../services/authService';
import type {
  Booking,
  HotelEvent,
  PaymentMethod,
  PaymentTransaction,
  SettlePaymentInput,
} from '../types/booking';
import type { EntryLog, EntryReversal, GuestCheckout } from '../types/entry';
import {
  formatDateTime,
  formatINR,
  getBookingCheckInStatus,
  getPaymentFinancials,
  maskMobileNumber,
  resolveMealPreference,
} from '../utils/formatters';
import { validateAdmissionQuantity } from '../utils/validation';
import { CheckInStatusBadge } from './CheckInStatusBadge';
import { PaymentStatusBadge } from './PaymentStatusBadge';

interface BookingDetailsProps {
  booking: Booking;
  eventInfo?: HotelEvent | null;
  remainingTickets: number;
  lastEntryTime: string | null;
  entryLogs: EntryLog[];
  paymentTransactions?: PaymentTransaction[];
  entryReversals?: EntryReversal[];
  guestCheckouts?: GuestCheckout[];
  isRedeeming: boolean;
  actionError: string | null;
  onConfirmEntry: (admitCount: number, allowBalanceOverride?: boolean) => Promise<void>;
  onSettlePayment: (input: SettlePaymentInput) => Promise<void>;
  onReverseCheckin: (reverseCount: number, reason: string) => Promise<void>;
  onCheckoutGuests: (checkoutCount: number, notes?: string) => Promise<void>;
  onScanNext: () => void;
}

export function BookingDetails({
  booking,
  eventInfo,
  remainingTickets,
  lastEntryTime,
  entryLogs,
  paymentTransactions = [],
  entryReversals = [],
  guestCheckouts = [],
  isRedeeming,
  actionError,
  onConfirmEntry,
  onSettlePayment,
  onReverseCheckin,
  onCheckoutGuests,
  onScanNext,
}: BookingDetailsProps) {
  const actor = authService.getCurrentActor();
  const isSupervisor = !actor || ROLE_PERMISSIONS.canManageBookings(actor.role);

  const financials = getPaymentFinancials(booking);
  const allowUnpaidPolicy = Boolean(eventInfo?.allow_unpaid_entry);
  const entryBlockedByBalance = financials.hasOutstandingBalance && !allowUnpaidPolicy;

  const [admitCount, setAdmitCount] = useState<number>(remainingTickets > 0 ? 1 : 0);
  const [localError, setLocalError] = useState<string | null>(null);
  const [allowOverride, setAllowOverride] = useState(false);

  // Payment settlement panel state
  const [settleType, setSettleType] = useState<'payment' | 'discount' | 'waiver'>('payment');
  const [settleAmount, setSettleAmount] = useState<string>(
    financials.remainingBalance ? String(financials.remainingBalance) : ''
  );
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('Cash');
  const [settleRef, setSettleRef] = useState('');
  const [settleReason, setSettleReason] = useState('');
  const [isSettling, setIsSettling] = useState(false);
  const [settleMsg, setSettleMsg] = useState<string | null>(null);
  const [settleErr, setSettleErr] = useState<string | null>(null);

  // Check-in reversal panel state (Admin/Manager only)
  const [showReversal, setShowReversal] = useState(false);
  const [reverseCount, setReverseCount] = useState(1);
  const [reverseReason, setReverseReason] = useState('');
  const [isReversing, setIsReversing] = useState(false);
  const [reverseErr, setReverseErr] = useState<string | null>(null);

  // Guest checkout panel state (separate optional operation)
  const checkedOutTotal = booking.checked_out_tickets ?? 0;
  const currentlyInside = Math.max(0, booking.admitted_tickets - checkedOutTotal);
  const [showCheckout, setShowCheckout] = useState(false);
  const [checkoutCount, setCheckoutCount] = useState(1);
  const [checkoutNotes, setCheckoutNotes] = useState('');
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [checkoutErr, setCheckoutErr] = useState<string | null>(null);

  useEffect(() => {
    setAdmitCount(remainingTickets > 0 ? Math.min(1, remainingTickets) : 0);
    setLocalError(null);
    setAllowOverride(false);
    setSettleAmount(
      financials.remainingBalance && financials.remainingBalance > 0
        ? String(financials.remainingBalance)
        : ''
    );
    setReverseCount(1);
    setCheckoutCount(1);
  }, [booking.booking_id, remainingTickets, financials.remainingBalance]);

  useEffect(() => {
    setSettleMsg(null);
    setSettleErr(null);
  }, [booking.booking_id]);

  const isFullyRedeemed = remainingTickets <= 0;
  const checkInStatus = getBookingCheckInStatus(booking);
  const mealPreference = resolveMealPreference(booking);
  const isPartialReturn = booking.admitted_tickets > 0 && remainingTickets > 0;

  const handleSubmitEntry = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const validationError = validateAdmissionQuantity(admitCount, remainingTickets);
    if (validationError) {
      setLocalError(validationError);
      return;
    }
    await onConfirmEntry(admitCount, allowOverride);
  };

  const handleSettleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSettleErr(null);
    setSettleMsg(null);
    const amt = Number(settleAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setSettleErr('Enter a valid amount greater than 0.');
      return;
    }
    if ((settleType === 'discount' || settleType === 'waiver') && settleReason.trim().length < 2) {
      setSettleErr('A mandatory reason is required for discounts and waivers.');
      return;
    }

    setIsSettling(true);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${booking.booking_id}-${Date.now()}`;
      await onSettlePayment({
        booking_id: booking.booking_id,
        transaction_type: settleType,
        amount: amt,
        payment_method: settleType === 'payment' ? settleMethod : 'Adjustment',
        transaction_ref: settleRef.trim() || undefined,
        reason: settleReason.trim() || (settleType === 'payment' ? 'Gate settlement' : undefined),
        idempotency_key: idempotencyKey,
      });
      setSettleMsg(
        settleType === 'payment'
          ? `Collected ${formatINR(amt)} via ${settleMethod}.`
          : `Recorded ${settleType} of ${formatINR(amt)}.`
      );
      setSettleRef('');
      setSettleReason('');
    } catch (err) {
      setSettleErr(err instanceof Error ? err.message : 'Unable to record payment adjustment.');
    } finally {
      setIsSettling(false);
    }
  };

  const handleReverseSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setReverseErr(null);
    if (reverseReason.trim().length < 3) {
      setReverseErr('Please provide a reason (at least 3 characters).');
      return;
    }
    setIsReversing(true);
    try {
      await onReverseCheckin(reverseCount, reverseReason.trim());
      setShowReversal(false);
      setReverseReason('');
    } catch (err) {
      setReverseErr(err instanceof Error ? err.message : 'Failed to reverse check-in.');
    } finally {
      setIsReversing(false);
    }
  };

  const handleCheckoutSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCheckoutErr(null);
    setIsCheckingOut(true);
    try {
      await onCheckoutGuests(checkoutCount, checkoutNotes.trim() || undefined);
      setShowCheckout(false);
      setCheckoutNotes('');
    } catch (err) {
      setCheckoutErr(err instanceof Error ? err.message : 'Failed to record guest checkout.');
    } finally {
      setIsCheckingOut(false);
    }
  };

  const adjustQuantity = (delta: number) => {
    setLocalError(null);
    setAdmitCount((prev) => Math.max(1, Math.min(remainingTickets, prev + delta)));
  };

  const quickCounts =
    remainingTickets > 1 && remainingTickets <= 6
      ? Array.from({ length: remainingTickets }, (_, i) => i + 1)
      : [];

  return (
    <div className="cmp-card overflow-hidden" data-testid="verified-booking-card">
      {/* Header Banner */}
      <div
        className={`border-b px-5 py-4 sm:px-6 ${
          isFullyRedeemed
            ? 'border-rose-200 bg-rose-50'
            : isPartialReturn
            ? 'border-amber-200 bg-amber-50/70'
            : 'border-champagne/40 bg-champagne-muted'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-charcoal-muted">
              Verified Guest Pass
            </p>
            <h3 className="font-mono text-2xl font-bold text-burgundy">
              {booking.booking_id}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PaymentStatusBadge status={booking.payment_status} />
            <CheckInStatusBadge status={checkInStatus} />
          </div>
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

        {/* Ticket & Presence Counters */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
          <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
              Total Guests
            </p>
            <p data-testid="total-tickets-count" className="mt-1 text-2xl font-extrabold text-charcoal">
              {booking.total_tickets}
            </p>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
              Checked In
            </p>
            <p data-testid="admitted-tickets-count" className="mt-1 text-2xl font-extrabold text-burgundy">
              {booking.admitted_tickets}
            </p>
          </div>

          <div
            className={`rounded-2xl border p-3.5 text-center ${
              isFullyRedeemed ? 'border-rose-200 bg-rose-50' : 'border-emerald-200 bg-emerald-50'
            }`}
          >
            <p className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
              Remaining
            </p>
            <p
              data-testid="remaining-tickets-count"
              className={`mt-1 text-2xl font-extrabold ${
                isFullyRedeemed ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {remainingTickets}
            </p>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-warmwhite p-3.5 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
              Checked Out
            </p>
            <p data-testid="checked-out-count" className="mt-1 text-2xl font-extrabold text-charcoal-soft">
              {checkedOutTotal}
            </p>
          </div>
        </div>

        {(mealPreference || booking.comments) && (
          <div className="space-y-2">
            {mealPreference && (
              <div className="flex items-center justify-between rounded-xl border border-champagne/40 bg-champagne-muted/40 px-4 py-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-charcoal-soft">
                  <Utensils className="h-3.5 w-3.5 text-burgundy" />
                  Meal Preference
                </span>
                <span className="font-bold text-burgundy">{mealPreference}</span>
              </div>
            )}

            {booking.comments && (
              <div className="rounded-xl border border-champagne/40 bg-champagne-muted/40 px-4 py-3 text-sm text-charcoal-soft">
                <span className="font-semibold text-charcoal">Front Office Note: </span>
                {booking.comments}
              </div>
            )}
          </div>
        )}

        {/* Gate Payment Settlement Panel */}
        {(financials.hasOutstandingBalance || financials.totalValue !== null || paymentTransactions.length > 0) && (
          <section
            data-testid="gate-settlement-panel"
            className="space-y-3 rounded-2xl border border-champagne bg-champagne-muted/40 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-burgundy" />
                <h4 className="text-sm font-bold uppercase tracking-wider text-charcoal">
                  Payment &amp; Gate Settlement
                </h4>
              </div>
              <PaymentStatusBadge status={booking.payment_status} size="sm" />
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-white p-3.5 text-xs sm:grid-cols-4">
              <div>
                <p className="font-semibold uppercase text-charcoal-muted">Booking Value</p>
                <p className="mt-0.5 text-sm font-extrabold text-charcoal">
                  {financials.totalValue !== null ? formatINR(financials.totalValue) : '—'}
                </p>
              </div>
              <div>
                <p className="font-semibold uppercase text-charcoal-muted">Discount</p>
                <p className="mt-0.5 text-sm font-extrabold text-indigo-700">
                  {formatINR(financials.discount)}
                </p>
              </div>
              <div>
                <p className="font-semibold uppercase text-charcoal-muted">Received</p>
                <p className="mt-0.5 text-sm font-extrabold text-emerald-700">
                  {formatINR(financials.received)}
                </p>
              </div>
              <div>
                <p className="font-semibold uppercase text-charcoal-muted">Remaining Bal</p>
                <p
                  data-testid="gate-remaining-balance"
                  className={`mt-0.5 text-sm font-extrabold ${
                    financials.hasOutstandingBalance ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {financials.remainingBalance !== null
                    ? formatINR(financials.remainingBalance)
                    : financials.hasOutstandingBalance
                    ? 'Balance Due'
                    : '₹0'}
                </p>
              </div>
            </div>

            {financials.hasOutstandingBalance &&
              (isSupervisor ? (
              <form onSubmit={handleSettleSubmit} className="space-y-3 rounded-xl border border-stone-200 bg-white p-3.5">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSettleType('payment')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                      settleType === 'payment'
                        ? 'bg-burgundy text-warmwhite'
                        : 'bg-warmwhite text-charcoal'
                    }`}
                  >
                    Collect Payment
                  </button>
                  {isSupervisor && (
                    <>
                      <button
                        type="button"
                        onClick={() => setSettleType('discount')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                          settleType === 'discount'
                            ? 'bg-burgundy text-warmwhite'
                            : 'bg-warmwhite text-charcoal'
                        }`}
                      >
                        Approve Discount
                      </button>
                      <button
                        type="button"
                        onClick={() => setSettleType('waiver')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                          settleType === 'waiver'
                            ? 'bg-burgundy text-warmwhite'
                            : 'bg-warmwhite text-charcoal'
                        }`}
                      >
                        Authorized Waiver
                      </button>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <input
                    type="number"
                    min={1}
                    step="1"
                    required
                    value={settleAmount}
                    onChange={(e) => setSettleAmount(e.target.value)}
                    placeholder="Amount (INR)"
                    aria-label="Settlement amount"
                    className="cmp-input py-2 text-sm"
                  />

                  {settleType === 'payment' ? (
                    <>
                      <select
                        aria-label="Payment method"
                        value={settleMethod}
                        onChange={(e) => setSettleMethod(e.target.value as PaymentMethod)}
                        className="cmp-input py-2 text-sm"
                      >
                        <option value="Cash">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="Card">Card</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                        <option value="Other">Other</option>
                      </select>
                      <input
                        type="text"
                        value={settleRef}
                        onChange={(e) => setSettleRef(e.target.value)}
                        placeholder="UPI / Tx Ref (optional)"
                        className="cmp-input py-2 text-sm"
                      />
                    </>
                  ) : (
                    <input
                      type="text"
                      required
                      value={settleReason}
                      onChange={(e) => setSettleReason(e.target.value)}
                      placeholder="Mandatory reason for discount/waiver"
                      className="cmp-input py-2 text-sm sm:col-span-2"
                    />
                  )}
                </div>

                {settleErr && (
                  <p role="alert" className="text-xs font-semibold text-rose-700">
                    {settleErr}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isSettling}
                  className="cmp-btn-gold min-h-[42px] w-full py-2 text-sm"
                >
                  {isSettling ? 'Recording...' : `Record ${settleType === 'payment' ? 'Payment' : settleType === 'discount' ? 'Discount' : 'Waiver'}`}
                </button>
              </form>
              ) : (
                <p className="rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-xs font-medium text-charcoal-muted">
                  Balance settlement and payment adjustments are restricted to Front Office and Owner Admin.
                </p>
              ))}

            {settleMsg && (
              <p
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"
              >
                {settleMsg}
              </p>
            )}
          </section>
        )}

        {/* Duplicate / Fully Redeemed Handling OR Admission Form */}
        {isFullyRedeemed ? (
          <div
            role="alert"
            data-testid="already-redeemed-alert"
            className="space-y-3 rounded-2xl border-2 border-rose-300 bg-rose-50 p-5 text-center"
          >
            <AlertTriangle className="mx-auto h-9 w-9 text-rose-600" />
            <p className="text-lg font-extrabold tracking-wide text-rose-900">
              ALREADY REDEEMED — ENTRY DENIED (GUEST LIMIT REACHED)
            </p>
            <p className="text-sm text-rose-800">
              All {booking.total_tickets} ticket(s) for this booking have already been admitted.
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
          <form
            onSubmit={handleSubmitEntry}
            className="space-y-4 rounded-2xl border border-stone-200 bg-warmwhite/60 p-4 sm:p-5"
          >
            {entryBlockedByBalance && (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    <strong>Admission Policy:</strong> Balance must be settled or waived above before gate entry.
                  </span>
                </div>
                {isSupervisor && (
                  <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-burgundy">
                    <input
                      type="checkbox"
                      checked={allowOverride}
                      onChange={(e) => setAllowOverride(e.target.checked)}
                      className="h-4 w-4 rounded"
                    />
                    <span>Admin/Manager Override: Allow entry with balance pending</span>
                  </label>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="admit-quantity"
                className="flex items-center gap-2 text-sm font-bold text-charcoal"
              >
                <Users className="h-4 w-4 text-burgundy" />
                <span>
                  {isPartialReturn
                    ? `Complete Partial Check-in (${remainingTickets} left)`
                    : 'Guests Arriving Now'}
                </span>
              </label>

              {remainingTickets > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setLocalError(null);
                    setAdmitCount(remainingTickets);
                  }}
                  className="rounded-lg border border-champagne bg-champagne-muted px-3 py-1.5 text-xs font-bold text-burgundy-dark hover:bg-champagne-light"
                >
                  {isPartialReturn ? `Admit Remaining (${remainingTickets})` : `Admit All (${remainingTickets})`}
                </button>
              )}
            </div>

            {quickCounts.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {quickCounts.map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => {
                      setLocalError(null);
                      setAdmitCount(num);
                    }}
                    className={`min-w-[44px] rounded-xl border px-3 py-2 text-sm font-bold transition-colors ${
                      admitCount === num
                        ? 'border-burgundy bg-burgundy text-warmwhite'
                        : 'border-stone-300 bg-white text-charcoal hover:bg-lightgrey'
                    }`}
                  >
                    {num}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Decrease admission count"
                onClick={() => adjustQuantity(-1)}
                disabled={admitCount <= 1 || isRedeeming}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-stone-300 bg-white text-charcoal hover:bg-lightgrey disabled:opacity-40"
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
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-stone-300 bg-white text-charcoal hover:bg-lightgrey disabled:opacity-40"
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
                disabled={isRedeeming || (entryBlockedByBalance && !allowOverride)}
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

        {/* Operational Controls: Separate Guest Checkout + Admin/Manager Check-in Reversal */}
        {booking.admitted_tickets > 0 && (
          <div className="space-y-3 border-t border-stone-200 pt-4">
            <div className="flex flex-wrap gap-2">
              {currentlyInside > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCheckout((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-charcoal hover:bg-lightgrey"
                >
                  <LogOut className="h-3.5 w-3.5 text-burgundy" />
                  <span>Guest Checkout ({currentlyInside} inside)</span>
                </button>
              )}

              {isSupervisor && (
                <button
                  type="button"
                  onClick={() => setShowReversal((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reverse Check-in</span>
                </button>
              )}
            </div>

            {showCheckout && currentlyInside > 0 && (
              <form
                onSubmit={handleCheckoutSubmit}
                className="space-y-2.5 rounded-xl border border-stone-200 bg-warmwhite p-3.5"
              >
                <p className="text-xs font-bold text-charcoal">
                  Record Separate Guest Checkout (preserves check-in history)
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="number"
                    min={1}
                    max={currentlyInside}
                    value={checkoutCount}
                    onChange={(e) => setCheckoutCount(parseInt(e.target.value, 10) || 1)}
                    aria-label="Checkout guest count"
                    className="cmp-input py-2 text-sm"
                  />
                  <input
                    type="text"
                    value={checkoutNotes}
                    onChange={(e) => setCheckoutNotes(e.target.value)}
                    placeholder="Checkout note (optional)"
                    className="cmp-input py-2 text-sm sm:col-span-2"
                  />
                </div>
                {checkoutErr && <p className="text-xs font-semibold text-rose-700">{checkoutErr}</p>}
                <button type="submit" disabled={isCheckingOut} className="cmp-btn-secondary min-h-[40px] py-1.5 text-xs">
                  {isCheckingOut ? 'Recording...' : 'Confirm Guest Checkout'}
                </button>
              </form>
            )}

            {showReversal && isSupervisor && (
              <form
                onSubmit={handleReverseSubmit}
                className="space-y-2.5 rounded-xl border border-rose-200 bg-rose-50/70 p-3.5"
              >
                <p className="text-xs font-bold text-rose-900">
                  Authorized Check-in Reversal (Restores eligibility; original log is preserved)
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="number"
                    min={1}
                    max={booking.admitted_tickets}
                    value={reverseCount}
                    onChange={(e) => setReverseCount(parseInt(e.target.value, 10) || 1)}
                    aria-label="Reverse check-in count"
                    className="cmp-input py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    value={reverseReason}
                    onChange={(e) => setReverseReason(e.target.value)}
                    placeholder="Mandatory reason (e.g., Wrong scan count)"
                    className="cmp-input py-2 text-sm sm:col-span-2"
                  />
                </div>
                {reverseErr && <p className="text-xs font-semibold text-rose-700">{reverseErr}</p>}
                <button
                  type="submit"
                  disabled={isReversing}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800"
                >
                  {isReversing ? 'Reversing...' : 'Confirm Reversal'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Audit Histories: Check-ins, Reversals, Checkouts, Payments */}
        {(entryLogs.length > 0 ||
          entryReversals.length > 0 ||
          guestCheckouts.length > 0 ||
          paymentTransactions.length > 0) && (
          <div className="space-y-3 border-t border-stone-200 pt-4">
            {entryLogs.length > 0 && (
              <div>
                <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-charcoal-muted">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Admission History ({entryLogs.length})</span>
                </h4>
                <ul className="space-y-1.5">
                  {entryLogs.map((log) => (
                    <li
                      key={log.id}
                      className="flex items-center justify-between rounded-xl bg-warmwhite px-3.5 py-2 text-xs text-charcoal-soft"
                    >
                      <span className="font-semibold text-charcoal">
                        +{log.admitted_now} {log.admitted_now === 1 ? 'Guest' : 'Guests'}
                        {log.staff_name ? ` • ${log.staff_name}` : ''}
                      </span>
                      <span className="text-charcoal-muted">{formatDateTime(log.entry_time)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {entryReversals.length > 0 && (
              <div>
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-rose-800">
                  Reversal History ({entryReversals.length})
                </h4>
                <ul className="space-y-1.5">
                  {entryReversals.map((rev) => (
                    <li
                      key={rev.id}
                      className="flex items-center justify-between rounded-xl bg-rose-50 px-3.5 py-2 text-xs text-rose-900"
                    >
                      <span>
                        <strong>-{rev.reversed_count}</strong> ({rev.reason}) • {rev.staff_name}
                      </span>
                      <span>{formatDateTime(rev.created_at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {guestCheckouts.length > 0 && (
              <div>
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-charcoal-muted">
                  Checkout History ({guestCheckouts.length})
                </h4>
                <ul className="space-y-1.5">
                  {guestCheckouts.map((co) => (
                    <li
                      key={co.id}
                      className="flex items-center justify-between rounded-xl bg-stone-100 px-3.5 py-2 text-xs text-charcoal"
                    >
                      <span>
                        <strong>{co.checked_out_now} out</strong> • {co.staff_name}
                        {co.notes ? ` (${co.notes})` : ''}
                      </span>
                      <span>{formatDateTime(co.checkout_time)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {paymentTransactions.length > 0 && (
              <div>
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-charcoal-muted">
                  Payment Ledger ({paymentTransactions.length})
                </h4>
                <ul className="space-y-1.5">
                  {paymentTransactions.map((tx) => (
                    <li
                      key={tx.id}
                      className="flex items-center justify-between rounded-xl bg-champagne-muted/50 px-3.5 py-2 text-xs text-charcoal"
                    >
                      <span>
                        <strong className="uppercase">{tx.transaction_type}</strong>{' '}
                        {formatINR(tx.amount)} ({tx.payment_method}
                        {tx.transaction_ref ? ` • ${tx.transaction_ref}` : ''}) • {tx.staff_name}
                      </span>
                      <span>{formatDateTime(tx.created_at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
