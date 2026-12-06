import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/config')>();
  return {
    ...actual,
    APP_CONFIG: {
      supabaseUrl: '',
      supabasePublishableKey: '',
      isSupabaseConfigured: false,
      mode: 'demo' as const,
    },
  };
});

import { bookingService } from '../services/bookingService';
import { dashboardService } from '../services/dashboardService';
import { DEFAULT_DEMO_EVENT, demoRepository } from '../services/demoRepository';
import { entryService } from '../services/entryService';
import { leadService } from '../services/leadService';
import { resetService } from '../services/resetService';
import { getPaymentFinancials } from '../utils/formatters';

describe('Cancelled Booking Financial Accounting & Admin-Only Reset', () => {
  beforeEach(() => {
    demoRepository.clearAll();
    demoRepository.setActiveDemoStaff('demo-admin-1');
  });

  it('1–7: excludes cancelled unpaid, partial, paid, multi-tx, and checked-in bookings from active totals while tracking refund due & refund ledger', async () => {
    // Active anchor booking so active totals remain non-zero for verification
    await bookingService.createBooking({
      customer_name: 'Active Reference Guest',
      mobile: '9876543210',
      total_tickets: 2,
      total_amount: 4000,
      amount_received: 4000,
      payment_status: 'Paid',
    });

    // Case 1: Unpaid booking cancelled
    const unpaid = await bookingService.createBooking({
      customer_name: 'Unpaid Cancel Guest',
      mobile: '9876543211',
      total_tickets: 3,
      total_amount: 6000,
      amount_received: 0,
      payment_status: 'Pending',
    });
    await bookingService.cancelBooking(unpaid.booking_id, 0, 'Customer withdrew');

    // Case 2: Partially paid booking cancelled without refund yet -> tracks refund_due
    const partial = await bookingService.createBooking({
      customer_name: 'Partial Cancel Guest',
      mobile: '9876543212',
      total_tickets: 2,
      total_amount: 4000,
      amount_received: 1500,
      payment_status: 'Partial',
    });
    await bookingService.cancelBooking(partial.booking_id, 0, 'Refund pending bank transfer');

    // Case 3 & 4: Fully paid multi-tx booking with partial check-in -> cancelled then refunded later
    const multiTx = await bookingService.createBooking({
      customer_name: 'MultiTx Paid Guest',
      mobile: '9876543213',
      total_tickets: 4,
      total_amount: 8000,
      amount_received: 3000,
      payment_status: 'Partial',
    });
    await bookingService.settlePayment({
      booking_id: multiTx.booking_id,
      transaction_type: 'discount',
      amount: 1000,
      payment_method: 'Adjustment',
      reason: 'Loyalty disc',
    });
    await bookingService.settlePayment({
      booking_id: multiTx.booking_id,
      transaction_type: 'payment',
      amount: 4000,
      payment_method: 'UPI',
      transaction_ref: 'UPI-1234',
    });
    // Admit 2 guests before cancellation
    await entryService.redeemTicket(multiTx.booking_id, 2);
    // Cancel leaving refund due = 7000
    const multiCancelled = await bookingService.cancelBooking(
      multiTx.booking_id,
      0,
      'Group unable to attend'
    );
    expect(multiCancelled.cancelled_by_name).toBe('Hotel Owner (Demo)');
    expect(multiCancelled.cancellation_reason).toBe('Group unable to attend');
    expect(multiCancelled.cancelled_at).toBeTruthy();

    // Case 6: Reject new payments/discounts on cancelled booking
    await expect(
      bookingService.settlePayment({
        booking_id: multiTx.booking_id,
        transaction_type: 'payment',
        amount: 500,
        payment_method: 'Cash',
      })
    ).rejects.toThrow(/cancelled/i);

    // Case 7: Reject cancelling the same booking twice
    await expect(
      bookingService.cancelBooking(multiTx.booking_id, 0, 'Duplicate cancel attempt')
    ).rejects.toThrow(/already cancelled/i);

    let overview = await dashboardService.getDashboardOverview();
    // Active totals: ONLY 'Active Reference Guest' (2 guests, 4000 value, 4000 received, 0 outstanding)
    expect(overview.stats.total_bookings).toBe(4);
    expect(overview.stats.cancelled_bookings).toBe(3);
    expect(overview.stats.total_guests).toBe(2);
    expect(overview.stats.checked_in_guests).toBe(0);
    expect(overview.stats.total_booking_value).toBe(4000);
    expect(overview.stats.amount_received).toBe(4000);
    expect(overview.stats.outstanding_balance).toBe(0);
    expect(overview.stats.cancelled_booking_value).toBe(18000);
    expect(overview.stats.cancelled_collected).toBe(8500);
    expect(overview.stats.refunded_amount).toBe(0);
    expect(overview.stats.refund_due).toBe(8500);

    // Formatters must report 0 active balance and exact refundDue for cancelled booking
    const finCancelled = getPaymentFinancials(multiCancelled);
    expect(finCancelled.remainingBalance).toBe(0);
    expect(finCancelled.hasOutstandingBalance).toBe(false);
    expect(finCancelled.refundDue).toBe(7000);

    // Now process refund on MultiTx Paid Guest -> refund_due drops to 1500 (from Partial Cancel Guest)
    const afterRefund = await bookingService.settlePayment({
      booking_id: multiTx.booking_id,
      transaction_type: 'refund',
      amount: 7000,
      payment_method: 'UPI',
      reason: 'Full UPI refund issued',
    });
    expect(afterRefund.booking.payment_status).toBe('Refunded');
    expect(afterRefund.booking.refunded_amount).toBe(7000);

    overview = await dashboardService.getDashboardOverview();
    expect(overview.stats.amount_received).toBe(4000);
    expect(overview.stats.refunded_amount).toBe(7000);
    expect(overview.stats.refund_due).toBe(1500);
    expect(overview.stats.cancelled_collected).toBe(8500);
  });

  it('validates reset confirmation phrases, protects non-QA events, preserves staff, and cleans operational tables transactionally', async () => {
    const qaEv = await dashboardService.createEvent({
      name: 'QA - Temp Test Event',
      event_date: '29 December 2027',
      start_time: '7:00 PM',
      end_time: '11:00 PM',
      venue: 'Terrace',
      capacity: 40,
      ticket_price: 500,
      veg_nonveg_enabled: true,
      allow_unpaid_entry: false,
      status: 'Upcoming',
    });

    const b1 = await bookingService.createBooking({
      customer_name: 'Reset Test Guest',
      mobile: '9876500111',
      total_tickets: 2,
      total_amount: 1000,
      amount_received: 1000,
      payment_status: 'Paid',
      event_id: qaEv.id,
    });
    await entryService.redeemTicket(b1.booking_id, 2);
    await entryService.reverseCheckin({ booking_id: b1.booking_id, reverse_count: 1, reason: 'QA rev' });
    await entryService.checkoutGuests({ booking_id: b1.booking_id, checkout_count: 1 });
    await leadService.createLead({
      customer_name: 'Reset Lead',
      mobile_number: '9876500222',
      source: 'Walk-in',
      interested_guests: 2,
      lead_status: 'New Lead',
      event_id: DEFAULT_DEMO_EVENT.id,
    });

    const preview = await resetService.getResetPreview();
    expect(preview.counts.bookings).toBe(1);
    expect(preview.counts.payment_transactions).toBe(1);
    expect(preview.counts.entry_logs).toBe(1);
    expect(preview.counts.entry_reversals).toBe(1);
    expect(preview.counts.guest_checkouts).toBe(1);
    expect(preview.counts.potential_customers).toBe(1);
    expect(preview.counts.qa_events).toBe(1);
    expect(preview.preserved_events.some((e) => e.name === DEFAULT_DEMO_EVENT.name)).toBe(true);

    // Reject wrong confirmation phrase
    await expect(
      resetService.executeReset({
        approved_qa_event_ids: [qaEv.id],
        confirmation_phrase: 'WRONG PHRASE',
        confirmed: true,
      })
    ).rejects.toThrow(/RESET EVENT DATA/);

    // Reject deleting non-QA production event
    await expect(
      resetService.executeReset({
        approved_qa_event_ids: [DEFAULT_DEMO_EVENT.id],
        confirmation_phrase: 'RESET EVENT DATA',
        confirmed: true,
      })
    ).rejects.toThrow(/non-QA event/i);

    // Execute clean reset
    const res = await resetService.executeReset({
      approved_qa_event_ids: [qaEv.id],
      confirmation_phrase: 'RESET EVENT DATA',
      confirmed: true,
    });
    expect(res.success).toBe(true);
    expect(res.deleted.bookings).toBe(1);
    expect(res.deleted.qa_events).toBe(1);
    expect(res.preserved_event_names).toContain(DEFAULT_DEMO_EVENT.name);
    expect(res.staff_preserved).toBeGreaterThanOrEqual(3);

    // Idempotent second call reports already_clean = true
    const second = await resetService.executeReset({
      approved_qa_event_ids: [],
      confirmation_phrase: 'RESET EVENT DATA',
      confirmed: true,
    });
    expect(second.already_clean).toBe(true);
  });
});
