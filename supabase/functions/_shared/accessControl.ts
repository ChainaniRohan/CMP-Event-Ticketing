import { getSupabaseAdmin } from './supabaseAdmin.ts';

export type StaffRole = 'front_office' | 'gate_scanner';
export type AppUserRole = 'admin' | 'manager' | 'gate_staff';

export interface AuthenticatedActor {
  authType: 'supabase_auth' | 'access_code';
  userId: string | null;
  email: string | null;
  fullName: string;
  role: AppUserRole;
}

function constantTimeEquals(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  let mismatch = 0;
  for (let i = 0; i < bufA.length; i++) {
    mismatch |= bufA[i] ^ bufB[i];
  }
  return mismatch === 0;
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
  const envOverride = Deno.env.get('ALLOW_LEGACY_ACCESS_CODES')?.trim().toLowerCase();
  if (envOverride === 'true') return true;
  if (envOverride === 'false') return false;

  // Automatically disable shared access code fallback once individual staff accounts exist
  try {
    const supabase = getSupabaseAdmin();
    const { count, error } = await supabase
      .from('staff_profiles')
      .select('user_id', { count: 'exact', head: true })
      .eq('is_active', true);

    if (error) {
      // staff_profiles not migrated yet -> allow transition until Auth table is deployed
      return true;
    }

    return (count ?? 0) === 0;
  } catch {
    return false;
  }
}

/**
 * Authorizes a request via Supabase Auth user JWT (`x-user-jwt` or Bearer JWT).
 * Legacy `x-access-code` is only permitted if explicitly enabled or before any
 * staff_profiles accounts exist, and never permitted when allowAccessCodeFallback=false.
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

  const accessCode = req.headers.get('x-access-code');
  if (!allowAccessCodeFallback || !accessCode) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Please sign in with an authorized staff account.',
    };
  }

  const legacyAllowed = await isLegacyAccessCodeAllowed();
  if (!legacyAllowed) {
    return {
      ok: false,
      status: 401,
      code: 'LEGACY_CODE_DISABLED',
      message:
        'Shared access codes are disabled because individual staff accounts are active. Sign in with your staff email and password.',
    };
  }

  const foCheck = verifyRoleAccessCode('front_office', accessCode);
  if (foCheck.ok) {
    if (!allowedRoles.includes('manager') && !allowedRoles.includes('admin')) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_ROLE',
        message: 'Insufficient role privileges.',
      };
    }
    return {
      ok: true,
      actor: {
        authType: 'access_code',
        userId: null,
        email: null,
        fullName: 'Front Office Staff (Transition)',
        role: 'manager',
      },
    };
  }

  const gsCheck = verifyRoleAccessCode('gate_scanner', accessCode);
  if (gsCheck.ok) {
    if (!allowedRoles.includes('gate_staff')) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_ROLE',
        message: 'Gate Scanner access code cannot perform administrative operations.',
      };
    }
    return {
      ok: true,
      actor: {
        authType: 'access_code',
        userId: null,
        email: null,
        fullName: 'Gate Staff (Transition)',
        role: 'gate_staff',
      },
    };
  }

  return {
    ok: false,
    status: 401,
    code: 'AUTH_REQUIRED',
    message: 'Valid staff sign-in is required.',
  };
}
