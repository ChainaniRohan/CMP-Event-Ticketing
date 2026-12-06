import { APP_CONFIG } from '../lib/config';
import { invokeEdgeFunction } from '../lib/supabaseClient';
import type {
  Booking,
  CreateBookingInput,
  PaymentTransaction,
  SettlePaymentInput,
  UpdateBookingInput,
} from '../types/booking';
import { normalizeIndianMobile, validateBookingInput } from '../utils/validation';
import { AccessUnauthorizedError, authService, ROLE_PERMISSIONS } from './authService';
import { demoRepository, emitDemoDataUpdated } from './demoRepository';

interface BookingEdgeResponse {
  booking?: Booking;
  error?: string;
  code?: string;
}

interface SettlePaymentResponse {
  success?: boolean;
  duplicate_prevented?: boolean;
  booking?: Booking;
  transaction?: PaymentTransaction;
  error?: string;
  code?: string;
}

export const bookingService = {
  async createBooking(input: CreateBookingInput): Promise<Booking> {
    const normalizedInput: CreateBookingInput = {
      ...input,
      customer_name: input.customer_name.trim(),
      mobile: normalizeIndianMobile(input.mobile),
      total_tickets: Number(input.total_tickets),
      amount_received: Number.isFinite(input.amount_received) ? Number(input.amount_received) : 0,
      discount_amount: Number.isFinite(input.discount_amount) ? Number(input.discount_amount) : 0,
      discount_reason: input.discount_reason?.trim(),
      payment_method: input.payment_method ?? 'Cash',
      transaction_ref: input.transaction_ref?.trim(),
      total_amount:
        input.total_amount !== undefined && input.total_amount !== null
          ? Number(input.total_amount)
          : null,
      booking_status: input.booking_status ?? 'Confirmed',
      comments: input.comments?.trim(),
      meal_preference: input.meal_preference ?? null,
      event_id: input.event_id ?? null,
      source_lead_id: input.source_lead_id ?? null,
    };

    const validationErrors = validateBookingInput(normalizedInput);
    const firstError = Object.values(validationErrors)[0];
    if (firstError) {
      throw new Error(firstError);
    }

    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.createBooking(normalizedInput);
    }

    const actor = authService.getCurrentActor();
    const accessCode = authService.getStoredAccessCode('front_office');
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError(
        'Staff sign-in required to create bookings.',
        'ACCESS_CODE_REQUIRED'
      );
    }
    if (actor && !ROLE_PERMISSIONS.canManageBookings(actor.role)) {
      throw new AccessUnauthorizedError(
        'Your role does not have permission to create bookings.',
        'FORBIDDEN_ROLE'
      );
    }

    const res = await invokeEdgeFunction<BookingEdgeResponse>(
      'create-booking',
      {
        customer_name: normalizedInput.customer_name,
        mobile: normalizedInput.mobile,
        total_tickets: normalizedInput.total_tickets,
        amount_received: normalizedInput.amount_received,
        discount_amount: normalizedInput.discount_amount,
        discount_reason: normalizedInput.discount_reason || null,
        payment_method: normalizedInput.payment_method,
        transaction_ref: normalizedInput.transaction_ref || null,
        total_amount: normalizedInput.total_amount,
        payment_status: normalizedInput.payment_status,
        booking_status: normalizedInput.booking_status,
        comments: normalizedInput.comments || null,
        meal_preference: normalizedInput.meal_preference || null,
        event_id: normalizedInput.event_id || null,
        source_lead_id: normalizedInput.source_lead_id || null,
      },
      accessCode
    );

    if (res.status === 401 || res.status === 403) {
      if (res.status === 401) authService.clearAccessCode('front_office');
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unauthorized to create booking.',
        res.data?.code || 'INVALID_ACCESS_CODE'
      );
    }

    if (!res.ok || !res.data?.booking) {
      throw new Error(
        res.data?.error || `Failed to create booking (HTTP ${res.status}).`
      );
    }

    emitDemoDataUpdated();
    return res.data.booking;
  },

  async updateBooking(input: UpdateBookingInput): Promise<Booking> {
    const rawInput = input as UpdateBookingInput & {
      amount_received?: unknown;
      payment_status?: unknown;
      refunded_amount?: unknown;
      discount_amount?: unknown;
    };
    if (
      rawInput.amount_received !== undefined ||
      rawInput.payment_status !== undefined ||
      rawInput.refunded_amount !== undefined ||
      rawInput.discount_amount !== undefined
    ) {
      throw new Error(
        'Direct payment, discount, refund, or payment_status modifications are not permitted on updateBooking. Use settlePayment instead.'
      );
    }

    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.updateBooking(input);
    }

    const actor = authService.getCurrentActor();
    const accessCode = authService.getStoredAccessCode('front_office');
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError('Staff sign-in required.', 'AUTH_REQUIRED');
    }
    if (actor && !ROLE_PERMISSIONS.canManageBookings(actor.role)) {
      throw new AccessUnauthorizedError(
        'Your role does not have permission to edit bookings.',
        'FORBIDDEN_ROLE'
      );
    }

    const res = await invokeEdgeFunction<BookingEdgeResponse>(
      'update-booking',
      {
        ...input,
        ...(input.mobile !== undefined ? { mobile: normalizeIndianMobile(input.mobile) } : {}),
      },
      accessCode
    );

    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unauthorized to edit booking.',
        res.data?.code || 'UNAUTHORIZED'
      );
    }

    if (!res.ok || !res.data?.booking) {
      throw new Error(res.data?.error || `Failed to update booking (HTTP ${res.status}).`);
    }

    emitDemoDataUpdated();
    return res.data.booking;
  },

  async settlePayment(input: SettlePaymentInput): Promise<{
    success: boolean;
    duplicate_prevented?: boolean;
    booking: Booking;
    transaction: PaymentTransaction;
  }> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.settlePayment(input);
    }

    const actor = authService.getCurrentActor();
    const accessCode = authService.getAnyStoredAccessCode();
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError('Staff sign-in required to record payments.', 'AUTH_REQUIRED');
    }

    const res = await invokeEdgeFunction<SettlePaymentResponse>(
      'settle-payment',
      { ...input },
      accessCode
    );

    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unauthorized for this payment adjustment.',
        res.data?.code || 'FORBIDDEN'
      );
    }

    if (!res.ok || !res.data?.booking || !res.data?.transaction) {
      throw new Error(res.data?.error || `Payment settlement failed (HTTP ${res.status}).`);
    }

    emitDemoDataUpdated();
    return {
      success: true,
      duplicate_prevented: res.data.duplicate_prevented,
      booking: res.data.booking,
      transaction: res.data.transaction,
    };
  },

  async cancelBooking(
    bookingId: string,
    refundedAmount = 0,
    cancellationReason = 'Cancelled by management',
    refundMethod: SettlePaymentInput['payment_method'] = 'Cash'
  ): Promise<Booking> {
    const cancelled = await this.updateBooking({
      booking_id: bookingId,
      booking_status: 'Cancelled',
      cancellation_reason: cancellationReason,
    });

    if (refundedAmount > 0) {
      const settled = await this.settlePayment({
        booking_id: bookingId,
        transaction_type: 'refund',
        amount: refundedAmount,
        payment_method: refundMethod,
        reason: cancellationReason || 'Booking cancelled refund',
        idempotency_key: `cancel-refund-${bookingId}-${Date.now()}`,
      });
      return settled.booking;
    }

    return cancelled;
  },

  async listDemoBookings(): Promise<Booking[]> {
    if (APP_CONFIG.isSupabaseConfigured) {
      return [];
    }
    return demoRepository.listBookings();
  },

  clearDemoBookings(): void {
    if (!APP_CONFIG.isSupabaseConfigured) {
      demoRepository.clearAll();
    }
  },
};
