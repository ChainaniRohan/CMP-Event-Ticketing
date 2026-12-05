import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { verifyRoleAccessCode } from '../_shared/accessControl.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
const VALID_PAYMENT_STATUSES = new Set(['Paid', 'Partial', 'Pending']);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const accessCheck = verifyRoleAccessCode('front_office', req.headers.get('x-access-code'));
  if (!accessCheck.ok) {
    return jsonResponse(
      { error: accessCheck.message, code: accessCheck.code },
      accessCheck.status
    );
  }

  try {
    const body = await req.json();
    const customerName = typeof body?.customer_name === 'string' ? body.customer_name.trim() : '';
    const mobile = typeof body?.mobile === 'string' ? body.mobile.replace(/\s+/g, '').trim() : '';
    const totalTickets = Number(body?.total_tickets);
    const amountReceived = body?.amount_received === undefined ? 0 : Number(body.amount_received);
    const paymentStatus = typeof body?.payment_status === 'string' ? body.payment_status.trim() : 'Pending';
    const comments = typeof body?.comments === 'string' ? body.comments.trim() : '';

    if (!customerName || customerName.length < 2) {
      return jsonResponse({ error: 'Customer name is required (at least 2 characters).' }, 400);
    }

    if (!INDIAN_MOBILE_REGEX.test(mobile)) {
      return jsonResponse({ error: 'Valid 10-digit Indian mobile number starting with 6-9 is required.' }, 400);
    }

    if (!Number.isInteger(totalTickets) || totalTickets < 1) {
      return jsonResponse({ error: 'Number of tickets must be a positive integer (minimum 1).' }, 400);
    }

    if (!Number.isFinite(amountReceived) || amountReceived < 0) {
      return jsonResponse({ error: 'Amount received must be a non-negative number.' }, 400);
    }

    if (!VALID_PAYMENT_STATUSES.has(paymentStatus)) {
      return jsonResponse({ error: 'Payment status must be Paid, Partial, or Pending.' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc('create_cmp_booking', {
      p_customer_name: customerName,
      p_mobile: mobile,
      p_total_tickets: totalTickets,
      p_amount_received: amountReceived,
      p_payment_status: paymentStatus,
      p_comments: comments || null,
    });

    if (error) {
      console.error('create_cmp_booking RPC error:', error);
      return jsonResponse({ error: error.message || 'Failed to create booking.' }, 400);
    }

    return jsonResponse({ booking: data }, 201);
  } catch (err) {
    console.error('create-booking error:', err);
    return jsonResponse({ error: 'Unexpected error while creating booking.' }, 500);
  }
});
