import { APP_CONFIG } from '../lib/config';
import { invokeEdgeFunction } from '../lib/supabaseClient';

export type StaffRole = 'front_office' | 'gate_scanner';

const ACCESS_STORAGE_PREFIX = 'cmp_nyb_2027_access_';

interface VerifyAccessResponse {
  valid?: boolean;
  code?: string;
  message?: string;
}

function getStorageKey(role: StaffRole): string {
  return `${ACCESS_STORAGE_PREFIX}${role}`;
}

export class AccessUnauthorizedError extends Error {
  readonly code: string;
  constructor(message: string, code = 'UNAUTHORIZED') {
    super(message);
    this.name = 'AccessUnauthorizedError';
    this.code = code;
  }
}

export const authService = {
  getStoredAccessCode(role: StaffRole): string | null {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      return null;
    }
    return window.sessionStorage.getItem(getStorageKey(role));
  },

  isRoleUnlocked(role: StaffRole): boolean {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return true;
    }
    const code = this.getStoredAccessCode(role);
    return Boolean(code && code.trim().length > 0);
  },

  clearAccessCode(role: StaffRole): void {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(getStorageKey(role));
    }
  },

  async verifyAndStoreAccessCode(role: StaffRole, accessCode: string): Promise<void> {
    const trimmed = accessCode.trim();
    if (!trimmed) {
      throw new AccessUnauthorizedError('Please enter the staff access code.', 'ACCESS_CODE_REQUIRED');
    }

    if (!APP_CONFIG.isSupabaseConfigured) {
      // Demo Mode never requires or stores production access codes
      return;
    }

    const res = await invokeEdgeFunction<VerifyAccessResponse>(
      'verify-access',
      { role, accessCode: trimmed },
      trimmed
    );

    if (!res.ok || !res.data?.valid) {
      throw new AccessUnauthorizedError(
        res.data?.message || 'Invalid staff access code.',
        res.data?.code || 'INVALID_ACCESS_CODE'
      );
    }

    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(getStorageKey(role), trimmed);
    }
  },
};
