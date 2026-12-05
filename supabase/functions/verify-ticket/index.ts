import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { verifyRoleAccessCode } from '../_shared/accessControl.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const accessCheck = verifyRoleAccessCode('gate_scanner', req.headers.get('x-access-code'));
  if (!accessCheck.ok) {
    return jsonResponse(
      { error: accessCheck.message, code: accessCheck.code },
      accessCheck.status
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const lookup = typeof body?.lookup === 'string'
      ? body.lookup.trim()
      : typeof body?.qr_token === 'string'
      ? body.qr_token.trim()
      : typeof body?.booking_id === 'string'
      ? body.booking_id.trim()
      : '';

    if (!lookup) {
      return jsonResponse(
        { found: false, code: 'INVALID_INPUT', message: 'Booking ID or QR token is required.' },
        400
      );
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc('verify_cmp_ticket', {
      p_lookup: lookup,
    });

    if (error) {
      console.error('verify_cmp_ticket RPC error:', error);
      return jsonResponse({ error: error.message || 'Verification failed.' }, 500);
    }

    if (!data?.found) {
      return jsonResponse(data, 404);
    }

    return jsonResponse(data, 200);
  } catch (err) {
    console.error('verify-ticket error:', err);
    return jsonResponse({ error: 'Unexpected error while verifying ticket.' }, 500);
  }
});
