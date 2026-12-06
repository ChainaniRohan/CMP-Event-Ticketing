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

  // Strictly Admin and Manager ONLY — Gate Staff cannot read dashboard or financial data
  const auth = await authorizeStaffRequest(req, ['admin', 'manager']);
  if (!auth.ok) {
    return jsonResponse({ error: auth.message, code: auth.code }, auth.status);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const eventId =
      typeof body?.event_id === 'string' && body.event_id.trim() ? body.event_id.trim() : null;
    const dateFrom =
      typeof body?.date_from === 'string' && body.date_from.trim() ? body.date_from.trim() : null;
    const dateTo =
      typeof body?.date_to === 'string' && body.date_to.trim() ? body.date_to.trim() : null;

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc('get_cmp_dashboard_overview', {
      p_event_id: eventId,
      p_date_from: dateFrom,
      p_date_to: dateTo,
    });

    if (error) {
      console.error('get_cmp_dashboard_overview error:', error);
      return jsonResponse(
        { error: error.message || 'Failed to load dashboard overview.' },
        500
      );
    }

    return jsonResponse(data, 200);
  } catch (err) {
    console.error('get-dashboard error:', err);
    return jsonResponse({ error: 'Unexpected error while loading dashboard.' }, 500);
  }
});
