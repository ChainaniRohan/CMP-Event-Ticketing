import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeStaffRequest } from '../_shared/accessControl.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const auth = await authorizeStaffRequest(req, ['admin', 'manager', 'gate_staff']);
  if (!auth.ok) {
    return jsonResponse({ error: auth.message, code: auth.code }, auth.status);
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
    const expectedEventId =
      typeof body?.expected_event_id === 'string' && body.expected_event_id.trim()
        ? body.expected_event_id.trim()
        : null;

    if (!lookup) {
      return jsonResponse(
        { found: false, code: 'INVALID_INPUT', message: 'Booking ID or QR token is required.' },
        400
      );
    }

    const supabase = getSupabaseAdmin();
    let { data, error } = await supabase.rpc('verify_cmp_ticket', {
      p_lookup: lookup,
      p_expected_event_id: expectedEventId,
    });

    if (error && /verify_cmp_ticket|parameter|PGRST202/i.test(error.message ?? '')) {
      const v1Res = await supabase.rpc('verify_cmp_ticket', { p_lookup: lookup });
      data = v1Res.data;
      error = v1Res.error;
    }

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
