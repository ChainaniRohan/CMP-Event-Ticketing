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
    const admitCount = Number(body?.admit_count);
    const expectedEventId =
      typeof body?.expected_event_id === 'string' && body.expected_event_id.trim()
        ? body.expected_event_id.trim()
        : null;
    const allowBalanceOverride = Boolean(body?.allow_balance_override);

    if (allowBalanceOverride && auth.actor.role !== 'admin' && auth.actor.role !== 'manager') {
      return jsonResponse(
        {
          success: false,
          code: 'FORBIDDEN_ROLE',
          message: 'Only Admin or Manager can override an unpaid balance admission policy.',
        },
        403
      );
    }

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
      p_expected_event_id: expectedEventId,
      p_allow_balance_override: allowBalanceOverride,
      p_staff_user_id: auth.actor.userId,
      p_staff_name: auth.actor.fullName,
      p_staff_role: auth.actor.role,
    });

    if (error) {
      console.error('redeem_cmp_ticket RPC error:', error);
      return jsonResponse({ error: error.message || 'Redemption failed.' }, 500);
    }

    if (!data?.success) {
      const status =
        data?.code === 'TICKET_NOT_FOUND'
          ? 404
          : data?.code === 'ALREADY_REDEEMED' ||
            data?.code === 'EXCEEDS_REMAINING' ||
            data?.code === 'BOOKING_CANCELLED' ||
            data?.code === 'WRONG_EVENT' ||
            data?.code === 'PAYMENT_REQUIRED'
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
