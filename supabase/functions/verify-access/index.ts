import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import {
  ensureAccessCodeRecord,
  generateOpaqueSessionToken,
  hashSessionToken,
  verifyHashedAccessCode,
  type SharedAccessRole,
} from '../_shared/accessCodeCrypto.ts';

const MAX_FAILED_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const LOCKOUT_DURATION_MS = 10 * 60 * 1000;

function resolveClientKey(req: Request, role: SharedAccessRole): string {
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const realIp = req.headers.get('x-real-ip')?.trim();
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  const ip = forwarded || realIp || cfIp || 'unknown';
  return `${role}:${ip.slice(0, 64)}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ valid: false, message: 'Method not allowed' }, 405);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action.trim() : 'login';
    const supabase = getSupabaseAdmin();

    // 1. Validate an active opaque shared-access session token
    if (action === 'validate') {
      const token =
        (typeof body?.sessionToken === 'string' ? body.sessionToken.trim() : '') ||
        (req.headers.get('x-staff-session')?.trim() ?? '');
      if (!token) {
        return jsonResponse(
          { valid: false, code: 'SESSION_MISSING', message: 'No active session token.' },
          401
        );
      }

      const tokenHash = await hashSessionToken(token);
      const { data: session } = await supabase
        .from('shared_access_sessions')
        .select('*')
        .eq('token_hash', tokenHash)
        .maybeSingle();

      if (!session || session.revoked_at) {
        return jsonResponse(
          {
            valid: false,
            code: 'SESSION_REVOKED',
            message: 'Session has been revoked. Please sign in again.',
          },
          401
        );
      }

      if (session.expires_at && new Date(session.expires_at).getTime() <= Date.now()) {
        return jsonResponse(
          {
            valid: false,
            code: 'SESSION_EXPIRED',
            message: 'Your shared access session has expired. Ask Owner Admin or sign in again.',
          },
          401
        );
      }

      const { data: codeRow } = await supabase
        .from('shared_access_codes')
        .select('code_version, is_enabled, code_expires_at')
        .eq('role', session.role)
        .maybeSingle();

      if (!codeRow || !codeRow.is_enabled || codeRow.code_version !== session.code_version) {
        return jsonResponse(
          {
            valid: false,
            code: 'SESSION_REVOKED',
            message: 'Access code was rotated or disabled by Admin. Please sign in again.',
          },
          401
        );
      }

      if (codeRow.code_expires_at && new Date(codeRow.code_expires_at).getTime() <= Date.now()) {
        return jsonResponse(
          {
            valid: false,
            code: 'ACCESS_CODE_EXPIRED',
            message: 'This shared access code has expired. Contact Owner Admin to renew or clear expiry.',
          },
          401
        );
      }

      return jsonResponse(
        {
          valid: true,
          role: session.role,
          app_role: session.app_role,
          expires_at: session.expires_at ?? codeRow.code_expires_at ?? null,
          actor: {
            authType: 'access_code',
            userId: null,
            email: null,
            fullName: session.role === 'front_office' ? 'Front Office Desk' : 'Gate Scanner Desk',
            role: session.app_role,
          },
        },
        200
      );
    }

    // 2. Revoke current shared-access session on Sign Out
    if (action === 'logout') {
      const token =
        (typeof body?.sessionToken === 'string' ? body.sessionToken.trim() : '') ||
        (req.headers.get('x-staff-session')?.trim() ?? '');
      if (token) {
        const tokenHash = await hashSessionToken(token);
        await supabase
          .from('shared_access_sessions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('token_hash', tokenHash)
          .is('revoked_at', null);
      }
      return jsonResponse({ valid: false, logged_out: true }, 200);
    }

    // 3. Exchange role shared access code for an expiring, revocable opaque session token
    const role = body?.role as SharedAccessRole;
    const accessCode =
      (typeof body?.accessCode === 'string' ? body.accessCode : null) ??
      req.headers.get('x-access-code');

    if (role !== 'front_office' && role !== 'gate_scanner') {
      return jsonResponse(
        { valid: false, code: 'INVALID_ROLE', message: 'Invalid staff access role.' },
        400
      );
    }

    const attemptKey = resolveClientKey(req, role);
    const { data: attemptRow } = await supabase
      .from('shared_access_attempts')
      .select('*')
      .eq('attempt_key', attemptKey)
      .maybeSingle();

    const nowMs = Date.now();
    if (attemptRow?.locked_until) {
      const lockMs = new Date(attemptRow.locked_until).getTime();
      if (lockMs > nowMs) {
        const retryAfterSec = Math.max(1, Math.ceil((lockMs - nowMs) / 1000));
        const waitMins = Math.ceil(retryAfterSec / 60);
        return jsonResponse(
          {
            valid: false,
            code: 'TOO_MANY_ATTEMPTS',
            retry_after_seconds: retryAfterSec,
            message: `Too many incorrect attempts. Try again in ${waitMins} minute${waitMins > 1 ? 's' : ''} or contact Admin.`,
          },
          429
        );
      }
    }

    const candidate = (accessCode ?? '').trim();
    if (!candidate) {
      return jsonResponse(
        { valid: false, code: 'ACCESS_CODE_REQUIRED', message: 'Please enter the access code.' },
        401
      );
    }

    const codeRow = await ensureAccessCodeRecord(supabase, role);
    if (!codeRow) {
      return jsonResponse(
        {
          valid: false,
          code: 'ACCESS_CODE_NOT_CONFIGURED',
          message: 'This shared access code has not been configured yet. Ask Owner Admin to set it in Staff Settings.',
        },
        503
      );
    }

    if (!codeRow.is_enabled) {
      return jsonResponse(
        {
          valid: false,
          code: 'ACCESS_CODE_DISABLED',
          message: 'This shared access code is currently disabled by Admin.',
        },
        403
      );
    }

    if (codeRow.code_expires_at && new Date(codeRow.code_expires_at).getTime() <= nowMs) {
      return jsonResponse(
        {
          valid: false,
          code: 'ACCESS_CODE_EXPIRED',
          message:
            'This shared access code has expired. Ask Owner Admin to extend or remove expiry.',
        },
        403
      );
    }

    const matched = await verifyHashedAccessCode(
      candidate,
      codeRow.code_salt,
      codeRow.code_hash
    );

    if (!matched) {
      const windowExpired =
        !attemptRow?.first_failed_at ||
        nowMs - new Date(attemptRow.first_failed_at).getTime() > ATTEMPT_WINDOW_MS;
      const nextCount = windowExpired ? 1 : (attemptRow?.failed_attempts ?? 0) + 1;
      const firstFailedAt = windowExpired
        ? new Date(nowMs).toISOString()
        : attemptRow.first_failed_at;
      const lockedUntil =
        nextCount >= MAX_FAILED_ATTEMPTS
          ? new Date(nowMs + LOCKOUT_DURATION_MS).toISOString()
          : null;

      await supabase.from('shared_access_attempts').upsert(
        {
          attempt_key: attemptKey,
          role,
          failed_attempts: nextCount,
          first_failed_at: firstFailedAt,
          locked_until: lockedUntil,
          updated_at: new Date(nowMs).toISOString(),
        },
        { onConflict: 'attempt_key' }
      );

      if (lockedUntil) {
        return jsonResponse(
          {
            valid: false,
            code: 'TOO_MANY_ATTEMPTS',
            retry_after_seconds: Math.ceil(LOCKOUT_DURATION_MS / 1000),
            message: 'Too many incorrect attempts. Shared login temporarily locked for 10 minutes.',
          },
          429
        );
      }

      const remainingAttempts = MAX_FAILED_ATTEMPTS - nextCount;
      return jsonResponse(
        {
          valid: false,
          code: 'INVALID_ACCESS_CODE',
          message: `Invalid access code. ${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining before temporary lockout.`,
        },
        401
      );
    }

    // Clear failed attempt tracker on successful verification
    if (attemptRow) {
      await supabase.from('shared_access_attempts').delete().eq('attempt_key', attemptKey);
    }

    const rawSessionToken = generateOpaqueSessionToken(role);
    const tokenHash = await hashSessionToken(rawSessionToken);
    // Default null = Infinite / never expires unless Owner Admin configured code_expires_at
    const expiresAt = codeRow.code_expires_at ?? null;
    const appRole = role === 'front_office' ? 'manager' : 'gate_staff';
    const fullName = role === 'front_office' ? 'Front Office Desk' : 'Gate Scanner Desk';

    const { error: insertErr } = await supabase.from('shared_access_sessions').insert({
      role,
      app_role: appRole,
      token_hash: tokenHash,
      code_version: codeRow.code_version,
      expires_at: expiresAt,
      last_used_at: new Date(nowMs).toISOString(),
    });

    if (insertErr) {
      console.error('Failed to issue shared access session:', insertErr);
      return jsonResponse(
        { valid: false, message: 'Failed to initialize staff session.' },
        500
      );
    }

    return jsonResponse(
      {
        valid: true,
        role,
        app_role: appRole,
        session_token: rawSessionToken,
        expires_at: expiresAt,
        actor: {
          authType: 'access_code',
          userId: null,
          email: null,
          fullName,
          role: appRole,
        },
      },
      200
    );
  } catch (err) {
    console.error('verify-access error:', err);
    return jsonResponse({ valid: false, message: 'Failed to verify access code.' }, 500);
  }
});
