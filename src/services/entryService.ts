import { APP_CONFIG } from '../lib/config';
import { invokeEdgeFunction } from '../lib/supabaseClient';
import type { Booking } from '../types/booking';
import type {
  EntryReversal,
  GuestCheckout,
  RedeemTicketResult,
  VerifyTicketResult,
} from '../types/entry';
import { AccessUnauthorizedError, authService, ROLE_PERMISSIONS } from './authService';
import { demoRepository, emitDemoDataUpdated } from './demoRepository';
import { qrService } from './qrService';

interface EdgeErrorPayload {
  error?: string;
  code?: string;
  message?: string;
}

export const entryService = {
  async verifyTicket(
    rawLookup: string,
    expectedEventId?: string | null
  ): Promise<VerifyTicketResult> {
    const parsedLookup = qrService.parseQRPayload(rawLookup);

    if (!parsedLookup) {
      return {
        found: false,
        code: 'INVALID_INPUT',
        message: 'Please scan a QR code or enter a Booking ID / QR token.',
      };
    }

    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.verifyTicket(parsedLookup, expectedEventId);
    }

    const accessCode = authService.getAnyStoredAccessCode();
    const actor = authService.getCurrentActor();
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError(
        'Staff sign-in required to verify tickets.',
        'ACCESS_CODE_REQUIRED'
      );
    }

    const res = await invokeEdgeFunction<VerifyTicketResult & EdgeErrorPayload>(
      'verify-ticket',
      {
        lookup: parsedLookup,
        ...(expectedEventId ? { expected_event_id: expectedEventId } : {}),
      },
      accessCode
    );

    if (res.status === 401 || res.status === 403) {
      if (res.status === 401) authService.clearAccessCode('gate_scanner');
      throw new AccessUnauthorizedError(
        res.data?.error || res.data?.message || 'Unauthorized to verify ticket.',
        res.data?.code || 'INVALID_ACCESS_CODE'
      );
    }

    if (res.status === 404) {
      return {
        found: false,
        code: res.data?.code || 'TICKET_NOT_FOUND',
        message: res.data?.message || 'Invalid or unknown ticket. No matching booking found.',
      };
    }

    if (!res.ok) {
      throw new Error(
        res.data?.error || res.data?.message || `Ticket verification failed (HTTP ${res.status}).`
      );
    }

    return res.data;
  },

  async redeemTicket(
    rawLookup: string,
    admitCount: number,
    expectedEventId?: string | null,
    allowBalanceOverride = false
  ): Promise<RedeemTicketResult> {
    const parsedLookup = qrService.parseQRPayload(rawLookup);

    if (!parsedLookup) {
      return {
        success: false,
        code: 'INVALID_INPUT',
        message: 'Booking ID or QR token is required.',
      };
    }

    if (!Number.isInteger(admitCount) || admitCount < 1) {
      return {
        success: false,
        code: 'INVALID_QUANTITY',
        message: 'Admission quantity must be at least 1.',
      };
    }

    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.redeemTicket(
        parsedLookup,
        admitCount,
        expectedEventId,
        allowBalanceOverride
      );
    }

    const accessCode = authService.getAnyStoredAccessCode();
    const actor = authService.getCurrentActor();
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError(
        'Staff sign-in required to admit guests.',
        'ACCESS_CODE_REQUIRED'
      );
    }

    const res = await invokeEdgeFunction<RedeemTicketResult & EdgeErrorPayload>(
      'redeem-ticket',
      {
        lookup: parsedLookup,
        admit_count: admitCount,
        ...(expectedEventId ? { expected_event_id: expectedEventId } : {}),
        ...(allowBalanceOverride ? { allow_balance_override: true } : {}),
      },
      accessCode
    );

    if (res.status === 401 || res.status === 403) {
      if (res.status === 401) authService.clearAccessCode('gate_scanner');
      throw new AccessUnauthorizedError(
        res.data?.error || res.data?.message || 'Unauthorized to redeem ticket.',
        res.data?.code || 'INVALID_ACCESS_CODE'
      );
    }

    if (res.status === 400 || res.status === 404 || res.status === 409) {
      if (res.data && typeof res.data.success === 'boolean') {
        return res.data;
      }
      return {
        success: false,
        code: res.data?.code || 'INVALID_QUANTITY',
        message: res.data?.error || res.data?.message || 'Unable to admit guests.',
      };
    }

    if (!res.ok) {
      throw new Error(
        res.data?.error || res.data?.message || `Entry redemption failed (HTTP ${res.status}).`
      );
    }

    emitDemoDataUpdated();
    return res.data;
  },

  async reverseCheckin(input: {
    booking_id: string;
    reverse_count: number;
    reason: string;
    entry_log_id?: string | null;
  }): Promise<{ success: boolean; booking: Booking; reversal: EntryReversal }> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.reverseCheckin(input);
    }

    const actor = authService.getCurrentActor();
    const accessCode = authService.getStoredAccessCode('front_office');
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError('Admin or Manager sign-in required.', 'AUTH_REQUIRED');
    }
    if (actor && !ROLE_PERMISSIONS.canManageBookings(actor.role)) {
      throw new AccessUnauthorizedError(
        'Only Admin or Manager can reverse check-ins.',
        'FORBIDDEN_ROLE'
      );
    }

    const res = await invokeEdgeFunction<{
      success?: boolean;
      booking?: Booking;
      reversal?: EntryReversal;
      error?: string;
      code?: string;
    }>('reverse-checkin', { ...input }, accessCode);

    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unauthorized to reverse check-in.',
        res.data?.code || 'FORBIDDEN'
      );
    }

    if (!res.ok || !res.data?.booking || !res.data?.reversal) {
      throw new Error(res.data?.error || `Check-in reversal failed (HTTP ${res.status}).`);
    }

    emitDemoDataUpdated();
    return {
      success: true,
      booking: res.data.booking,
      reversal: res.data.reversal,
    };
  },

  async checkoutGuests(input: {
    booking_id: string;
    checkout_count: number;
    notes?: string;
  }): Promise<{ success: boolean; booking: Booking; checkout: GuestCheckout }> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.checkoutGuests(input);
    }

    const actor = authService.getCurrentActor();
    const accessCode = authService.getAnyStoredAccessCode();
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError('Staff sign-in required.', 'AUTH_REQUIRED');
    }

    const res = await invokeEdgeFunction<{
      success?: boolean;
      booking?: Booking;
      checkout?: GuestCheckout;
      error?: string;
      code?: string;
    }>('guest-checkout', { ...input }, accessCode);

    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unauthorized for guest checkout.',
        res.data?.code || 'FORBIDDEN'
      );
    }

    if (!res.ok || !res.data?.booking || !res.data?.checkout) {
      throw new Error(res.data?.error || `Guest checkout failed (HTTP ${res.status}).`);
    }

    emitDemoDataUpdated();
    return {
      success: true,
      booking: res.data.booking,
      checkout: res.data.checkout,
    };
  },
};
