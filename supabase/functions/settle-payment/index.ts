import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeStaffRequest } from '../_shared/accessControl.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

const VALID_TYPES = new Set(['payment', 'discount', 'waiver', 'refund']);
const VALID_METHODS = new Set(['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other', 'Adjustment']);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // Strictly Admin and Manager ONLY — Gate Staff cannot modify or settle payments
  const auth = await authorizeStaffRequest(req, ['admin', 'manager']);
  if (!auth.ok) {
    return jsonResponse({ error: auth.message, code: auth.code }, auth.status);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const bookingId = typeof body?.booking_id === 'string' ? body.booking_id.trim() : '';
    const txType = typeof body?.transaction_type === 'string' ? body.transaction_type.trim() : 'payment';
    const amount = Number(body?.amount);
    const method = typeof body?.payment_method === 'string' ? body.payment_method.trim() : 'Cash';
    const txRef = typeof body?.transaction_ref === 'string' ? body.transaction_ref.trim() : null;
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : null;
    const idempotencyKey =
      typeof body?.idempotency_key === 'string' ? body.idempotency_key.trim() : null;

    if (!bookingId) {
      return jsonResponse({ error: 'booking_id is required.' }, 400);
    }
    if (!VALID_TYPES.has(txType)) {
      return jsonResponse({ error: 'Invalid transaction type.' }, 400);
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return jsonResponse({ error: 'Amount must be greater than 0.' }, 400);
    }
    if (!VALID_METHODS.has(method)) {
      return jsonResponse({ error: 'Invalid payment method.' }, 400);
    }

    if ((txType === 'discount' || txType === 'waiver' || txType === 'refund') &&
        auth.actor.role !== 'admin' && auth.actor.role !== 'manager') {
      return jsonResponse(
        {
          error: 'Only Admin or Manager can approve discounts, waivers, or refunds.',
          code: 'FORBIDDEN_ROLE',
        },
        403
      );
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc('settle_cmp_payment', {
      p_booking_id: bookingId,
      p_transaction_type: txType,
      p_amount: amount,
      p_payment_method: method,
      p_transaction_ref: txRef,
      p_reason: reason,
      p_idempotency_key: idempotencyKey,
      p_staff_user_id: auth.actor.userId,
      p_staff_name: auth.actor.fullName,
      p_staff_role: auth.actor.role,
    });

    if (error) {
      return jsonResponse({ error: error.message || 'Payment settlement failed.' }, 400);
    }

    return jsonResponse(data, 200);
  } catch (err) {
    console.error('settle-payment error:', err);
    return jsonResponse({ error: 'Unexpected error during payment settlement.' }, 500);
  }
});
