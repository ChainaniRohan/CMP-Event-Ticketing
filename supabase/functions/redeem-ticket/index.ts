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
    const admitCount = Number(body?.admit_count);

    if (!lookup) {
      return jsonResponse(
        { success: false, code: 'INVALID_INPUT', message: 'Booking ID or QR token is required.' },
        400
      );
    }

    if (!Number.isInteger(admitCount) || admitCount < 1) {
      return jsonResponse(
        { success: false, code: 'INVALID_QUANTITY', message: 'Admission quantity must be a positive integer (minimum 1).' },
        400
      );
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc('redeem_cmp_ticket', {
      p_lookup: lookup,
      p_admit_count: admitCount,
    });

    if (error) {
      console.error('redeem_cmp_ticket RPC error:', error);
      return jsonResponse({ error: error.message || 'Redemption failed.' }, 500);
    }

    if (!data?.success) {
      const status =
        data?.code === 'TICKET_NOT_FOUND'
          ? 404
          : data?.code === 'ALREADY_REDEEMED' || data?.code === 'EXCEEDS_REMAINING'
          ? 409
          : 400;
      return jsonResponse(data, status);
    }

    return jsonResponse(data, 200);
  } catch (err) {
    console.error('redeem-ticket error:', err);
    return jsonResponse({ error: 'Unexpected error while redeeming ticket.' }, 500);
  }
});
