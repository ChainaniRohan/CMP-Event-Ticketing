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
    const bookingId = typeof body?.booking_id === 'string' ? body.booking_id.trim() : '';
    const checkoutCount = Number(body?.checkout_count);
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : null;

    if (!bookingId) {
      return jsonResponse({ error: 'booking_id is required.' }, 400);
    }
    if (!Number.isInteger(checkoutCount) || checkoutCount < 1) {
      return jsonResponse({ error: 'Checkout quantity must be a positive whole number.' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc('checkout_cmp_guests', {
      p_booking_id: bookingId,
      p_checkout_count: checkoutCount,
      p_notes: notes,
      p_staff_user_id: auth.actor.userId,
      p_staff_name: auth.actor.fullName,
      p_staff_role: auth.actor.role,
    });

    if (error) {
      return jsonResponse({ error: error.message || 'Guest checkout failed.' }, 400);
    }

    return jsonResponse(data, 200);
  } catch (err) {
    console.error('guest-checkout error:', err);
    return jsonResponse({ error: 'Unexpected error during guest checkout.' }, 500);
  }
});
