import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  Edit3,
  Eye,
  FlaskConical,
  Loader2,
  PlusCircle,
  Search,
  ShieldAlert,
  Ticket,
  Trash2,
} from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { BookingForm } from '../components/BookingForm';
import { CheckInStatusBadge } from '../components/CheckInStatusBadge';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { ContactPickerButton } from '../components/ContactPickerButton';
import { StaffAccessGate } from '../components/StaffAccessGate';
import { TicketCard } from '../components/TicketCard';
import { useBooking } from '../hooks/useBooking';
import { useDashboardData } from '../hooks/useDashboardData';
import { APP_CONFIG } from '../lib/config';
import { AccessUnauthorizedError, authService, ROLE_PERMISSIONS } from '../services/authService';
import { bookingService } from '../services/bookingService';
import { leadService } from '../services/leadService';
import type {
  Booking,
  BookingStatus,
  CheckInStatus,
  CreateBookingInput,
  MealPreference,
  PaymentMethod,
  PaymentTransactionType,
} from '../types/booking';
import type { PotentialCustomer } from '../types/leads';
import {
  formatDateTime,
  formatINR,
  getBookingCheckInStatus,
  getPaymentFinancials,
  maskMobileNumber,
  resolveMealPreference,
} from '../utils/formatters';

export function BookingPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [convertingLead, setConvertingLead] = useState<PotentialCustomer | null>(
    () => ((location.state as { convertLead?: PotentialCustomer } | null)?.convertLead ?? null)
  );
  const [isUnlocked, setIsUnlocked] = useState(() => authService.isRoleUnlocked('front_office'));
  const [searchQuery, setSearchQuery] = useState('');
  const [eventFilter, setEventFilter] = useState<string>('');
  const [bookingStatusFilter, setBookingStatusFilter] = useState<'ALL' | BookingStatus>('ALL');
  const [checkInFilter, setCheckInFilter] = useState<'ALL' | CheckInStatus>('ALL');

  // Edit booking modal state (non-financial updates only)
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [editName, setEditName] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editTickets, setEditTickets] = useState(1);
  const [editTotalAmount, setEditTotalAmount] = useState('');
  const [editBookingStatus, setEditBookingStatus] = useState<BookingStatus>('Confirmed');
  const [editMealPref, setEditMealPref] = useState<'' | MealPreference>('');
  const [editComments, setEditComments] = useState('');
  const [editCancelReason, setEditCancelReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Cancel booking modal state
  const [cancellingBooking, setCancellingBooking] = useState<Booking | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelRefundMode, setCancelRefundMode] = useState<'track_due' | 'refund_now'>('track_due');
  const [cancelRefundMethod, setCancelRefundMethod] = useState<PaymentMethod>('Cash');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  // Payment ledger adjustment state inside modal (routes strictly through settle-payment)
  const [ledgerTxType, setLedgerTxType] = useState<PaymentTransactionType>('payment');
  const [ledgerAmount, setLedgerAmount] = useState('');
  const [ledgerMethod, setLedgerMethod] = useState<PaymentMethod>('Cash');
  const [ledgerReason, setLedgerReason] = useState('');
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [ledgerSuccess, setLedgerSuccess] = useState<string | null>(null);
  const [isSettlingLedger, setIsSettlingLedger] = useState(false);

  const actor = authService.getCurrentActor();
  const canManageBookings = !actor || ROLE_PERMISSIONS.canManageBookings(actor.role);

  useEffect(() => {
    const leadId = searchParams.get('leadId');
    if (!leadId || convertingLead?.id === leadId || !canManageBookings || !isUnlocked) return;
    leadService
      .getLeadDetails(leadId)
      .then((res) => {
        if (!res.lead.converted_booking_id) {
          setConvertingLead(res.lead);
        }
      })
      .catch(() => {});
  }, [canManageBookings, convertingLead?.id, isUnlocked, searchParams]);

  const {
    createdBooking,
    recentDemoBookings,
    isSubmitting,
    error,
    setError,
    submitBooking,
    updateExistingBooking,
    clearCreatedBooking,
    selectExistingDemoBooking,
    clearAllDemoBookings,
  } = useBooking();

  const { data: dashboardData, refresh: refreshDashboard } = useDashboardData({
    pollIntervalMs: 8000,
  });

  const events = dashboardData?.events ?? [];

  const allBookings: Booking[] = useMemo(() => {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return recentDemoBookings;
    }
    return dashboardData?.bookings ?? [];
  }, [dashboardData?.bookings, recentDemoBookings]);

  const eventNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of events) {
      map.set(ev.id, ev.name);
    }
    return map;
  }, [events]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allBookings.filter((b) => {
      if (eventFilter && (b.event_id ?? events[0]?.id) !== eventFilter) return false;
      const bStatus = b.booking_status ?? 'Confirmed';
      if (bookingStatusFilter !== 'ALL' && bStatus !== bookingStatusFilter) return false;
      const cStatus = getBookingCheckInStatus(b);
      if (checkInFilter !== 'ALL' && cStatus !== checkInFilter) return false;
      if (!q) return true;
      return (
        b.customer_name.toLowerCase().includes(q) ||
        b.booking_id.toLowerCase().includes(q) ||
        b.mobile.toLowerCase().includes(q)
      );
    });
  }, [allBookings, bookingStatusFilter, checkInFilter, eventFilter, events, searchQuery]);

  const handleSubmit = async (input: CreateBookingInput) => {
    try {
      await submitBooking(input);
      if (convertingLead) {
        setConvertingLead(null);
        if (searchParams.has('leadId')) {
          searchParams.delete('leadId');
          setSearchParams(searchParams, { replace: true });
        }
      }
      void refreshDashboard();
    } catch (err) {
      if (err instanceof AccessUnauthorizedError) {
        setIsUnlocked(false);
      }
    }
  };

  const openEditModal = (b: Booking) => {
    setEditingBooking(b);
    setEditName(b.customer_name);
    setEditMobile(b.mobile);
    setEditTickets(b.total_tickets);
    setEditTotalAmount(
      b.total_amount !== null && b.total_amount !== undefined ? String(b.total_amount) : ''
    );
    setEditBookingStatus(b.booking_status ?? 'Confirmed');
    setEditMealPref(resolveMealPreference(b) ?? '');
    setEditComments(b.comments ?? '');
    setEditCancelReason(b.cancellation_reason ?? '');
    setEditError(null);
    setLedgerTxType((b.booking_status ?? 'Confirmed') === 'Cancelled' ? 'refund' : 'payment');
    setLedgerAmount('');
    setLedgerMethod('Cash');
    setLedgerReason('');
    setLedgerError(null);
    setLedgerSuccess(null);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingBooking) return;
    setEditError(null);
    setIsSavingEdit(true);
    try {
      if (
        editBookingStatus === 'Cancelled' &&
        (editingBooking.booking_status ?? 'Confirmed') !== 'Cancelled' &&
        editCancelReason.trim().length < 3
      ) {
        setEditError('Cancellation reason is required (at least 3 characters).');
        setIsSavingEdit(false);
        return;
      }
      const parsedTotal = editTotalAmount.trim() === '' ? null : Number(editTotalAmount);
      await updateExistingBooking({
        booking_id: editingBooking.booking_id,
        customer_name: editName,
        mobile: editMobile,
        total_tickets: editTickets,
        total_amount: parsedTotal,
        booking_status: editBookingStatus,
        meal_preference: editMealPref || null,
        comments: editComments,
        ...(editBookingStatus === 'Cancelled' &&
        (editingBooking.booking_status ?? 'Confirmed') !== 'Cancelled'
          ? { cancellation_reason: editCancelReason.trim() }
          : {}),
      });
      setEditingBooking(null);
      void refreshDashboard();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update booking.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleLedgerSettlement = async () => {
    if (!editingBooking) return;
    setLedgerError(null);
    setLedgerSuccess(null);
    const amt = Number(ledgerAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setLedgerError('Enter an amount greater than 0.');
      return;
    }
    if (
      (ledgerTxType === 'discount' || ledgerTxType === 'waiver' || ledgerTxType === 'refund') &&
      ledgerReason.trim().length < 2
    ) {
      setLedgerError('A mandatory reason is required for discounts, waivers, and refunds.');
      return;
    }
    setIsSettlingLedger(true);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${editingBooking.booking_id}-edit-${Date.now()}`;
      const settled = await bookingService.settlePayment({
        booking_id: editingBooking.booking_id,
        transaction_type: ledgerTxType,
        amount: amt,
        payment_method:
          ledgerTxType === 'discount' || ledgerTxType === 'waiver' ? 'Adjustment' : ledgerMethod,
        reason: ledgerReason.trim() || undefined,
        idempotency_key: idempotencyKey,
      });
      setEditingBooking(settled.booking);
      setLedgerAmount('');
      setLedgerReason('');
      setLedgerSuccess(`Recorded ${ledgerTxType} of ${formatINR(amt)} in ledger.`);
      void refreshDashboard();
    } catch (err) {
      setLedgerError(err instanceof Error ? err.message : 'Unable to record ledger transaction.');
    } finally {
      setIsSettlingLedger(false);
    }
  };

  const openCancelModal = (b: Booking) => {
    setCancellingBooking(b);
    setCancelReason('');
    setCancelRefundMode('track_due');
    setCancelRefundMethod('Cash');
    setCancelError(null);
  };

  const handleConfirmCancelBooking = async (e: FormEvent) => {
    e.preventDefault();
    if (!cancellingBooking) return;
    if (cancelReason.trim().length < 3) {
      setCancelError('Please provide a cancellation reason (at least 3 characters).');
      return;
    }
    setCancelError(null);
    setIsCancelling(true);
    try {
      const netReceived = Math.max(
        0,
        cancellingBooking.amount_received - (cancellingBooking.refunded_amount ?? 0)
      );
      const refundNowAmt = cancelRefundMode === 'refund_now' ? netReceived : 0;
      await bookingService.cancelBooking(
        cancellingBooking.booking_id,
        refundNowAmt,
        cancelReason.trim(),
        cancelRefundMethod
      );
      setCancellingBooking(null);
      void refreshDashboard();
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Unable to cancel booking.');
    } finally {
      setIsCancelling(false);
    }
  };

  if (!canManageBookings) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="cmp-card space-y-4 p-8">
          <ShieldAlert className="mx-auto h-10 w-10 text-burgundy" />
          <h2 className="font-display text-2xl font-bold text-charcoal">
            Bookings Restricted
          </h2>
          <p className="text-sm text-charcoal-muted">
            Gate Staff accounts can verify and admit guests on the Gate Scanner, while booking creation and edits are managed by Admin and Managers.
          </p>
          <Link to="/scanner" className="cmp-btn-primary w-full">
            Go to Gate Scanner
          </Link>
        </div>
      </main>
    );
  }

  if (APP_CONFIG.isSupabaseConfigured && !isUnlocked) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <StaffAccessGate
          role="front_office"
          title="Bookings & Front Office Sign In"
          description="Sign in with an Admin or Manager account to create, edit, and manage event bookings."
          onUnlocked={() => setIsUnlocked(true)}
        />
      </main>
    );
  }

  const activeEventDetails = createdBooking?.event_id
    ? events.find((ev) => ev.id === createdBooking.event_id)
    : events[0];

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-charcoal sm:text-3xl">
            Booking Management &amp; Digital Passes
          </h2>
          <p className="text-sm text-charcoal-muted">
            Create guest bookings, generate party-themed QR invitations, and search, edit, or cancel reservations.
          </p>
        </div>

        {createdBooking && (
          <button type="button" onClick={clearCreatedBooking} className="cmp-btn-primary text-sm">
            <PlusCircle className="h-4 w-4" />
            <span>New Booking</span>
          </button>
        )}
      </div>

      {!APP_CONFIG.isSupabaseConfigured && (
        <div
          role="status"
          className="no-print flex items-center gap-2.5 rounded-2xl border border-champagne bg-champagne-muted px-4 py-3 text-sm text-charcoal"
        >
          <FlaskConical className="h-5 w-5 shrink-0 text-burgundy" />
          <span>
            <strong>Demo Mode Active:</strong> Bookings and QR passes are persisted locally in this browser.
          </span>
        </div>
      )}

      {/* Ticket Preview OR Booking Form */}
      {createdBooking ? (
        <TicketCard
          booking={createdBooking}
          eventDetails={activeEventDetails}
          onCreateAnother={clearCreatedBooking}
        />
      ) : (
        <div className="mx-auto max-w-2xl">
          <BookingForm
            events={events}
            initialLead={convertingLead}
            onClearInitialLead={() => {
              setConvertingLead(null);
              if (searchParams.has('leadId')) {
                searchParams.delete('leadId');
                setSearchParams(searchParams, { replace: true });
              }
            }}
            isSubmitting={isSubmitting}
            serverError={error}
            onSubmit={handleSubmit}
            onClearServerError={() => setError(null)}
          />
        </div>
      )}

      {/* Edit Booking Modal */}
      {editingBooking && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Edit booking ${editingBooking.booking_id}`}
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="cmp-card max-h-[92vh] w-full max-w-lg overflow-y-auto">
            <div className="border-b border-stone-200 bg-champagne-muted px-5 py-4">
              <h3 className="font-display text-xl font-bold text-charcoal">
                Edit Booking {editingBooking.booking_id}
              </h3>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-4 p-5">
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                  Guest Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="cmp-input py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Mobile Number
                  </label>
                  <div className="space-y-2">
                    <input
                      type="tel"
                      inputMode="tel"
                      required
                      value={editMobile}
                      onChange={(e) => setEditMobile(e.target.value)}
                      className="cmp-input py-2.5 text-sm"
                    />
                    <ContactPickerButton
                      compact
                      currentName={editName}
                      currentPhone={editMobile}
                      testIdPrefix="edit-booking-contact-picker"
                      onApplyContact={({ name, phone }) => {
                        if (name) setEditName(name);
                        setEditMobile(phone);
                      }}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Guests (Min {Math.max(1, editingBooking.admitted_tickets)})
                  </label>
                  <input
                    type="number"
                    min={Math.max(1, editingBooking.admitted_tickets)}
                    required
                    value={editTickets}
                    onChange={(e) => setEditTickets(parseInt(e.target.value, 10) || 1)}
                    className="cmp-input py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                  Total Booking Value (INR, optional)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editTotalAmount}
                  onChange={(e) => setEditTotalAmount(e.target.value)}
                  placeholder="Leave blank if unset"
                  className="cmp-input py-2.5 text-sm"
                />
              </div>

              {/* Read-only Financial Snapshot + V2.2 Ledger Adjustment */}
              {(() => {
                const fin = getPaymentFinancials(editingBooking);
                return (
                  <div className="space-y-2.5 rounded-xl border border-champagne bg-champagne-muted/35 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold uppercase tracking-wider text-charcoal">
                        Payment Ledger Summary
                      </span>
                      <PaymentStatusBadge status={editingBooking.payment_status} size="sm" />
                    </div>
                      <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <p className="text-charcoal-muted">Collected</p>
                        <p className="font-bold text-emerald-700">{formatINR(fin.received)}</p>
                      </div>
                      <div>
                        <p className="text-charcoal-muted">
                          {(editingBooking.booking_status ?? 'Confirmed') === 'Cancelled'
                            ? 'Refunded'
                            : 'Discount'}
                        </p>
                        <p className="font-bold text-indigo-700">
                          {(editingBooking.booking_status ?? 'Confirmed') === 'Cancelled'
                            ? formatINR(fin.refunded)
                            : formatINR(fin.discount)}
                        </p>
                      </div>
                      <div>
                        <p className="text-charcoal-muted">
                          {(editingBooking.booking_status ?? 'Confirmed') === 'Cancelled'
                            ? 'Refund Due'
                            : 'Balance'}
                        </p>
                        <p className="font-bold text-burgundy">
                          {(editingBooking.booking_status ?? 'Confirmed') === 'Cancelled'
                            ? formatINR(fin.refundDue)
                            : fin.remainingBalance !== null
                            ? formatINR(fin.remainingBalance)
                            : '—'}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-champagne/60 pt-2">
                      <p className="text-[11px] font-semibold text-charcoal-muted">
                        {(editingBooking.booking_status ?? 'Confirmed') === 'Cancelled'
                          ? 'Record Refund Transaction via Ledger:'
                          : 'Record Payment / Discount / Refund via Ledger:'}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          aria-label="Ledger transaction type"
                          value={ledgerTxType}
                          onChange={(e) => setLedgerTxType(e.target.value as PaymentTransactionType)}
                          className="cmp-input py-1.5 text-xs"
                        >
                          {(editingBooking.booking_status ?? 'Confirmed') !== 'Cancelled' && (
                            <>
                              <option value="payment">Collect Payment</option>
                              <option value="discount">Approve Discount</option>
                              <option value="waiver">Authorized Waiver</option>
                            </>
                          )}
                          <option value="refund">Record Refund</option>
                        </select>
                        <input
                          type="number"
                          min={1}
                          step="1"
                          value={ledgerAmount}
                          onChange={(e) => setLedgerAmount(e.target.value)}
                          placeholder="Amount (INR)"
                          aria-label="Ledger amount"
                          className="cmp-input py-1.5 text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {(ledgerTxType === 'payment' || ledgerTxType === 'refund') && (
                          <select
                            aria-label="Ledger payment method"
                            value={ledgerMethod}
                            onChange={(e) => setLedgerMethod(e.target.value as PaymentMethod)}
                            className="cmp-input py-1.5 text-xs"
                          >
                            <option value="Cash">Cash</option>
                            <option value="UPI">UPI</option>
                            <option value="Card">Card</option>
                            <option value="Bank Transfer">Bank Transfer</option>
                            <option value="Other">Other</option>
                          </select>
                        )}
                        <input
                          type="text"
                          value={ledgerReason}
                          onChange={(e) => setLedgerReason(e.target.value)}
                          placeholder={
                            ledgerTxType === 'payment'
                              ? 'Note / reference (optional)'
                              : 'Mandatory reason'
                          }
                          className={`cmp-input py-1.5 text-xs ${
                            ledgerTxType === 'discount' || ledgerTxType === 'waiver'
                              ? 'col-span-2'
                              : ''
                          }`}
                        />
                      </div>
                      {ledgerError && (
                        <p className="text-xs font-semibold text-rose-700">{ledgerError}</p>
                      )}
                      {ledgerSuccess && (
                        <p className="text-xs font-semibold text-emerald-700">{ledgerSuccess}</p>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleLedgerSettlement()}
                        disabled={isSettlingLedger}
                        className="cmp-btn-gold w-full py-1.5 text-xs"
                      >
                        {isSettlingLedger ? 'Recording...' : 'Record Ledger Transaction'}
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Booking Status
                  </label>
                  <select
                    value={editBookingStatus}
                    onChange={(e) => setEditBookingStatus(e.target.value as BookingStatus)}
                    className="cmp-input py-2.5 text-sm"
                  >
                    <option value="Confirmed">Confirmed</option>
                    <option value="Pending">Pending</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Veg / Non-Veg
                  </label>
                  <select
                    value={editMealPref}
                    onChange={(e) => setEditMealPref(e.target.value as '' | MealPreference)}
                    className="cmp-input py-2.5 text-sm"
                  >
                    <option value="">Not Specified</option>
                    <option value="Veg">Veg</option>
                    <option value="Non-Veg">Non-Veg</option>
                    <option value="Veg & Non-Veg">Veg &amp; Non-Veg</option>
                  </select>
                </div>
              </div>

              {editBookingStatus === 'Cancelled' && (
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-rose-800">
                    Cancellation Reason *
                  </label>
                  <input
                    type="text"
                    required
                    value={editCancelReason}
                    onChange={(e) => setEditCancelReason(e.target.value)}
                    placeholder="Reason for cancellation"
                    className="cmp-input py-2 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                  Comments
                </label>
                <textarea
                  rows={2}
                  value={editComments}
                  onChange={(e) => setEditComments(e.target.value)}
                  className="cmp-input min-h-[70px] py-2 text-sm"
                />
              </div>

              {editError && (
                <div role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                  {editError}
                </div>
              )}

              <div className="flex gap-2.5 pt-1">
                <button type="submit" disabled={isSavingEdit} className="cmp-btn-primary flex-1">
                  {isSavingEdit ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  <span>Save Changes</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingBooking(null)}
                  className="cmp-btn-secondary"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Booking Modal */}
      {cancellingBooking && (() => {
        const cFin = getPaymentFinancials(cancellingBooking);
        const refundableNow = Math.max(0, cFin.received - cFin.refunded);
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Cancel booking ${cancellingBooking.booking_id}`}
            className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          >
            <div className="cmp-card max-h-[92vh] w-full max-w-md overflow-y-auto">
              <div className="border-b border-rose-200 bg-rose-50 px-5 py-4">
                <h3 className="font-display text-xl font-bold text-rose-950">
                  Cancel Booking {cancellingBooking.booking_id}
                </h3>
                <p className="mt-0.5 text-xs text-rose-800">
                  {cancellingBooking.customer_name} • {cancellingBooking.total_tickets} guest(s)
                </p>
              </div>
              <form onSubmit={handleConfirmCancelBooking} className="space-y-4 p-5">
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-stone-200 bg-warmwhite p-3 text-xs">
                  <div>
                    <p className="text-charcoal-muted">Orig. Value</p>
                    <p className="font-bold text-charcoal">
                      {cFin.totalValue !== null ? formatINR(cFin.totalValue) : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-charcoal-muted">Collected</p>
                    <p className="font-bold text-emerald-700">{formatINR(cFin.received)}</p>
                  </div>
                  <div>
                    <p className="text-charcoal-muted">Refundable</p>
                    <p className="font-bold text-amber-700">{formatINR(refundableNow)}</p>
                  </div>
                </div>

                <div>
                  <label htmlFor="cancel-reason" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Cancellation Reason *
                  </label>
                  <input
                    id="cancel-reason"
                    type="text"
                    required
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="e.g., Guest plans changed / duplicate booking"
                    className="cmp-input py-2 text-sm"
                  />
                </div>

                {refundableNow > 0 && (
                  <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs">
                    <p className="font-bold text-amber-950">Refund Handling ({formatINR(refundableNow)})</p>
                    <label className="flex cursor-pointer items-center gap-2 font-semibold text-charcoal">
                      <input
                        type="radio"
                        name="cancelRefundMode"
                        checked={cancelRefundMode === 'track_due'}
                        onChange={() => setCancelRefundMode('track_due')}
                      />
                      <span>Cancel now &amp; track Refund Due ({formatINR(refundableNow)})</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 font-semibold text-charcoal">
                      <input
                        type="radio"
                        name="cancelRefundMode"
                        checked={cancelRefundMode === 'refund_now'}
                        onChange={() => setCancelRefundMode('refund_now')}
                      />
                      <span>Cancel &amp; issue full refund ({formatINR(refundableNow)}) now</span>
                    </label>
                    {cancelRefundMode === 'refund_now' && (
                      <select
                        aria-label="Cancel refund method"
                        value={cancelRefundMethod}
                        onChange={(e) => setCancelRefundMethod(e.target.value as PaymentMethod)}
                        className="cmp-input mt-2 py-1.5 text-xs"
                      >
                        <option value="Cash">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="Card">Card</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                        <option value="Other">Other</option>
                      </select>
                    )}
                  </div>
                )}

                {cancelError && (
                  <p role="alert" className="text-xs font-semibold text-rose-700">
                    {cancelError}
                  </p>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCancellingBooking(null)}
                    className="cmp-btn-secondary"
                  >
                    Keep Booking
                  </button>
                  <button
                    type="submit"
                    disabled={isCancelling}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800"
                  >
                    {isCancelling ? 'Cancelling...' : 'Confirm Cancellation'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Full Bookings Management Table / Directory */}
      <section className="no-print cmp-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-warmwhite px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-burgundy" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal">
              All Bookings &amp; Tickets ({filteredBookings.length} / {allBookings.length})
            </h3>
          </div>

          {!APP_CONFIG.isSupabaseConfigured && allBookings.length > 0 && (
            <button
              type="button"
              onClick={clearAllDemoBookings}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Demo Data</span>
            </button>
          )}
        </div>

        {/* Search & Filters */}
        <div className="grid grid-cols-1 gap-3 border-b border-stone-200 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4 sm:px-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, mobile, booking ID..."
              aria-label="Search bookings"
              className="cmp-input py-2.5 pl-9 text-sm"
            />
          </div>

          <select
            aria-label="Filter by event"
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            className="cmp-input py-2.5 text-sm"
          >
            <option value="">All Events</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by booking status"
            value={bookingStatusFilter}
            onChange={(e) => setBookingStatusFilter(e.target.value as 'ALL' | BookingStatus)}
            className="cmp-input py-2.5 text-sm"
          >
            <option value="ALL">All Booking Statuses</option>
            <option value="Confirmed">Confirmed</option>
            <option value="Pending">Pending</option>
            <option value="Cancelled">Cancelled</option>
          </select>

          <select
            aria-label="Filter by check-in status"
            value={checkInFilter}
            onChange={(e) => setCheckInFilter(e.target.value as 'ALL' | CheckInStatus)}
            className="cmp-input py-2.5 text-sm"
          >
            <option value="ALL">All Check-in Statuses</option>
            <option value="Not Checked In">Not Checked In</option>
            <option value="Partially Checked In">Partially Checked In</option>
            <option value="Fully Checked In">Fully Checked In</option>
          </select>
        </div>

        {filteredBookings.length === 0 ? (
          <div className="p-8 text-center text-sm text-charcoal-muted">
            No bookings found matching your filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="border-b border-stone-200 bg-warmwhite/70 text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
                <tr>
                  <th className="px-4 py-3">Booking ID</th>
                  <th className="px-4 py-3">Guest &amp; Mobile</th>
                  <th className="px-4 py-3">Event &amp; Date</th>
                  <th className="px-4 py-3">Guests / Meal</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredBookings.map((b) => {
                  const checkInStatus = getBookingCheckInStatus(b);
                  const meal = resolveMealPreference(b);
                  const bStatus = b.booking_status ?? 'Confirmed';
                  const evName =
                    (b.event_id ? eventNameMap.get(b.event_id) : events[0]?.name) ??
                    'New Year Bash 2027';

                  return (
                    <tr key={b.id} className="hover:bg-warmwhite/50">
                      <td className="px-4 py-3.5 font-mono font-bold text-burgundy">
                        {b.booking_id}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-charcoal">{b.customer_name}</p>
                        <p className="font-mono text-xs text-charcoal-muted">
                          {maskMobileNumber(b.mobile)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-charcoal">{evName}</p>
                        <p className="text-xs text-charcoal-muted">
                          {formatDateTime(b.created_at)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-charcoal">
                          {b.admitted_tickets}/{b.total_tickets} in
                        </p>
                        {meal && (
                          <span className="mt-0.5 inline-block rounded-full bg-champagne-muted px-2 py-0.5 text-[10px] font-bold uppercase text-burgundy">
                            {meal}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              bStatus === 'Confirmed'
                                ? 'bg-emerald-50 text-emerald-700'
                                : bStatus === 'Pending'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {bStatus}
                          </span>
                          <CheckInStatusBadge status={checkInStatus} size="sm" />
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col items-start gap-1">
                          <PaymentStatusBadge status={b.payment_status} size="sm" />
                          {bStatus === 'Cancelled' ? (
                            <div className="text-[11px] text-charcoal-soft">
                              <span>
                                Coll: {formatINR(b.amount_received)} • Ref: {formatINR(b.refunded_amount ?? 0)}
                              </span>
                              {b.amount_received - (b.refunded_amount ?? 0) > 0 && (
                                <p className="font-bold text-amber-800">
                                  Refund Due: {formatINR(b.amount_received - (b.refunded_amount ?? 0))}
                                </p>
                              )}
                              {b.cancellation_reason && (
                                <p className="text-[10px] text-rose-700">{b.cancellation_reason}</p>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs font-semibold text-charcoal-soft">
                              {formatINR(b.amount_received)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              selectExistingDemoBooking(b);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            title="View / Download Pass"
                            className="inline-flex items-center gap-1 rounded-lg bg-burgundy px-2.5 py-1.5 text-xs font-semibold text-warmwhite hover:bg-burgundy-dark"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Pass</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditModal(b)}
                            title="Edit booking"
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-charcoal hover:bg-lightgrey"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>

                          {bStatus !== 'Cancelled' && (
                            <button
                              type="button"
                              onClick={() => openCancelModal(b)}
                              title="Cancel booking"
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              <span>Cancel</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
