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

  // Strictly Admin and Manager ONLY
  const auth = await authorizeStaffRequest(req, ['admin', 'manager']);
  if (!auth.ok) {
    return jsonResponse({ error: auth.message, code: auth.code }, auth.status);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const bookingId = typeof body?.booking_id === 'string' ? body.booking_id.trim() : '';
    const reverseCount = Number(body?.reverse_count);
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    const entryLogId =
      typeof body?.entry_log_id === 'string' && body.entry_log_id.trim()
        ? body.entry_log_id.trim()
        : null;

    if (!bookingId) {
      return jsonResponse({ error: 'booking_id is required.' }, 400);
    }
    if (!Number.isInteger(reverseCount) || reverseCount < 1) {
      return jsonResponse({ error: 'Reversal count must be a positive whole number.' }, 400);
    }
    if (reason.length < 3) {
      return jsonResponse({ error: 'A mandatory reason (at least 3 characters) is required.' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc('reverse_cmp_checkin', {
      p_booking_id: bookingId,
      p_reverse_count: reverseCount,
      p_reason: reason,
      p_entry_log_id: entryLogId,
      p_staff_user_id: auth.actor.userId,
      p_staff_name: auth.actor.fullName,
      p_staff_role: auth.actor.role,
    });

    if (error) {
      return jsonResponse({ error: error.message || 'Check-in reversal failed.' }, 400);
    }

    return jsonResponse(data, 200);
  } catch (err) {
    console.error('reverse-checkin error:', err);
    return jsonResponse({ error: 'Unexpected error during check-in reversal.' }, 500);
  }
});
