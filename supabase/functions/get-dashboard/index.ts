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

    // Additive Potential Customers metrics (tolerates missing table cleanly if 0008 not applied yet)
    let leadMetrics: Record<string, unknown> | null = null;
    try {
      const { data: leadsData, error: leadsErr } = await supabase
        .from('potential_customers')
        .select('id, lead_status, next_follow_up_at, assigned_staff_name, converted_booking_id');

      if (!leadsErr && Array.isArray(leadsData)) {
        const IST_OFFSET_MS = 330 * 60 * 1000;
        const nowIst = new Date(Date.now() + IST_OFFSET_MS);
        const startToday =
          Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()) - IST_OFFSET_MS;
        const endToday = startToday + 86_400_000 - 1;
        const closedStatuses = new Set(['Confirmed', 'Not Interested', 'Lost']);

        let hotLeads = 0;
        let confirmedLeads = 0;
        let dueToday = 0;
        let overdue = 0;
        const byStaff = new Map<string, { staff_name: string; total: number; confirmed: number }>();

        for (const lead of leadsData) {
          if (lead.lead_status === 'Hot Lead') hotLeads += 1;
          if (lead.lead_status === 'Confirmed' || Boolean(lead.converted_booking_id)) {
            confirmedLeads += 1;
          }
          if (lead.next_follow_up_at && !closedStatuses.has(lead.lead_status)) {
            const ts = new Date(lead.next_follow_up_at).getTime();
            if (!Number.isNaN(ts)) {
              if (ts < startToday) overdue += 1;
              else if (ts <= endToday) dueToday += 1;
            }
          }
          const sName = lead.assigned_staff_name || 'Unassigned';
          const bucket = byStaff.get(sName) ?? { staff_name: sName, total: 0, confirmed: 0 };
          bucket.total += 1;
          if (lead.lead_status === 'Confirmed' || Boolean(lead.converted_booking_id)) {
            bucket.confirmed += 1;
          }
          byStaff.set(sName, bucket);
        }

        const totalLeads = leadsData.length;
        leadMetrics = {
          total_leads: totalLeads,
          hot_leads: hotLeads,
          confirmed_leads: confirmedLeads,
          due_today: dueToday,
          overdue,
          conversion_rate: totalLeads > 0 ? Math.round((confirmedLeads / totalLeads) * 1000) / 10 : 0,
          staff_stats: Array.from(byStaff.values()).sort((a, b) => b.confirmed - a.confirmed || b.total - a.total),
        };
      }
    } catch {
      leadMetrics = null;
    }

    return jsonResponse({ ...(data as Record<string, unknown>), lead_metrics: leadMetrics }, 200);
  } catch (err) {
    console.error('get-dashboard error:', err);
    return jsonResponse({ error: 'Unexpected error while loading dashboard.' }, 500);
  }
});
