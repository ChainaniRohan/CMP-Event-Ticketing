import { APP_CONFIG } from '../lib/config';
import { invokeEdgeFunction, supabase } from '../lib/supabaseClient';
import type { AppUserRole, StaffActivityLog, StaffProfile } from '../types/booking';
import { demoRepository } from './demoRepository';

export type StaffRole = 'front_office' | 'gate_scanner';

export interface AuthenticatedStaffActor {
  authType: 'supabase_auth' | 'access_code' | 'demo';
  userId: string | null;
  email: string | null;
  fullName: string;
  role: AppUserRole;
}

const ACCESS_STORAGE_PREFIX = 'cmp_nyb_2027_access_';
const ACTOR_CACHE_KEY = 'cmp_nyb_2027_actor_cache';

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

export const AUTH_STATE_CHANGED_EVENT = 'cmp:auth-changed';

function emitAuthStateChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_STATE_CHANGED_EVENT));
  }
}

function getActorStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage ?? window.sessionStorage ?? null;
}

function setCachedActor(actor: AuthenticatedStaffActor | null): void {
  const storage = getActorStorage();
  if (!storage) return;
  if (!actor) {
    storage.removeItem(ACTOR_CACHE_KEY);
    window.sessionStorage?.removeItem(ACTOR_CACHE_KEY);
  } else {
    storage.setItem(ACTOR_CACHE_KEY, JSON.stringify(actor));
  }
  emitAuthStateChanged();
}

function getCachedActor(): AuthenticatedStaffActor | null {
  const storage = getActorStorage();
  if (!storage) return null;
  const raw = storage.getItem(ACTOR_CACHE_KEY) ?? window.sessionStorage?.getItem(ACTOR_CACHE_KEY) ?? null;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthenticatedStaffActor;
  } catch {
    return null;
  }
}

export const ROLE_PERMISSIONS = {
  canManageStaff: (role: AppUserRole) => role === 'admin',
  canManageEvents: (role: AppUserRole) => role === 'admin' || role === 'manager',
  canManageBookings: (role: AppUserRole) => role === 'admin' || role === 'manager',
  canManageLeads: (role: AppUserRole) => role === 'admin' || role === 'manager',
  canViewDashboardAndReports: (role: AppUserRole) => role === 'admin' || role === 'manager',
  canUseScanner: (role: AppUserRole) =>
    role === 'admin' || role === 'manager' || role === 'gate_staff',
};

export const authService = {
  getStoredAccessCode(role: StaffRole): string | null {
    if (typeof window === 'undefined') {
      return null;
    }
    try {
      const raw =
        window.localStorage?.getItem('cmp_staff_shared_session_v1') ||
        window.sessionStorage?.getItem('cmp_staff_shared_session_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        token?: string;
        role?: StaffRole;
        expiresAt?: string | null;
      };
      if (!parsed?.token || parsed.role !== role) return null;
      if (parsed.expiresAt && new Date(parsed.expiresAt).getTime() <= Date.now()) {
        return null;
      }
      return parsed.token;
    } catch {
      return null;
    }
  },

  getAnyStoredAccessCode(): string | null {
    return (
      this.getStoredAccessCode('front_office') ??
      this.getStoredAccessCode('gate_scanner')
    );
  },

  getCurrentActor(): AuthenticatedStaffActor | null {
    if (!APP_CONFIG.isSupabaseConfigured) {
      const demo = demoRepository.getActiveDemoStaff();
      return {
        authType: 'demo',
        userId: demo.user_id,
        email: demo.email,
        fullName: demo.full_name,
        role: demo.role,
      };
    }

    if (typeof window !== 'undefined') {
      try {
        const raw =
          window.localStorage?.getItem('cmp_staff_shared_session_v1') ||
          window.sessionStorage?.getItem('cmp_staff_shared_session_v1');
        if (raw) {
          const parsed = JSON.parse(raw) as {
            token?: string;
            role?: StaffRole;
            expiresAt?: string | null;
            actor?: AuthenticatedStaffActor;
          };
          const valid =
            Boolean(parsed?.token) &&
            (!parsed.expiresAt || new Date(parsed.expiresAt).getTime() > Date.now());
          if (valid && parsed.actor) {
            return parsed.actor;
          }
        }
      } catch {
        // ignore corrupt shared session JSON
      }
    }

    const cached = getCachedActor();
    if (cached && cached.authType !== 'access_code') return cached;

    if (this.getStoredAccessCode('front_office')) {
      return {
        authType: 'access_code',
        userId: null,
        email: null,
        fullName: 'Front Office Desk',
        role: 'manager',
      };
    }

    if (this.getStoredAccessCode('gate_scanner')) {
      return {
        authType: 'access_code',
        userId: null,
        email: null,
        fullName: 'Gate Scanner Desk',
        role: 'gate_staff',
      };
    }

    return null;
  },

  async resolveSessionActor(): Promise<AuthenticatedStaffActor | null> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return this.getCurrentActor();
    }

    if (supabase) {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) {
        const res = await invokeEdgeFunction<{ actor?: AuthenticatedStaffActor; error?: string }>(
          'admin-staff',
          { action: 'me' }
        );
        if (res.ok && res.data?.actor) {
          setCachedActor(res.data.actor);
          return res.data.actor;
        }
        await supabase.auth.signOut().catch(() => {});
        setCachedActor(null);
      }
    }

    const token = this.getAnyStoredAccessCode();
    if (token) {
      try {
        const res = await invokeEdgeFunction<{
          valid?: boolean;
          actor?: AuthenticatedStaffActor;
        }>('verify-access', { action: 'validate', sessionToken: token }, token);
        if (res.ok && res.data?.valid && res.data?.actor) {
          setCachedActor(res.data.actor);
          return res.data.actor;
        }
        this.clearAllAccessCodes();
        return null;
      } catch {
        // Keep current shared actor on transient network failure
      }
    }

    return this.getCurrentActor();
  },

  isRoleUnlocked(role: StaffRole): boolean {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return true;
    }
    const actor = this.getCurrentActor();
    if (actor) {
      if (role === 'front_office') {
        return ROLE_PERMISSIONS.canManageBookings(actor.role);
      }
      return ROLE_PERMISSIONS.canUseScanner(actor.role);
    }
    const code = this.getStoredAccessCode(role);
    return Boolean(code && code.trim().length > 0);
  },

  isAnyRoleUnlocked(): boolean {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return true;
    }
    return Boolean(this.getCurrentActor() || this.getAnyStoredAccessCode());
  },

  clearAccessCode(role: StaffRole): void {
    if (typeof window !== 'undefined') {
      window.sessionStorage?.removeItem(getStorageKey(role));
      for (const storage of [window.localStorage, window.sessionStorage]) {
        if (!storage) continue;
        try {
          const raw = storage.getItem('cmp_staff_shared_session_v1');
          if (raw) {
            const parsed = JSON.parse(raw) as { role?: StaffRole };
            if (parsed?.role === role) {
              storage.removeItem('cmp_staff_shared_session_v1');
              const cached = getCachedActor();
              if (cached?.authType === 'access_code') {
                setCachedActor(null);
              }
            }
          }
        } catch {
          storage.removeItem('cmp_staff_shared_session_v1');
        }
      }
    }
  },

  clearAllAccessCodes(): void {
    if (typeof window !== 'undefined') {
      window.localStorage?.removeItem('cmp_staff_shared_session_v1');
      window.sessionStorage?.removeItem('cmp_staff_shared_session_v1');
    }
    this.clearAccessCode('front_office');
    this.clearAccessCode('gate_scanner');
    setCachedActor(null);
  },

  async signOut(): Promise<void> {
    const token = this.getAnyStoredAccessCode();
    if (APP_CONFIG.isSupabaseConfigured && token) {
      await invokeEdgeFunction('verify-access', { action: 'logout', sessionToken: token }, token).catch(
        () => {}
      );
    }
    this.clearAllAccessCodes();
    if (APP_CONFIG.isSupabaseConfigured && supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
  },

  async signInWithEmail(email: string, password: string): Promise<AuthenticatedStaffActor> {
    if (!APP_CONFIG.isSupabaseConfigured || !supabase) {
      const found = demoRepository
        .getStaffList()
        .find((s) => s.email.toLowerCase() === email.trim().toLowerCase());
      if (!found) {
        throw new AccessUnauthorizedError('Demo staff email not found.', 'INVALID_CREDENTIALS');
      }
      demoRepository.setActiveDemoStaff(found.user_id);
      emitAuthStateChanged();
      return this.getCurrentActor()!;
    }

    this.clearAllAccessCodes();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error || !data?.session) {
      throw new AccessUnauthorizedError(
        error?.message || 'Invalid email or password.',
        'INVALID_CREDENTIALS'
      );
    }

    const meRes = await invokeEdgeFunction<{ actor?: AuthenticatedStaffActor; error?: string; code?: string }>(
      'admin-staff',
      { action: 'me' }
    );

    if (!meRes.ok || !meRes.data?.actor) {
      await supabase.auth.signOut().catch(() => {});
      throw new AccessUnauthorizedError(
        meRes.data?.error || 'Account is not authorized for Hotel CM Park staff access.',
        meRes.data?.code || 'NO_STAFF_PROFILE'
      );
    }

    setCachedActor(meRes.data.actor);
    return meRes.data.actor;
  },

  async getBootstrapStatus(): Promise<{ needs_bootstrap: boolean; table_ready: boolean }> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return { needs_bootstrap: false, table_ready: true };
    }
    const res = await invokeEdgeFunction<{ needs_bootstrap?: boolean; table_ready?: boolean }>(
      'admin-staff',
      { action: 'bootstrap_status' }
    );
    if (!res.ok) {
      return { needs_bootstrap: false, table_ready: false };
    }
    return {
      needs_bootstrap: Boolean(res.data?.needs_bootstrap),
      table_ready: Boolean(res.data?.table_ready),
    };
  },

  async bootstrapFirstAdmin(input: {
    email: string;
    password: string;
    full_name: string;
    setup_code: string;
  }): Promise<AuthenticatedStaffActor> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      throw new Error('Admin bootstrap is only used in Supabase Production Mode.');
    }

    const res = await invokeEdgeFunction<{ profile?: StaffProfile; error?: string; code?: string }>(
      'admin-staff',
      {
        action: 'bootstrap_admin',
        email: input.email.trim(),
        password: input.password,
        full_name: input.full_name.trim(),
        setup_code: input.setup_code.trim(),
      }
    );

    if (!res.ok || !res.data?.profile) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unable to create initial Admin account.',
        res.data?.code || 'BOOTSTRAP_FAILED'
      );
    }

    return this.signInWithEmail(input.email.trim(), input.password);
  },

  async verifyAndStoreAccessCode(role: StaffRole, accessCode: string): Promise<void> {
    const trimmed = accessCode.trim();
    if (!trimmed) {
      throw new AccessUnauthorizedError('Please enter the staff access code.', 'ACCESS_CODE_REQUIRED');
    }

    if (!APP_CONFIG.isSupabaseConfigured) {
      return;
    }

    const res = await invokeEdgeFunction<{
      valid?: boolean;
      role?: StaffRole;
      app_role?: AppUserRole;
      session_token?: string;
      expires_at?: string | null;
      actor?: AuthenticatedStaffActor;
      message?: string;
      code?: string;
    }>('verify-access', { role, accessCode: trimmed });

    if (!res.ok || !res.data?.valid || !res.data?.session_token) {
      throw new AccessUnauthorizedError(
        res.data?.message || 'Invalid staff access code.',
        res.data?.code || 'INVALID_ACCESS_CODE'
      );
    }

    const resolvedRole: AppUserRole =
      res.data.app_role ?? (role === 'front_office' ? 'manager' : 'gate_staff');
    const actor: AuthenticatedStaffActor = res.data.actor ?? {
      authType: 'access_code',
      userId: null,
      email: null,
      fullName: role === 'front_office' ? 'Front Office Desk' : 'Gate Scanner Desk',
      role: resolvedRole,
    };

    if (typeof window !== 'undefined') {
      const payload = JSON.stringify({
        token: res.data.session_token,
        role,
        appRole: resolvedRole,
        expiresAt: res.data.expires_at ?? null,
        actor,
      });
      window.localStorage?.setItem('cmp_staff_shared_session_v1', payload);
      window.sessionStorage?.removeItem('cmp_staff_shared_session_v1');
      window.sessionStorage?.removeItem(getStorageKey('front_office'));
      window.sessionStorage?.removeItem(getStorageKey('gate_scanner'));
      setCachedActor(actor);
    }
  },

  async listStaffAndActivity(): Promise<{
    staff: StaffProfile[];
    activity_logs: StaffActivityLog[];
  }> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return {
        staff: demoRepository.getStaffList(),
        activity_logs: demoRepository.getActivityLogs(),
      };
    }

    const res = await invokeEdgeFunction<{
      staff?: StaffProfile[];
      activity_logs?: StaffActivityLog[];
      error?: string;
      code?: string;
    }>('admin-staff', { action: 'list' });

    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Admin authentication required.',
        res.data?.code || 'FORBIDDEN'
      );
    }

    if (!res.ok) {
      throw new Error(res.data?.error || 'Failed to load staff directory.');
    }

    return {
      staff: res.data?.staff ?? [],
      activity_logs: res.data?.activity_logs ?? [],
    };
  },

  async createStaffMember(input: {
    email: string;
    password: string;
    full_name: string;
    role: AppUserRole;
  }): Promise<StaffProfile> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.createDemoStaff({
        email: input.email,
        full_name: input.full_name,
        role: input.role,
      });
    }

    const res = await invokeEdgeFunction<{ staff_member?: StaffProfile; error?: string }>(
      'admin-staff',
      {
        action: 'create',
        email: input.email.trim(),
        password: input.password,
        full_name: input.full_name.trim(),
        role: input.role,
      }
    );

    if (!res.ok || !res.data?.staff_member) {
      throw new Error(res.data?.error || 'Failed to create staff member.');
    }

    return res.data.staff_member;
  },

  async updateStaffMember(input: {
    user_id: string;
    full_name?: string;
    role?: AppUserRole;
    is_active?: boolean;
  }): Promise<StaffProfile> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.updateDemoStaff(input);
    }

    const res = await invokeEdgeFunction<{ staff_member?: StaffProfile; error?: string }>(
      'admin-staff',
      {
        action: 'update',
        ...input,
      }
    );

    if (!res.ok || !res.data?.staff_member) {
      throw new Error(res.data?.error || 'Failed to update staff member.');
    }

    return res.data.staff_member;
  },

  async deleteStaffMember(userId: string): Promise<void> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return;
    }

    const res = await invokeEdgeFunction<{ deleted?: boolean; error?: string }>('admin-staff', {
      action: 'delete',
      user_id: userId,
    });

    if (!res.ok || !res.data?.deleted) {
      throw new Error(res.data?.error || 'Failed to delete staff member.');
    }
  },

  async listSharedAccessCodes(): Promise<
    Array<{
      role: StaffRole;
      label: string;
      app_role: AppUserRole;
      is_configured: boolean;
      is_enabled: boolean;
      code_version: number;
      expires_at: string | null;
      updated_at: string | null;
      updated_by_name: string | null;
      active_sessions: number;
    }>
  > {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return [
        {
          role: 'front_office',
          label: 'Front Office Access Code',
          app_role: 'manager',
          is_configured: true,
          is_enabled: true,
          code_version: 1,
          expires_at: null,
          updated_at: null,
          updated_by_name: 'Demo Mode',
          active_sessions: 0,
        },
        {
          role: 'gate_scanner',
          label: 'Gate Scanner Access Code',
          app_role: 'gate_staff',
          is_configured: true,
          is_enabled: true,
          code_version: 1,
          expires_at: null,
          updated_at: null,
          updated_by_name: 'Demo Mode',
          active_sessions: 0,
        },
      ];
    }

    const res = await invokeEdgeFunction<{
      access_codes?: Array<{
        role: StaffRole;
        label: string;
        app_role: AppUserRole;
        is_configured: boolean;
        is_enabled: boolean;
        code_version: number;
        expires_at: string | null;
        updated_at: string | null;
        updated_by_name: string | null;
        active_sessions: number;
      }>;
      error?: string;
    }>('admin-staff', { action: 'access_codes_status' });

    if (!res.ok) {
      throw new Error(res.data?.error || 'Failed to load shared access code settings.');
    }

    return res.data?.access_codes ?? [];
  },

  async rotateSharedAccessCode(
    role: StaffRole,
    newCode: string,
    expiresAt: string | null = null
  ): Promise<{ code_version: number; revoked_sessions: number; expires_at: string | null }> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return { code_version: 1, revoked_sessions: 0, expires_at: expiresAt };
    }

    const res = await invokeEdgeFunction<{
      rotated?: boolean;
      code_version?: number;
      revoked_sessions?: number;
      expires_at?: string | null;
      error?: string;
    }>('admin-staff', {
      action: 'rotate_access_code',
      role,
      new_code: newCode.trim(),
      expires_at: expiresAt,
    });

    if (!res.ok || !res.data?.rotated) {
      throw new Error(res.data?.error || 'Failed to update shared access code.');
    }

    return {
      code_version: res.data.code_version ?? 1,
      revoked_sessions: res.data.revoked_sessions ?? 0,
      expires_at: res.data.expires_at ?? null,
    };
  },

  async setSharedAccessCodeExpiry(
    role: StaffRole,
    expiresAt: string | null
  ): Promise<{ expires_at: string | null }> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return { expires_at: expiresAt };
    }

    const res = await invokeEdgeFunction<{
      updated?: boolean;
      expires_at?: string | null;
      error?: string;
    }>('admin-staff', {
      action: 'set_access_code_expiry',
      role,
      expires_at: expiresAt,
    });

    if (!res.ok || !res.data?.updated) {
      throw new Error(res.data?.error || 'Failed to update shared access code expiry.');
    }

    return { expires_at: res.data.expires_at ?? null };
  },

  async toggleSharedAccessCode(role: StaffRole, isEnabled: boolean): Promise<void> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return;
    }

    const res = await invokeEdgeFunction<{ updated?: boolean; error?: string }>('admin-staff', {
      action: 'toggle_access_code',
      role,
      is_enabled: isEnabled,
    });

    if (!res.ok || !res.data?.updated) {
      throw new Error(res.data?.error || 'Failed to toggle access code state.');
    }
  },
};
