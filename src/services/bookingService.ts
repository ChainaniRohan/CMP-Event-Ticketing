import { APP_CONFIG } from '../lib/config';
import { invokeEdgeFunction } from '../lib/supabaseClient';
import type { Booking, CreateBookingInput } from '../types/booking';
import { normalizeIndianMobile, validateBookingInput } from '../utils/validation';
import { AccessUnauthorizedError, authService } from './authService';
import { demoRepository } from './demoRepository';

interface CreateBookingEdgeResponse {
  booking?: Booking;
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
      comments: input.comments?.trim(),
    };

    const validationErrors = validateBookingInput(normalizedInput);
    const firstError = Object.values(validationErrors)[0];
    if (firstError) {
      throw new Error(firstError);
    }

    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.createBooking(normalizedInput);
    }

    const accessCode = authService.getStoredAccessCode('front_office');
    if (!accessCode) {
      throw new AccessUnauthorizedError(
        'Front office session expired or locked. Please re-enter the Front Office access code.',
        'ACCESS_CODE_REQUIRED'
      );
    }

    const res = await invokeEdgeFunction<CreateBookingEdgeResponse>(
      'create-booking',
      {
        customer_name: normalizedInput.customer_name,
        mobile: normalizedInput.mobile,
        total_tickets: normalizedInput.total_tickets,
        amount_received: normalizedInput.amount_received,
        payment_status: normalizedInput.payment_status,
        comments: normalizedInput.comments || null,
      },
      accessCode
    );

    if (res.status === 401) {
      authService.clearAccessCode('front_office');
      throw new AccessUnauthorizedError(
        res.data?.error || 'Invalid or expired Front Office access code.',
        res.data?.code || 'INVALID_ACCESS_CODE'
      );
    }

    if (!res.ok || !res.data?.booking) {
      throw new Error(
        res.data?.error || `Failed to create booking (HTTP ${res.status}).`
      );
    }

    return res.data.booking;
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
