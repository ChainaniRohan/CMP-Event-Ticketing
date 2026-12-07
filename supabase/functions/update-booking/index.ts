import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeStaffRequest } from '../_shared/accessControl.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
const INTERNATIONAL_E164_REGEX = /^\+[1-9]\d{7,14}$/;
const VALID_PAYMENT_STATUSES = new Set([
  'Paid',
  'Partial',
  'Pending',
  'Unpaid',
  'Partially Paid',
  'Fully Paid',
  'Discounted',
  'Refunded',
]);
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
    const bookingId = typeof body?.booking_id === 'string' ? body.booking_id.trim() : '';
    if (!bookingId) {
      return jsonResponse({ error: 'booking_id is required.' }, 400);
    }

    const mobile =
      typeof body?.mobile === 'string' ? body.mobile.replace(/\s+/g, '').trim() : undefined;
    if (
      mobile !== undefined &&
      !INDIAN_MOBILE_REGEX.test(mobile) &&
      !INTERNATIONAL_E164_REGEX.test(mobile)
    ) {
      return jsonResponse(
        { error: 'Valid 10-digit Indian mobile number or international phone (+code) is required.' },
        400
      );
    }

    const totalTickets =
      body?.total_tickets !== undefined ? Number(body.total_tickets) : undefined;
    if (totalTickets !== undefined && (!Number.isInteger(totalTickets) || totalTickets < 1)) {
      return jsonResponse({ error: 'Total tickets must be a positive integer.' }, 400);
    }

    const paymentStatus =
      typeof body?.payment_status === 'string' ? body.payment_status.trim() : undefined;
    if (paymentStatus !== undefined && !VALID_PAYMENT_STATUSES.has(paymentStatus)) {
      return jsonResponse({ error: 'Invalid payment status.' }, 400);
    }

    // Enforce V2.2 payment ledger integrity: direct cash/refund/status overwrites are blocked
    const hasDirectFinancialMutation =
      (body?.amount_received !== undefined && body?.amount_received !== null) ||
      paymentStatus !== undefined ||
      (body?.refunded_amount !== undefined && body?.refunded_amount !== null) ||
      (body?.discount_amount !== undefined && body?.discount_amount !== null);

    if (hasDirectFinancialMutation) {
      return jsonResponse(
        {
          error:
            'Direct payment, discount, refund, or payment_status modifications are not permitted on update-booking. Use settle-payment so all financial changes are recorded in payment_transactions.',
          code: 'USE_PAYMENT_LEDGER',
        },
        400
      );
    }

    const bookingStatus =
      typeof body?.booking_status === 'string' ? body.booking_status.trim() : undefined;
    if (bookingStatus !== undefined && !VALID_BOOKING_STATUSES.has(bookingStatus)) {
      return jsonResponse({ error: 'Invalid booking status.' }, 400);
    }

    const rawMeal =
      body?.meal_preference === null
        ? ''
        : typeof body?.meal_preference === 'string'
        ? body.meal_preference.trim()
        : undefined;
    if (rawMeal && !VALID_MEAL_PREFERENCES.has(rawMeal)) {
      return jsonResponse({ error: 'Invalid meal preference.' }, 400);
    }

    const cancellationReason =
      typeof body?.cancellation_reason === 'string' && body.cancellation_reason.trim()
        ? body.cancellation_reason.trim()
        : null;

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc('update_cmp_booking', {
      p_booking_id: bookingId,
      p_customer_name:
        typeof body?.customer_name === 'string' ? body.customer_name.trim() : null,
      p_mobile: mobile ?? null,
      p_total_tickets: totalTickets ?? null,
      p_amount_received: null,
      p_payment_status: null,
      p_booking_status: bookingStatus ?? null,
      p_meal_preference: rawMeal === undefined ? null : rawMeal,
      p_comments:
        body?.comments === undefined
          ? null
          : typeof body.comments === 'string'
          ? body.comments.trim()
          : '',
      p_total_amount: body?.total_amount !== undefined ? Number(body.total_amount) : null,
      p_refunded_amount: null,
      p_cancellation_reason: cancellationReason,
      p_staff_user_id: auth.actor.userId,
      p_staff_name: auth.actor.fullName,
      p_staff_role: auth.actor.role,
    });

    if (error) {
      const msg = error.message || 'Failed to update booking.';
      if (/already cancelled/i.test(msg)) {
        return jsonResponse({ error: msg, code: 'BOOKING_ALREADY_CANCELLED' }, 409);
      }
      return jsonResponse({ error: msg }, 400);
    }

    return jsonResponse({ booking: data }, 200);
  } catch (err) {
    console.error('update-booking error:', err);
    return jsonResponse({ error: 'Unexpected error while updating booking.' }, 500);
  }
});
