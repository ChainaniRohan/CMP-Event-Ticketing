import { getSupabaseAdmin } from './supabaseAdmin.ts';
import {
  constantTimeEquals,
  hashSessionToken,
  type SharedAccessRole,
} from './accessCodeCrypto.ts';

export type StaffRole = SharedAccessRole;
export type AppUserRole = 'admin' | 'manager' | 'gate_staff';

export interface AuthenticatedActor {
  authType: 'supabase_auth' | 'access_code';
  userId: string | null;
  email: string | null;
  fullName: string;
  role: AppUserRole;
}

export function verifyRoleAccessCode(
  role: StaffRole,
  providedCode: string | null | undefined
): { ok: true } | { ok: false; status: number; code: string; message: string } {
  const envVarName =
    role === 'front_office' ? 'FRONT_OFFICE_ACCESS_CODE' : 'GATE_SCANNER_ACCESS_CODE';
  const expectedCode = Deno.env.get(envVarName)?.trim();

  if (!expectedCode) {
    return {
      ok: false,
      status: 500,
      code: 'ACCESS_CODE_NOT_CONFIGURED',
      message: `Server security configuration incomplete: ${envVarName} is not set.`,
    };
  }

  const candidate = (providedCode ?? '').trim();
  if (!candidate) {
    return {
      ok: false,
      status: 401,
      code: 'ACCESS_CODE_REQUIRED',
      message: 'Staff access code is required.',
    };
  }

  if (!constantTimeEquals(candidate, expectedCode)) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_ACCESS_CODE',
      message: 'Invalid staff access code.',
    };
  }

  return { ok: true };
}

export async function isLegacyAccessCodeAllowed(): Promise<boolean> {
  return true;
}

/**
 * Validates either an active individual staff Supabase JWT (`x-user-jwt` or Bearer JWT)
 * OR a revocable, short-lived shared-access session token (`x-staff-session`) issued by
 * verify-access after validating a salted-hash access code.
 * Shared sessions are strictly denied on endpoints specifying allowAccessCodeFallback=false
 * (such as Admin staff management and database resets).
 */
export async function authorizeStaffRequest(
  req: Request,
  allowedRoles: AppUserRole[],
  options: { allowAccessCodeFallback?: boolean } = {}
): Promise<
  | { ok: true; actor: AuthenticatedActor }
  | { ok: false; status: number; code: string; message: string }
> {
  const { allowAccessCodeFallback = true } = options;

  const userJwt =
    req.headers.get('x-user-jwt')?.trim() ||
    (() => {
      const auth = req.headers.get('authorization')?.trim() ?? '';
      if (!auth.toLowerCase().startsWith('bearer ')) return '';
      const token = auth.slice(7).trim();
      return token.split('.').length === 3 ? token : '';
    })();

  if (userJwt) {
    const supabase = getSupabaseAdmin();
    const { data: userData, error: userErr } = await supabase.auth.getUser(userJwt);

    if (userErr || !userData?.user) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_SESSION',
        message: 'Your staff session has expired. Please sign in again.',
      };
    }

    const user = userData.user;
    const { data: profile, error: profileErr } = await supabase
      .from('staff_profiles')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (profileErr) {
      return {
        ok: false,
        status: 403,
        code: 'STAFF_PROFILE_ERROR',
        message: 'Staff authorization table unavailable. Contact Admin.',
      };
    }

    if (!profile) {
      return {
        ok: false,
        status: 403,
        code: 'NO_STAFF_PROFILE',
        message: 'Your account is not registered as an active Hotel CM Park staff member.',
      };
    }

    if (!profile.is_active) {
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_DEACTIVATED',
        message: 'Your staff account has been deactivated. Contact Admin.',
      };
    }

    const role = profile.role as AppUserRole;
    if (!allowedRoles.includes(role)) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_ROLE',
        message: `Role "${role}" is not permitted to perform this operation.`,
      };
    }

    return {
      ok: true,
      actor: {
        authType: 'supabase_auth',
        userId: user.id,
        email: profile.email ?? user.email ?? null,
        fullName: profile.full_name || user.email || 'Staff Member',
        role,
      },
    };
  }

  const staffSessionToken = req.headers.get('x-staff-session')?.trim();
  if (!staffSessionToken) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Please sign in with an authorized staff account or shared access code.',
    };
  }

  const supabase = getSupabaseAdmin();
  const tokenHash = await hashSessionToken(staffSessionToken);
  const { data: session, error: sessionErr } = await supabase
    .from('shared_access_sessions')
    .select('*')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (sessionErr || !session) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_SESSION',
      message: 'Your shared access session is invalid. Please sign in again.',
    };
  }

  if (session.revoked_at) {
    return {
      ok: false,
      status: 401,
      code: 'SESSION_REVOKED',
      message: 'Your access session has been revoked or signed out. Please sign in again.',
    };
  }

  if (session.expires_at && new Date(session.expires_at).getTime() <= Date.now()) {
    return {
      ok: false,
      status: 401,
      code: 'SESSION_EXPIRED',
      message: 'Your shared access session has expired. Please re-enter the shared access code.',
    };
  }

  const { data: codeRow } = await supabase
    .from('shared_access_codes')
    .select('code_version, is_enabled, code_expires_at')
    .eq('role', session.role)
    .maybeSingle();

  if (!codeRow || !codeRow.is_enabled || codeRow.code_version !== session.code_version) {
    return {
      ok: false,
      status: 401,
      code: 'SESSION_REVOKED',
      message: 'The shared access code was rotated or disabled by Admin. Please sign in again.',
    };
  }

  if (codeRow.code_expires_at && new Date(codeRow.code_expires_at).getTime() <= Date.now()) {
    return {
      ok: false,
      status: 401,
      code: 'ACCESS_CODE_EXPIRED',
      message: 'This shared access code has expired. Ask Owner Admin to extend or remove expiry.',
    };
  }

  const appRole = session.app_role as AppUserRole;

  if (!allowAccessCodeFallback) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN_ROLE',
      message: 'Shared access sessions cannot perform Owner Admin operations.',
    };
  }

  if (!allowedRoles.includes(appRole)) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN_ROLE',
      message: `Role "${appRole}" is not permitted to perform this operation.`,
    };
  }

  const lastUsedMs = session.last_used_at ? new Date(session.last_used_at).getTime() : 0;
  if (Date.now() - lastUsedMs > 60_000) {
    await supabase
      .from('shared_access_sessions')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', session.id);
  }

  return {
    ok: true,
    actor: {
      authType: 'access_code',
      userId: null,
      email: null,
      fullName: session.role === 'front_office' ? 'Front Office Desk' : 'Gate Scanner Desk',
      role: appRole,
    },
  };
}
