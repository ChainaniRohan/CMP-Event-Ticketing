import { APP_CONFIG } from '../lib/config';
import { invokeEdgeFunction } from '../lib/supabaseClient';
import type { RedeemTicketResult, VerifyTicketResult } from '../types/entry';
import { AccessUnauthorizedError, authService } from './authService';
import { demoRepository } from './demoRepository';
import { qrService } from './qrService';

interface EdgeErrorPayload {
  error?: string;
  code?: string;
  message?: string;
}

export const entryService = {
  async verifyTicket(rawLookup: string): Promise<VerifyTicketResult> {
    const parsedLookup = qrService.parseQRPayload(rawLookup);

    if (!parsedLookup) {
      return {
        found: false,
        code: 'INVALID_INPUT',
        message: 'Please scan a QR code or enter a Booking ID / QR token.',
      };
    }

    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.verifyTicket(parsedLookup);
    }

    const accessCode = authService.getStoredAccessCode('gate_scanner');
    if (!accessCode) {
      throw new AccessUnauthorizedError(
        'Gate scanner session is locked. Please enter the Gate Scanner access code.',
        'ACCESS_CODE_REQUIRED'
      );
    }

    const res = await invokeEdgeFunction<VerifyTicketResult & EdgeErrorPayload>(
      'verify-ticket',
      { lookup: parsedLookup },
      accessCode
    );

    if (res.status === 401) {
      authService.clearAccessCode('gate_scanner');
      throw new AccessUnauthorizedError(
        res.data?.error || res.data?.message || 'Invalid Gate Scanner access code.',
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

  async redeemTicket(rawLookup: string, admitCount: number): Promise<RedeemTicketResult> {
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
      return demoRepository.redeemTicket(parsedLookup, admitCount);
    }

    const accessCode = authService.getStoredAccessCode('gate_scanner');
    if (!accessCode) {
      throw new AccessUnauthorizedError(
        'Gate scanner session is locked. Please enter the Gate Scanner access code.',
        'ACCESS_CODE_REQUIRED'
      );
    }

    const res = await invokeEdgeFunction<RedeemTicketResult & EdgeErrorPayload>(
      'redeem-ticket',
      { lookup: parsedLookup, admit_count: admitCount },
      accessCode
    );

    if (res.status === 401) {
      authService.clearAccessCode('gate_scanner');
      throw new AccessUnauthorizedError(
        res.data?.error || res.data?.message || 'Invalid Gate Scanner access code.',
        res.data?.code || 'INVALID_ACCESS_CODE'
      );
    }

    // 400, 404, and 409 are structured business validation responses from redeem-ticket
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

    return res.data;
  },
};
