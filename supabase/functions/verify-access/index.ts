import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  isLegacyAccessCodeAllowed,
  verifyRoleAccessCode,
  type StaffRole,
} from '../_shared/accessControl.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ valid: false, message: 'Method not allowed' }, 405);
  }

  try {
    const legacyAllowed = await isLegacyAccessCodeAllowed();
    if (!legacyAllowed) {
      return jsonResponse(
        {
          valid: false,
          code: 'LEGACY_CODE_DISABLED',
          message:
            'Legacy shared access codes are disabled. Please sign in with your staff email and password.',
        },
        403
      );
    }

    const body = await req.json().catch(() => ({}));
    const role = body?.role as StaffRole;
    const accessCode =
      (typeof body?.accessCode === 'string' ? body.accessCode : null) ??
      req.headers.get('x-access-code');

    if (role !== 'front_office' && role !== 'gate_scanner') {
      return jsonResponse({ valid: false, code: 'INVALID_ROLE', message: 'Invalid staff role.' }, 400);
    }

    const check = verifyRoleAccessCode(role, accessCode);
    if (!check.ok) {
      return jsonResponse({ valid: false, code: check.code, message: check.message }, check.status);
    }

    return jsonResponse({ valid: true, role }, 200);
  } catch (err) {
    console.error('verify-access error:', err);
    return jsonResponse({ valid: false, message: 'Failed to verify access code.' }, 500);
  }
});
