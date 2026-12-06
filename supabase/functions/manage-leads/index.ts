import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeStaffRequest } from '../_shared/accessControl.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

const VALID_SOURCES = new Set([
  'Walk-in',
  'Phone Call',
  'WhatsApp',
  'Instagram',
  'Referral',
  'Previous Guest',
  'Other',
]);

const VALID_STATUSES = new Set([
  'New Lead',
  'Contacted',
  'Interested',
  'Follow-up Required',
  'Hot Lead',
  'Confirmed',
  'Not Interested',
  'Lost',
]);

const VALID_CALL_TYPES = new Set([
  'Outbound Call',
  'Inbound Call',
  'WhatsApp Message',
  'Follow-up Note',
]);

const VALID_CALL_OUTCOMES = new Set([
  'Answered - Interested',
  'Answered - Call Back Later',
  'No Answer / Ringing',
  'Busy / Unavailable',
  'Wrong / Invalid Number',
  'Confirmed Booking',
  'Not Interested',
]);

function normalizeMobileKey(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();
  if (cleaned.startsWith('+91') && cleaned.length === 13 && /^[6-9]\d{9}$/.test(cleaned.slice(3))) {
    return cleaned.slice(3);
  }
  if (cleaned.startsWith('91') && cleaned.length === 12 && /^[6-9]\d{9}$/.test(cleaned.slice(2))) {
    return cleaned.slice(2);
  }
  if (cleaned.startsWith('0') && cleaned.length === 11 && /^[6-9]\d{9}$/.test(cleaned.slice(1))) {
    return cleaned.slice(1);
  }
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return digits;
  }
  return cleaned.startsWith('+') ? `+${digits}` : digits;
}

function isValidLeadPhone(raw: string): boolean {
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();
  const key = normalizeMobileKey(cleaned);
  if (/^[6-9]\d{9}$/.test(key)) return true;
  const digits = key.replace(/\D/g, '');
  // International phone support (+country code + digits, 8..15 total digits)
  return cleaned.startsWith('+') ? digits.length >= 8 && digits.length <= 15 : digits.length >= 10 && digits.length <= 15;
}

function getIstDayBoundsMs(): { startToday: number; endToday: number } {
  const IST_OFFSET_MS = 330 * 60 * 1000;
  const nowIst = new Date(Date.now() + IST_OFFSET_MS);
  const startUtcOfIstToday =
    Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()) - IST_OFFSET_MS;
  return {
    startToday: startUtcOfIstToday,
    endToday: startUtcOfIstToday + 86_400_000 - 1,
  };
}

async function findDuplicates(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  normalizedMobile: string,
  excludeLeadId?: string | null
) {
  let leadQuery = supabase
    .from('potential_customers')
    .select('id, customer_name, mobile_number, lead_status, converted_booking_id, event_id, created_at')
    .eq('normalized_mobile', normalizedMobile)
    .order('created_at', { ascending: false })
    .limit(10);

  if (excludeLeadId) {
    leadQuery = leadQuery.neq('id', excludeLeadId);
  }

  const [{ data: otherLeads }, { data: existingBookings }] = await Promise.all([
    leadQuery,
    supabase
      .from('bookings')
      .select('booking_id, customer_name, mobile, booking_status, payment_status, event_id, total_tickets, created_at')
      .eq('mobile', normalizedMobile)
      .order('created_at', { ascending: false })
      .limit(10),
  ]);

  return {
    other_leads: otherLeads ?? [],
    existing_bookings: existingBookings ?? [],
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // Strictly Admin and Manager ONLY — Gate Staff cannot view or mutate Potential Customers
  const auth = await authorizeStaffRequest(req, ['admin', 'manager'], {
    allowAccessCodeFallback: false,
  });
  if (!auth.ok) {
    return jsonResponse({ error: auth.message, code: auth.code }, auth.status);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action.trim() : 'list';
    const supabase = getSupabaseAdmin();

    if (action === 'list') {
      const [{ data: leads, error: leadsErr }, { data: staffRows }, { data: bookings }, { data: callRows }] =
        await Promise.all([
          supabase.from('potential_customers').select('*').order('created_at', { ascending: false }),
          supabase
            .from('staff_profiles')
            .select('user_id, full_name, role, is_active')
            .in('role', ['admin', 'manager'])
            .eq('is_active', true)
            .order('full_name', { ascending: true }),
          supabase
            .from('bookings')
            .select('booking_id, mobile, booking_status, customer_name')
            .order('created_at', { ascending: false }),
          supabase.from('lead_call_history').select('lead_id, created_at'),
        ]);

      if (leadsErr) {
        return jsonResponse({ error: leadsErr.message || 'Failed to load leads.' }, 500);
      }

      const callCounts: Record<string, number> = {};
      for (const c of callRows ?? []) {
        callCounts[c.lead_id] = (callCounts[c.lead_id] ?? 0) + 1;
      }

      const bookingsByMobile: Record<
        string,
        Array<{ booking_id: string; booking_status: string; customer_name: string }>
      > = {};
      const bookingById: Record<string, { booking_id: string; booking_status: string }> = {};
      for (const b of bookings ?? []) {
        bookingById[b.booking_id] = {
          booking_id: b.booking_id,
          booking_status: b.booking_status ?? 'Confirmed',
        };
        if (!bookingsByMobile[b.mobile]) bookingsByMobile[b.mobile] = [];
        bookingsByMobile[b.mobile].push({
          booking_id: b.booking_id,
          booking_status: b.booking_status ?? 'Confirmed',
          customer_name: b.customer_name,
        });
      }

      const { startToday, endToday } = getIstDayBoundsMs();
      const closedStatuses = new Set(['Confirmed', 'Not Interested', 'Lost']);
      let hotLeads = 0;
      let confirmedLeads = 0;
      let dueToday = 0;
      let overdue = 0;
      const byStaff = new Map<string, { staff_name: string; total: number; confirmed: number }>();

      for (const lead of leads ?? []) {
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

      const totalLeads = (leads ?? []).length;

      return jsonResponse(
        {
          leads: leads ?? [],
          assignable_staff: staffRows ?? [],
          call_counts: callCounts,
          bookings_by_mobile: bookingsByMobile,
          booking_status_by_id: bookingById,
          summary: {
            total_leads: totalLeads,
            hot_leads: hotLeads,
            confirmed_leads: confirmedLeads,
            due_today: dueToday,
            overdue,
            conversion_rate: totalLeads > 0 ? Math.round((confirmedLeads / totalLeads) * 1000) / 10 : 0,
            staff_stats: Array.from(byStaff.values()).sort(
              (a, b) => b.confirmed - a.confirmed || b.total - a.total
            ),
          },
        },
        200
      );
    }

    if (action === 'get') {
      const leadId = typeof body?.lead_id === 'string' ? body.lead_id.trim() : '';
      if (!leadId) return jsonResponse({ error: 'lead_id is required.' }, 400);

      const { data: lead, error: leadErr } = await supabase
        .from('potential_customers')
        .select('*')
        .eq('id', leadId)
        .maybeSingle();

      if (leadErr) return jsonResponse({ error: leadErr.message }, 400);
      if (!lead) return jsonResponse({ error: 'Lead not found.' }, 404);

      const { data: history } = await supabase
        .from('lead_call_history')
        .select('*')
        .eq('lead_id', leadId)
        .order('created_at', { ascending: false });

      const duplicateMatches = await findDuplicates(supabase, lead.normalized_mobile, lead.id);
      let convertedBooking = null;
      if (lead.converted_booking_id) {
        const { data: bk } = await supabase
          .from('bookings')
          .select('booking_id, customer_name, booking_status, payment_status, total_tickets, admitted_tickets')
          .eq('booking_id', lead.converted_booking_id)
          .maybeSingle();
        convertedBooking = bk ?? null;
      }

      return jsonResponse(
        {
          lead,
          call_history: history ?? [],
          duplicate_matches: duplicateMatches,
          converted_booking: convertedBooking,
        },
        200
      );
    }

    if (action === 'check_duplicate') {
      const rawPhone = typeof body?.mobile_number === 'string' ? body.mobile_number.trim() : '';
      const excludeLeadId =
        typeof body?.exclude_lead_id === 'string' && body.exclude_lead_id.trim()
          ? body.exclude_lead_id.trim()
          : null;
      if (!rawPhone) {
        return jsonResponse({ other_leads: [], existing_bookings: [] }, 200);
      }
      const norm = normalizeMobileKey(rawPhone);
      const duplicateMatches = await findDuplicates(supabase, norm, excludeLeadId);
      return jsonResponse(duplicateMatches, 200);
    }

    if (action === 'create' || action === 'update') {
      const isUpdate = action === 'update';
      const leadId = typeof body?.id === 'string' ? body.id.trim() : '';
      if (isUpdate && !leadId) {
        return jsonResponse({ error: 'Lead id is required for update.' }, 400);
      }

      const customerName =
        typeof body?.customer_name === 'string' ? body.customer_name.trim() : '';
      const rawMobile =
        typeof body?.mobile_number === 'string' ? body.mobile_number.trim() : '';
      const alternateMobile =
        typeof body?.alternate_mobile === 'string' && body.alternate_mobile.trim()
          ? body.alternate_mobile.trim()
          : null;
      const email =
        typeof body?.email === 'string' && body.email.trim() ? body.email.trim() : null;
      const source = typeof body?.source === 'string' ? body.source.trim() : 'Walk-in';
      const leadStatus =
        typeof body?.lead_status === 'string' ? body.lead_status.trim() : 'New Lead';
      const eventId =
        typeof body?.event_id === 'string' && body.event_id.trim() ? body.event_id.trim() : null;
      const interestedGuests =
        body?.interested_guests === undefined ? 1 : Number(body.interested_guests);
      const budgetQuoted =
        body?.budget_quoted !== undefined && body?.budget_quoted !== null && body?.budget_quoted !== ''
          ? Number(body.budget_quoted)
          : null;
      const assignedStaffId =
        typeof body?.assigned_staff_id === 'string' && body.assigned_staff_id.trim()
          ? body.assigned_staff_id.trim()
          : null;
      const nextFollowUpAt =
        typeof body?.next_follow_up_at === 'string' && body.next_follow_up_at.trim()
          ? new Date(body.next_follow_up_at).toISOString()
          : null;
      const notes =
        typeof body?.notes === 'string' && body.notes.trim() ? body.notes.trim() : null;

      if (customerName.length < 2) {
        return jsonResponse({ error: 'Customer name must be at least 2 characters.' }, 400);
      }
      if (!isValidLeadPhone(rawMobile)) {
        return jsonResponse(
          { error: 'Enter a valid 10-digit Indian mobile number or international phone (+country code).' },
          400
        );
      }
      if (!VALID_SOURCES.has(source)) {
        return jsonResponse({ error: 'Invalid lead source.' }, 400);
      }
      if (!VALID_STATUSES.has(leadStatus)) {
        return jsonResponse({ error: 'Invalid lead status.' }, 400);
      }
      if (!Number.isInteger(interestedGuests) || interestedGuests < 1 || interestedGuests > 100) {
        return jsonResponse({ error: 'Interested guest count must be between 1 and 100.' }, 400);
      }
      if (budgetQuoted !== null && (!Number.isFinite(budgetQuoted) || budgetQuoted < 0)) {
        return jsonResponse({ error: 'Quoted budget must be non-negative.' }, 400);
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse({ error: 'Enter a valid email address.' }, 400);
      }

      let assignedStaffName: string | null = null;
      if (assignedStaffId) {
        const { data: staffRow } = await supabase
          .from('staff_profiles')
          .select('full_name')
          .eq('user_id', assignedStaffId)
          .maybeSingle();
        assignedStaffName = staffRow?.full_name ?? null;
      }

      const normalizedMobile = normalizeMobileKey(rawMobile);
      const duplicateMatches = await findDuplicates(
        supabase,
        normalizedMobile,
        isUpdate ? leadId : null
      );

      const nowIso = new Date().toISOString();
      const recordPayload = {
        customer_name: customerName,
        mobile_number: rawMobile,
        normalized_mobile: normalizedMobile,
        alternate_mobile: alternateMobile,
        email,
        source,
        event_id: eventId,
        interested_guests: interestedGuests,
        budget_quoted: budgetQuoted,
        lead_status: leadStatus,
        assigned_staff_id: assignedStaffId,
        assigned_staff_name: assignedStaffName,
        next_follow_up_at: nextFollowUpAt,
        notes,
        updated_at: nowIso,
      };

      if (isUpdate) {
        const { data: updated, error: updErr } = await supabase
          .from('potential_customers')
          .update(recordPayload)
          .eq('id', leadId)
          .select('*')
          .single();

        if (updErr) {
          return jsonResponse({ error: updErr.message || 'Failed to update lead.' }, 400);
        }

        await supabase.from('staff_activity_logs').insert({
          staff_user_id: auth.actor.userId,
          staff_name: auth.actor.fullName,
          staff_role: auth.actor.role,
          action: 'UPDATE_LEAD',
          target_type: 'lead',
          target_id: leadId,
          details: { customer_name: customerName, lead_status: leadStatus },
        });

        return jsonResponse({ lead: updated, duplicate_matches: duplicateMatches }, 200);
      }

      const { data: created, error: createErr } = await supabase
        .from('potential_customers')
        .insert({
          ...recordPayload,
          created_by: auth.actor.userId,
        })
        .select('*')
        .single();

      if (createErr) {
        return jsonResponse({ error: createErr.message || 'Failed to create lead.' }, 400);
      }

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: auth.actor.userId,
        staff_name: auth.actor.fullName,
        staff_role: auth.actor.role,
        action: 'CREATE_LEAD',
        target_type: 'lead',
        target_id: created.id,
        details: { customer_name: customerName, source, lead_status: leadStatus },
      });

      return jsonResponse({ lead: created, duplicate_matches: duplicateMatches }, 201);
    }

    if (action === 'log_call') {
      const leadId = typeof body?.lead_id === 'string' ? body.lead_id.trim() : '';
      const callType = typeof body?.call_type === 'string' ? body.call_type.trim() : 'Outbound Call';
      const callOutcome = typeof body?.call_outcome === 'string' ? body.call_outcome.trim() : '';
      const discussionNotes =
        typeof body?.discussion_notes === 'string' && body.discussion_notes.trim()
          ? body.discussion_notes.trim()
          : null;
      const nextFollowUpAt =
        typeof body?.next_follow_up_at === 'string' && body.next_follow_up_at.trim()
          ? new Date(body.next_follow_up_at).toISOString()
          : null;
      const nextLeadStatus =
        typeof body?.next_lead_status === 'string' && body.next_lead_status.trim()
          ? body.next_lead_status.trim()
          : null;

      if (!leadId) return jsonResponse({ error: 'lead_id is required.' }, 400);
      if (!VALID_CALL_TYPES.has(callType)) {
        return jsonResponse({ error: 'Invalid call type.' }, 400);
      }
      if (!VALID_CALL_OUTCOMES.has(callOutcome)) {
        return jsonResponse({ error: 'Valid call outcome is required.' }, 400);
      }
      if (nextLeadStatus && !VALID_STATUSES.has(nextLeadStatus)) {
        return jsonResponse({ error: 'Invalid lead status.' }, 400);
      }

      const nowIso = new Date().toISOString();
      const { data: callEntry, error: callErr } = await supabase
        .from('lead_call_history')
        .insert({
          lead_id: leadId,
          call_type: callType,
          call_outcome: callOutcome,
          discussion_notes: discussionNotes,
          next_follow_up_at: nextFollowUpAt,
          staff_user_id: auth.actor.userId,
          staff_name: auth.actor.fullName,
        })
        .select('*')
        .single();

      if (callErr) {
        return jsonResponse({ error: callErr.message || 'Failed to log call interaction.' }, 400);
      }

      const leadPatch: Record<string, unknown> = {
        last_contacted_at: nowIso,
        updated_at: nowIso,
      };
      if (nextFollowUpAt !== null || body?.clear_follow_up === true) {
        leadPatch.next_follow_up_at = nextFollowUpAt;
      }
      if (nextLeadStatus) {
        leadPatch.lead_status = nextLeadStatus;
      }

      const { data: updatedLead } = await supabase
        .from('potential_customers')
        .update(leadPatch)
        .eq('id', leadId)
        .select('*')
        .single();

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: auth.actor.userId,
        staff_name: auth.actor.fullName,
        staff_role: auth.actor.role,
        action: 'LOG_LEAD_CALL',
        target_type: 'lead',
        target_id: leadId,
        details: { call_type: callType, call_outcome: callOutcome, next_lead_status: nextLeadStatus },
      });

      return jsonResponse({ call_entry: callEntry, lead: updatedLead }, 201);
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    console.error('manage-leads error:', err);
    return jsonResponse({ error: 'Unexpected error in lead management.' }, 500);
  }
});
