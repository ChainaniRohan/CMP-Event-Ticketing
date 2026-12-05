import { useState, type FormEvent } from 'react';
import {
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
} from 'lucide-react';
import type { BookingValidationErrors, CreateBookingInput, PaymentStatus } from '../types/booking';
import { validateBookingInput } from '../utils/validation';

interface BookingFormProps {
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
  payment_status: 'Paid' as PaymentStatus,
  comments: '',
};

export function BookingForm({
  isSubmitting,
  serverError,
  onSubmit,
  onClearServerError,
}: BookingFormProps) {
  const [customerName, setCustomerName] = useState(INITIAL_FORM.customer_name);
  const [mobile, setMobile] = useState(INITIAL_FORM.mobile);
  const [totalTickets, setTotalTickets] = useState<number>(INITIAL_FORM.total_tickets);
  const [amountReceived, setAmountReceived] = useState(INITIAL_FORM.amount_received);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(INITIAL_FORM.payment_status);
  const [comments, setComments] = useState(INITIAL_FORM.comments);
  const [errors, setErrors] = useState<BookingValidationErrors>({});

  const handleReset = () => {
    setCustomerName(INITIAL_FORM.customer_name);
    setMobile(INITIAL_FORM.mobile);
    setTotalTickets(INITIAL_FORM.total_tickets);
    setAmountReceived(INITIAL_FORM.amount_received);
    setPaymentStatus(INITIAL_FORM.payment_status);
    setComments(INITIAL_FORM.comments);
    setErrors({});
    onClearServerError();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onClearServerError();

    const parsedAmount = amountReceived.trim() === '' ? 0 : Number(amountReceived);
    const payload: CreateBookingInput = {
      customer_name: customerName,
      mobile,
      total_tickets: totalTickets,
      amount_received: parsedAmount,
      payment_status: paymentStatus,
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

  return (
    <div className="cmp-card overflow-hidden">
      <div className="border-b border-champagne/30 bg-champagne-muted/60 px-5 py-4 sm:px-7">
        <h2 className="font-display text-xl font-bold text-charcoal sm:text-2xl">
          New Guest Booking
        </h2>
        <p className="mt-0.5 text-sm text-charcoal-muted">
          Register guest details to issue an official QR digital ticket.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-5 p-5 sm:p-7">
        {/* Customer Name */}
        <div>
          <label
            htmlFor="customer-name"
            className="mb-1.5 block text-sm font-semibold text-charcoal"
          >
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
                if (errors.customer_name) {
                  setErrors((prev) => ({ ...prev, customer_name: undefined }));
                }
              }}
              placeholder="e.g., Rahul Sharma"
              className={`cmp-input pl-10 ${errors.customer_name ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200' : ''}`}
            />
          </div>
          {errors.customer_name && (
            <p className="mt-1.5 text-xs font-medium text-rose-700">{errors.customer_name}</p>
          )}
        </div>

        {/* Mobile Number + Number of Tickets */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="mobile-number"
              className="mb-1.5 block text-sm font-semibold text-charcoal"
            >
              Mobile Number <span className="text-burgundy">*</span>
            </label>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                id="mobile-number"
                type="tel"
                inputMode="numeric"
                required
                value={mobile}
                onChange={(e) => {
                  setMobile(e.target.value);
                  if (errors.mobile) {
                    setErrors((prev) => ({ ...prev, mobile: undefined }));
                  }
                }}
                placeholder="10-digit Indian mobile (e.g., 9876543210)"
                className={`cmp-input pl-10 ${errors.mobile ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200' : ''}`}
              />
            </div>
            {errors.mobile && (
              <p className="mt-1.5 text-xs font-medium text-rose-700">{errors.mobile}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="total-tickets"
              className="mb-1.5 block text-sm font-semibold text-charcoal"
            >
              Number of Tickets <span className="text-burgundy">*</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Decrease ticket count"
                onClick={() => adjustTickets(-1)}
                disabled={totalTickets <= 1}
                className="flex h-[52px] w-12 shrink-0 items-center justify-center rounded-xl border border-stone-300 bg-white text-charcoal transition-colors hover:bg-lightgrey disabled:opacity-40"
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
                    if (errors.total_tickets) {
                      setErrors((prev) => ({ ...prev, total_tickets: undefined }));
                    }
                  }}
                  className={`cmp-input pl-10 text-center font-bold ${errors.total_tickets ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200' : ''}`}
                />
              </div>

              <button
                type="button"
                aria-label="Increase ticket count"
                onClick={() => adjustTickets(1)}
                className="flex h-[52px] w-12 shrink-0 items-center justify-center rounded-xl border border-stone-300 bg-white text-charcoal transition-colors hover:bg-lightgrey"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            {errors.total_tickets && (
              <p className="mt-1.5 text-xs font-medium text-rose-700">{errors.total_tickets}</p>
            )}
          </div>
        </div>

        {/* Amount Received + Payment Status */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="amount-received"
              className="mb-1.5 block text-sm font-semibold text-charcoal"
            >
              Amount Received (INR)
            </label>
            <div className="relative">
              <IndianRupee className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                id="amount-received"
                type="number"
                min={0}
                step="1"
                inputMode="decimal"
                value={amountReceived}
                onChange={(e) => {
                  setAmountReceived(e.target.value);
                  if (errors.amount_received) {
                    setErrors((prev) => ({ ...prev, amount_received: undefined }));
                  }
                }}
                placeholder="0"
                className={`cmp-input pl-10 ${errors.amount_received ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200' : ''}`}
              />
            </div>
            {errors.amount_received && (
              <p className="mt-1.5 text-xs font-medium text-rose-700">{errors.amount_received}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="payment-status"
              className="mb-1.5 block text-sm font-semibold text-charcoal"
            >
              Payment Status
            </label>
            <select
              id="payment-status"
              value={paymentStatus}
              onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
              className="cmp-input"
            >
              <option value="Paid">Paid</option>
              <option value="Partial">Partial</option>
              <option value="Pending">Pending</option>
            </select>
            {errors.payment_status && (
              <p className="mt-1.5 text-xs font-medium text-rose-700">{errors.payment_status}</p>
            )}
          </div>
        </div>

        {/* Comments */}
        <div>
          <label
            htmlFor="booking-comments"
            className="mb-1.5 block text-sm font-semibold text-charcoal"
          >
            Comments <span className="font-normal text-charcoal-muted">(Optional)</span>
          </label>
          <div className="relative">
            <MessageSquareText className="pointer-events-none left-3.5 top-3.5 absolute h-4 w-4 text-stone-400" />
            <textarea
              id="booking-comments"
              rows={3}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="VIP table request, couple entry, balance due at gate, etc."
              className="cmp-input min-h-[88px] pl-10"
            />
          </div>
        </div>

        {serverError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
          >
            {serverError}
          </div>
        )}

        {/* Actions */}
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

          <button
            type="button"
            onClick={handleReset}
            disabled={isSubmitting}
            className="cmp-btn-secondary sm:w-44"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Reset Form</span>
          </button>
        </div>
      </form>
    </div>
  );
}
