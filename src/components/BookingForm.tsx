import { useEffect, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  IndianRupee,
  Loader2,
  MessageSquareText,
  Minus,
  Phone,
  Plus,
  QrCode,
  RotateCcw,
  Ticket,
  User,
  Utensils,
} from 'lucide-react';
import type {
  BookingStatus,
  BookingValidationErrors,
  CreateBookingInput,
  HotelEvent,
  MealPreference,
  PaymentMethod,
  PaymentStatus,
} from '../types/booking';
import type { PotentialCustomer, LeadDuplicateMatches } from '../types/leads';
import { leadService } from '../services/leadService';
import { normalizeIndianMobile, validateBookingInput } from '../utils/validation';
import { ContactPickerButton } from './ContactPickerButton';

interface BookingFormProps {
  events?: HotelEvent[];
  initialLead?: PotentialCustomer | null;
  onClearInitialLead?: () => void;
  isSubmitting: boolean;
  serverError: string | null;
  onSubmit: (input: CreateBookingInput) => Promise<void>;
  onClearServerError: () => void;
}

const INITIAL_FORM = {
  customer_name: '',
  mobile: '',
  total_tickets: 1,
  amount_received: '0',
  total_amount: '',
  discount_amount: '0',
  discount_reason: '',
  payment_method: 'Cash' as PaymentMethod,
  transaction_ref: '',
  payment_status: 'Paid' as PaymentStatus,
  booking_status: 'Confirmed' as BookingStatus,
  meal_preference: '' as '' | MealPreference,
  comments: '',
};

export function BookingForm({
  events = [],
  initialLead = null,
  onClearInitialLead,
  isSubmitting,
  serverError,
  onSubmit,
  onClearServerError,
}: BookingFormProps) {
  const [customerName, setCustomerName] = useState(INITIAL_FORM.customer_name);
  const [mobile, setMobile] = useState(INITIAL_FORM.mobile);
  const [totalTickets, setTotalTickets] = useState<number>(INITIAL_FORM.total_tickets);
  const [amountReceived, setAmountReceived] = useState(INITIAL_FORM.amount_received);
  const [totalAmount, setTotalAmount] = useState(INITIAL_FORM.total_amount);
  const [discountAmount, setDiscountAmount] = useState(INITIAL_FORM.discount_amount);
  const [discountReason, setDiscountReason] = useState(INITIAL_FORM.discount_reason);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(INITIAL_FORM.payment_method);
  const [transactionRef, setTransactionRef] = useState(INITIAL_FORM.transaction_ref);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(INITIAL_FORM.payment_status);
  const [bookingStatus, setBookingStatus] = useState<BookingStatus>(INITIAL_FORM.booking_status);
  const [mealPreference, setMealPreference] = useState<'' | MealPreference>(
    INITIAL_FORM.meal_preference
  );
  const [selectedEventId, setSelectedEventId] = useState<string>(() => events[0]?.id ?? '');
  const [comments, setComments] = useState(INITIAL_FORM.comments);
  const [errors, setErrors] = useState<BookingValidationErrors>({});
  const [duplicateNotice, setDuplicateNotice] = useState<LeadDuplicateMatches | null>(null);

  const checkExistingCustomerForPhone = async (rawPhone: string) => {
    const cleaned = rawPhone.replace(/[\s\-()]/g, '').trim();
    if (cleaned.length < 8) {
      setDuplicateNotice(null);
      return;
    }
    try {
      const matches = await leadService.checkDuplicates(rawPhone);
      if (matches.other_leads.length > 0 || matches.existing_bookings.length > 0) {
        setDuplicateNotice(matches);
      } else {
        setDuplicateNotice(null);
      }
    } catch {
      // Non-blocking lookup
    }
  };

  useEffect(() => {
    if (!initialLead) return;
    setCustomerName(initialLead.customer_name);
    setMobile(normalizeIndianMobile(initialLead.mobile_number) || initialLead.mobile_number);
    setTotalTickets(Math.max(1, Math.min(100, initialLead.interested_guests || 1)));
    if (initialLead.event_id) {
      setSelectedEventId(initialLead.event_id);
    }
    if (initialLead.budget_quoted !== null && initialLead.budget_quoted !== undefined) {
      setTotalAmount(String(initialLead.budget_quoted));
    }
    if (initialLead.notes) {
      setComments(initialLead.notes);
    }
  }, [initialLead]);

  const selectedEvent = events.find((e) => e.id === (selectedEventId || events[0]?.id));

  const handleReset = () => {
    setCustomerName(INITIAL_FORM.customer_name);
    setMobile(INITIAL_FORM.mobile);
    setTotalTickets(INITIAL_FORM.total_tickets);
    setAmountReceived(INITIAL_FORM.amount_received);
    setTotalAmount(INITIAL_FORM.total_amount);
    setDiscountAmount(INITIAL_FORM.discount_amount);
    setDiscountReason(INITIAL_FORM.discount_reason);
    setPaymentMethod(INITIAL_FORM.payment_method);
    setTransactionRef(INITIAL_FORM.transaction_ref);
    setPaymentStatus(INITIAL_FORM.payment_status);
    setBookingStatus(INITIAL_FORM.booking_status);
    setMealPreference(INITIAL_FORM.meal_preference);
    setSelectedEventId(events[0]?.id ?? '');
    setComments(INITIAL_FORM.comments);
    setErrors({});
    setDuplicateNotice(null);
    onClearServerError();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onClearServerError();

    const parsedAmount = amountReceived.trim() === '' ? 0 : Number(amountReceived);
    const parsedDiscount = discountAmount.trim() === '' ? 0 : Number(discountAmount);
    const parsedTotalAmount =
      totalAmount.trim() !== ''
        ? Number(totalAmount)
        : selectedEvent?.ticket_price
        ? selectedEvent.ticket_price * totalTickets
        : null;

    const payload: CreateBookingInput = {
      customer_name: customerName,
      mobile,
      total_tickets: totalTickets,
      amount_received: parsedAmount,
      total_amount: parsedTotalAmount,
      discount_amount: parsedDiscount,
      discount_reason: discountReason.trim() || undefined,
      payment_method: paymentMethod,
      transaction_ref: transactionRef.trim() || undefined,
      payment_status: paymentStatus,
      booking_status: bookingStatus,
      meal_preference: mealPreference || null,
      event_id: selectedEventId || events[0]?.id || null,
      source_lead_id: initialLead?.id ?? null,
      comments,
    };

    const validationErrors = validateBookingInput(payload);
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    await onSubmit(payload);
  };

  const adjustTickets = (delta: number) => {
    setTotalTickets((prev) => Math.max(1, Math.min(100, prev + delta)));
    if (errors.total_tickets) {
      setErrors((prev) => ({ ...prev, total_tickets: undefined }));
    }
  };

  const parsedDiscountNum = Number(discountAmount) || 0;

  return (
    <div className="cmp-card overflow-hidden">
      <div className="border-b border-champagne/30 bg-champagne-muted/60 px-5 py-4 sm:px-7">
        <h2 className="font-display text-xl font-bold text-charcoal sm:text-2xl">
          New Guest Booking
        </h2>
        <p className="mt-0.5 text-sm text-charcoal-muted">
          Register guest details to generate a non-sequential Booking ID and exclusive QR party pass.
        </p>
      </div>

      {initialLead && (
        <div
          data-testid="converting-lead-banner"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-6 py-3 text-xs text-amber-950"
        >
          <span>
            Converting Potential Customer: <strong>{initialLead.customer_name}</strong> (
            {initialLead.mobile_number})
          </span>
          {onClearInitialLead && (
            <button
              type="button"
              onClick={onClearInitialLead}
              className="font-bold text-burgundy underline"
            >
              Unlink Lead
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-5 p-5 sm:p-7">
        {events.length > 0 && (
          <div>
            <label htmlFor="booking-event" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Event
            </label>
            <div className="relative">
              <CalendarDays className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <select
                id="booking-event"
                value={selectedEventId || events[0]?.id || ''}
                onChange={(e) => setSelectedEventId(e.target.value)}
                className="cmp-input pl-10"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name} ({ev.event_date})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="customer-name" className="mb-1.5 block text-sm font-semibold text-charcoal">
            Customer Name <span className="text-burgundy">*</span>
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              id="customer-name"
              type="text"
              required
              value={customerName}
              onChange={(e) => {
                setCustomerName(e.target.value);
                if (errors.customer_name) setErrors((prev) => ({ ...prev, customer_name: undefined }));
              }}
              placeholder="e.g., Rahul Sharma"
              className={`cmp-input pl-10 ${errors.customer_name ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200' : ''}`}
            />
          </div>
          {errors.customer_name && (
            <p className="mt-1.5 text-xs font-medium text-rose-700">{errors.customer_name}</p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="mobile-number" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Mobile Number <span className="text-burgundy">*</span>
            </label>
            <div className="space-y-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    id="mobile-number"
                    type="tel"
                    inputMode="tel"
                    required
                    value={mobile}
                    onChange={(e) => {
                      setMobile(e.target.value);
                      if (errors.mobile) setErrors((prev) => ({ ...prev, mobile: undefined }));
                    }}
                    onBlur={() => void checkExistingCustomerForPhone(mobile)}
                    placeholder="e.g., 9876543210 or +447911123456"
                    className={`cmp-input pl-10 ${errors.mobile ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200' : ''}`}
                  />
                </div>
                <ContactPickerButton
                  currentName={customerName}
                  currentPhone={mobile}
                  testIdPrefix="booking-contact-picker"
                  onApplyContact={({ name, phone }) => {
                    if (name) {
                      setCustomerName(name);
                      if (errors.customer_name) {
                        setErrors((prev) => ({ ...prev, customer_name: undefined }));
                      }
                    }
                    setMobile(phone);
                    if (errors.mobile) {
                      setErrors((prev) => ({ ...prev, mobile: undefined }));
                    }
                    void checkExistingCustomerForPhone(phone);
                  }}
                />
              </div>

              {duplicateNotice &&
                (duplicateNotice.other_leads.length > 0 ||
                  duplicateNotice.existing_bookings.length > 0) && (
                  <div
                    role="status"
                    data-testid="booking-duplicate-notice"
                    className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
                  >
                    <p className="font-bold">Existing customer record found for this phone:</p>
                    {duplicateNotice.existing_bookings.slice(0, 2).map((b) => (
                      <p key={b.booking_id}>
                        • Booking {b.booking_id}: {b.customer_name} ({b.booking_status})
                      </p>
                    ))}
                    {duplicateNotice.other_leads.slice(0, 2).map((l) => (
                      <p key={l.id}>
                        • Lead: {l.customer_name} ({l.lead_status})
                      </p>
                    ))}
                  </div>
                )}
            </div>
            {errors.mobile && (
              <p className="mt-1.5 text-xs font-medium text-rose-700">{errors.mobile}</p>
            )}
          </div>

          <div>
            <label htmlFor="total-tickets" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Number of Tickets <span className="text-burgundy">*</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Decrease ticket count"
                onClick={() => adjustTickets(-1)}
                disabled={totalTickets <= 1}
                className="flex h-[52px] w-12 shrink-0 items-center justify-center rounded-xl border border-stone-300 bg-white text-charcoal hover:bg-lightgrey disabled:opacity-40"
              >
                <Minus className="h-4 w-4" />
              </button>

              <div className="relative flex-1">
                <Ticket className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  id="total-tickets"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  required
                  value={Number.isNaN(totalTickets) ? '' : totalTickets}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setTotalTickets(Number.isNaN(val) ? 0 : val);
                    if (errors.total_tickets) setErrors((prev) => ({ ...prev, total_tickets: undefined }));
                  }}
                  className={`cmp-input pl-10 text-center font-bold ${errors.total_tickets ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200' : ''}`}
                />
              </div>

              <button
                type="button"
                aria-label="Increase ticket count"
                onClick={() => adjustTickets(1)}
                className="flex h-[52px] w-12 shrink-0 items-center justify-center rounded-xl border border-stone-300 bg-white text-charcoal hover:bg-lightgrey"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            {errors.total_tickets && (
              <p className="mt-1.5 text-xs font-medium text-rose-700">{errors.total_tickets}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="total-amount" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Total Booking Value (INR)
            </label>
            <div className="relative">
              <IndianRupee className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                id="total-amount"
                type="number"
                min={0}
                step="1"
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                placeholder={
                  selectedEvent?.ticket_price
                    ? String(selectedEvent.ticket_price * Math.max(1, totalTickets))
                    : 'Auto / Optional'
                }
                className="cmp-input pl-10"
              />
            </div>
          </div>

          <div>
            <label htmlFor="amount-received" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Amount Received (INR)
            </label>
            <div className="relative">
              <IndianRupee className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                id="amount-received"
                type="number"
                min={0}
                step="1"
                value={amountReceived}
                onChange={(e) => setAmountReceived(e.target.value)}
                className="cmp-input pl-10"
              />
            </div>
          </div>

          <div>
            <label htmlFor="payment-status" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Payment Status
            </label>
            <select
              id="payment-status"
              value={paymentStatus}
              onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
              className="cmp-input"
            >
              <option value="Paid">Paid (Fully Paid)</option>
              <option value="Partial">Partial (Partially Paid)</option>
              <option value="Pending">Pending (Unpaid / Pay at Gate)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="payment-method" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Payment Method
            </label>
            <select
              id="payment-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="cmp-input"
            >
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Card">Card</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div>
            <label htmlFor="transaction-ref" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Transaction Reference
            </label>
            <input
              id="transaction-ref"
              type="text"
              value={transactionRef}
              onChange={(e) => setTransactionRef(e.target.value)}
              placeholder="UPI Ref / Receipt #"
              className="cmp-input"
            />
          </div>

          <div>
            <label htmlFor="discount-amount" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Approved Discount (INR)
            </label>
            <input
              id="discount-amount"
              type="number"
              min={0}
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
              className="cmp-input"
            />
          </div>
        </div>

        {parsedDiscountNum > 0 && (
          <div>
            <label htmlFor="discount-reason" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Discount Reason <span className="text-burgundy">*</span>
            </label>
            <input
              id="discount-reason"
              type="text"
              required
              value={discountReason}
              onChange={(e) => setDiscountReason(e.target.value)}
              placeholder="e.g., Corporate group discount approved by Manager"
              className="cmp-input"
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="booking-status" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Booking Status
            </label>
            <select
              id="booking-status"
              value={bookingStatus}
              onChange={(e) => setBookingStatus(e.target.value as BookingStatus)}
              className="cmp-input"
            >
              <option value="Confirmed">Confirmed</option>
              <option value="Pending">Pending</option>
            </select>
          </div>

          <div>
            <label htmlFor="meal-preference" className="mb-1.5 block text-sm font-semibold text-charcoal">
              Veg / Non-Veg Preference
            </label>
            <div className="relative">
              <Utensils className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <select
                id="meal-preference"
                value={mealPreference}
                onChange={(e) => setMealPreference(e.target.value as '' | MealPreference)}
                className="cmp-input pl-10"
              >
                <option value="">Not Specified</option>
                <option value="Veg">Veg</option>
                <option value="Non-Veg">Non-Veg</option>
                <option value="Veg & Non-Veg">Veg &amp; Non-Veg</option>
              </select>
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="booking-comments" className="mb-1.5 block text-sm font-semibold text-charcoal">
            Comments <span className="font-normal text-charcoal-muted">(Optional)</span>
          </label>
          <div className="relative">
            <MessageSquareText className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-stone-400" />
            <textarea
              id="booking-comments"
              rows={2}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="VIP table request, couple entry, etc."
              className="cmp-input min-h-[76px] pl-10"
            />
          </div>
        </div>

        {serverError && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
            {serverError}
          </div>
        )}

        <div className="flex flex-col gap-3 pt-2 sm:flex-row">
          <button type="submit" disabled={isSubmitting} className="cmp-btn-primary flex-1">
            {isSubmitting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>Generating Ticket...</span>
              </>
            ) : (
              <>
                <QrCode className="h-5 w-5" />
                <span>Generate QR Ticket</span>
              </>
            )}
          </button>

          <button type="button" onClick={handleReset} disabled={isSubmitting} className="cmp-btn-secondary sm:w-44">
            <RotateCcw className="h-4 w-4" />
            <span>Reset Form</span>
          </button>
        </div>
      </form>
    </div>
  );
}
