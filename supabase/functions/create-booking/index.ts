import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeStaffRequest } from '../_shared/accessControl.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
const INTERNATIONAL_E164_REGEX = /^\+[1-9]\d{7,14}$/;
const VALID_PAYMENT_STATUSES = new Set(['Paid', 'Partial', 'Pending']);
const VALID_BOOKING_STATUSES = new Set(['Confirmed', 'Pending', 'Cancelled']);
const VALID_MEAL_PREFERENCES = new Set(['Veg', 'Non-Veg', 'Veg & Non-Veg']);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const auth = await authorizeStaffRequest(req, ['admin', 'manager']);
  if (!auth.ok) {
    return jsonResponse({ error: auth.message, code: auth.code }, auth.status);
  }

  try {
    const body = await req.json();
    const customerName = typeof body?.customer_name === 'string' ? body.customer_name.trim() : '';
    const mobile = typeof body?.mobile === 'string' ? body.mobile.replace(/\s+/g, '').trim() : '';
    const totalTickets = Number(body?.total_tickets);
    const amountReceived = body?.amount_received === undefined ? 0 : Number(body.amount_received);
    const discountAmount = body?.discount_amount === undefined ? 0 : Number(body.discount_amount);
    const discountReason = typeof body?.discount_reason === 'string' ? body.discount_reason.trim() : null;
    const paymentMethod = typeof body?.payment_method === 'string' ? body.payment_method.trim() : 'Cash';
    const transactionRef = typeof body?.transaction_ref === 'string' ? body.transaction_ref.trim() : null;
    const totalAmount =
      body?.total_amount !== undefined && body?.total_amount !== null && body?.total_amount !== ''
        ? Number(body.total_amount)
        : null;
    const paymentStatus = typeof body?.payment_status === 'string' ? body.payment_status.trim() : 'Pending';
    const bookingStatus = typeof body?.booking_status === 'string' ? body.booking_status.trim() : 'Confirmed';
    const comments = typeof body?.comments === 'string' ? body.comments.trim() : '';
    const rawMeal = typeof body?.meal_preference === 'string' ? body.meal_preference.trim() : '';
    const mealPreference = rawMeal && VALID_MEAL_PREFERENCES.has(rawMeal) ? rawMeal : null;
    const eventId = typeof body?.event_id === 'string' && body.event_id.trim() ? body.event_id.trim() : null;
    const sourceLeadId =
      typeof body?.source_lead_id === 'string' && body.source_lead_id.trim()
        ? body.source_lead_id.trim()
        : null;

    if (!customerName || customerName.length < 2) {
      return jsonResponse({ error: 'Customer name is required (at least 2 characters).' }, 400);
    }

    if (!INDIAN_MOBILE_REGEX.test(mobile) && !INTERNATIONAL_E164_REGEX.test(mobile)) {
      return jsonResponse(
        { error: 'Valid 10-digit Indian mobile number or international phone (+code) is required.' },
        400
      );
    }

    if (!Number.isInteger(totalTickets) || totalTickets < 1) {
      return jsonResponse({ error: 'Number of tickets must be a positive integer (minimum 1).' }, 400);
    }

    if (!Number.isFinite(amountReceived) || amountReceived < 0) {
      return jsonResponse({ error: 'Amount received must be non-negative.' }, 400);
    }

    if (!Number.isFinite(discountAmount) || discountAmount < 0) {
      return jsonResponse({ error: 'Discount amount must be non-negative.' }, 400);
    }

    if (discountAmount > 0 && (!discountReason || discountReason.length < 2)) {
      return jsonResponse({ error: 'A discount reason is required when applying a discount.' }, 400);
    }

    if (totalAmount !== null && (!Number.isFinite(totalAmount) || totalAmount < 0)) {
      return jsonResponse({ error: 'Total booking value must be non-negative.' }, 400);
    }

    if (!VALID_PAYMENT_STATUSES.has(paymentStatus)) {
      return jsonResponse({ error: 'Payment status must be Paid, Partial, or Pending.' }, 400);
    }

    if (!VALID_BOOKING_STATUSES.has(bookingStatus)) {
      return jsonResponse({ error: 'Booking status must be Confirmed, Pending, or Cancelled.' }, 400);
    }

    if (rawMeal && !mealPreference) {
      return jsonResponse({ error: 'Meal preference must be Veg, Non-Veg, or Veg & Non-Veg.' }, 400);
    }

    const supabase = getSupabaseAdmin();

    if (sourceLeadId) {
      const { data: existingLead, error: leadFetchErr } = await supabase
        .from('potential_customers')
        .select('id, converted_booking_id')
        .eq('id', sourceLeadId)
        .maybeSingle();

      if (leadFetchErr) {
        return jsonResponse({ error: leadFetchErr.message || 'Unable to verify source lead.' }, 400);
      }
      if (!existingLead) {
        return jsonResponse({ error: 'Source lead not found.' }, 404);
      }
      if (existingLead.converted_booking_id) {
        return jsonResponse(
          {
            error: `Lead is already converted to booking ${existingLead.converted_booking_id}.`,
            code: 'LEAD_ALREADY_CONVERTED',
          },
          409
        );
      }
    }

    const { data, error } = await supabase.rpc('create_cmp_booking', {
      p_customer_name: customerName,
      p_mobile: mobile,
      p_total_tickets: totalTickets,
      p_amount_received: amountReceived,
      p_payment_status: paymentStatus,
      p_comments: comments || null,
      p_meal_preference: mealPreference,
      p_event_id: eventId,
      p_booking_status: bookingStatus,
      p_total_amount: totalAmount,
      p_discount_amount: discountAmount,
      p_discount_reason: discountReason,
      p_payment_method: paymentMethod,
      p_transaction_ref: transactionRef,
      p_staff_user_id: auth.actor.userId,
      p_staff_name: auth.actor.fullName,
      p_staff_role: auth.actor.role,
    });

    if (error) {
      console.error('create_cmp_booking RPC error:', error);
      return jsonResponse({ error: error.message || 'Failed to create booking.' }, 400);
    }

    if (sourceLeadId && data?.booking_id) {
      const nowIso = new Date().toISOString();
      await supabase
        .from('potential_customers')
        .update({
          lead_status: 'Confirmed',
          converted_booking_id: data.booking_id,
          converted_at: nowIso,
          last_contacted_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', sourceLeadId)
        .is('converted_booking_id', null);

      await supabase.from('lead_call_history').insert({
        lead_id: sourceLeadId,
        call_type: 'Follow-up Note',
        call_outcome: 'Confirmed Booking',
        discussion_notes: `Converted lead to booking ${data.booking_id}.`,
        staff_user_id: auth.actor.userId,
        staff_name: auth.actor.fullName,
      });

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: auth.actor.userId,
        staff_name: auth.actor.fullName,
        staff_role: auth.actor.role,
        action: 'CONVERT_LEAD_TO_BOOKING',
        target_type: 'lead',
        target_id: sourceLeadId,
        details: { booking_id: data.booking_id },
      });
    }

    return jsonResponse({ booking: data }, 201);
  } catch (err) {
    console.error('create-booking error:', err);
    return jsonResponse({ error: 'Unexpected error while creating booking.' }, 500);
  }
});
