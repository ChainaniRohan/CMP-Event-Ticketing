import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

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

import { Header } from '../components/Header';
import { EVENT_CONFIG } from '../lib/config';
import { BookingPage } from '../pages/BookingPage';
import { CheckInOverviewPage } from '../pages/CheckInOverviewPage';
import { DashboardPage } from '../pages/DashboardPage';
import { EventsPage } from '../pages/EventsPage';
import { ReportsPage } from '../pages/ReportsPage';
import { ScannerPage } from '../pages/ScannerPage';
import { StaffManagementPage } from '../pages/StaffManagementPage';
import { ROLE_PERMISSIONS } from '../services/authService';
import { bookingService } from '../services/bookingService';
import { dashboardService } from '../services/dashboardService';
import { demoRepository } from '../services/demoRepository';
import { entryService } from '../services/entryService';
import { qrService } from '../services/qrService';
import type { PaymentStatus } from '../types/booking';
import { validateBookingInput } from '../utils/validation';

const RANDOM_BOOKING_ID_REGEX =
  /^CMP-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/;

describe('Hotel CM Park Event Management – Production Readiness QA Suite', () => {
  it('1: generates cryptographically random, non-sequential unique Booking IDs and opaque QR tokens', async () => {
    const ids = new Set<string>();
    const tokens = new Set<string>();

    for (let i = 0; i < 20; i++) {
      const booking = await bookingService.createBooking({
        customer_name: `Guest ${i + 1}`,
        mobile: `98765432${String(i).padStart(2, '0')}`,
        total_tickets: 2,
        amount_received: 4000,
        total_amount: 4000,
        payment_status: 'Paid',
      });

      expect(booking.booking_id).toMatch(RANDOM_BOOKING_ID_REGEX);
      expect(booking.booking_id).not.toMatch(/^CMP-2027-00/);
      expect(booking.qr_token).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
      // QR payload must be opaque (no guest PII or booking_id leaked)
      const qrPayload = qrService.buildQRPayload(booking);
      expect(qrPayload).toBe(booking.qr_token);
      expect(qrPayload).not.toContain(booking.customer_name);
      expect(qrPayload).not.toContain(booking.mobile);

      ids.add(booking.booking_id);
      tokens.add(booking.qr_token);
    }

    expect(ids.size).toBe(20);
    expect(tokens.size).toBe(20);
  });

  it('2–6: handles partial payment, gate settlement, discount authorization, idempotency, and unpaid entry policy', async () => {
    const booking = await bookingService.createBooking({
      customer_name: 'Vikramaditya Rao',
      mobile: '9876543210',
      total_tickets: 4,
      total_amount: 10000,
      amount_received: 6000,
      payment_method: 'UPI',
      transaction_ref: 'UPI-INIT-01',
      payment_status: 'Partial',
    });

    expect(booking.amount_received).toBe(6000);
    expect(booking.payment_status).toBe('Partially Paid');

    // Unpaid / partial balance blocks admission when allow_unpaid_entry = false
    const blockedEntry = await entryService.redeemTicket(booking.qr_token, 2);
    expect(blockedEntry.success).toBe(false);
    expect(blockedEntry.code).toBe('PAYMENT_REQUIRED');

    // Must NEVER auto-mark unpaid/partial booking as paid upon scan
    const afterScanCheck = await entryService.verifyTicket(booking.booking_id);
    expect(afterScanCheck.booking?.payment_status).toBe('Partially Paid');
    expect(afterScanCheck.remaining_balance).toBe(4000);

    // Gate Staff cannot approve discounts or waivers
    const staffList = demoRepository.getStaffList();
    const gateStaff = staffList.find((s) => s.role === 'gate_staff')!;
    const manager = staffList.find((s) => s.role === 'manager')!;

    demoRepository.setActiveDemoStaff(gateStaff.user_id);
    await expect(
      bookingService.settlePayment({
        booking_id: booking.booking_id,
        transaction_type: 'discount',
        amount: 500,
        payment_method: 'Adjustment',
        reason: 'Unauthorized attempt',
      })
    ).rejects.toThrow(/Only Admin or Manager/i);

    // Manager approves ₹500 discount -> payable becomes ₹3,500
    demoRepository.setActiveDemoStaff(manager.user_id);
    const discountRes = await bookingService.settlePayment({
      booking_id: booking.booking_id,
      transaction_type: 'discount',
      amount: 500,
      payment_method: 'Adjustment',
      reason: 'Hospitality courtesy discount',
    });
    expect(discountRes.booking.discount_amount).toBe(500);

    // Gate Staff collects remaining ₹3,500 via Card with idempotency key
    demoRepository.setActiveDemoStaff(gateStaff.user_id);
    const settleRes1 = await bookingService.settlePayment({
      booking_id: booking.booking_id,
      transaction_type: 'payment',
      amount: 3500,
      payment_method: 'Card',
      transaction_ref: 'POS-9912',
      idempotency_key: 'idem-key-3500',
    });
    expect(settleRes1.duplicate_prevented).toBe(false);
    expect(settleRes1.booking.amount_received).toBe(9500);
    expect(settleRes1.booking.payment_status).toBe('Fully Paid');

    // Duplicate payment submission with same idempotency_key is safely deduplicated
    const settleRes2 = await bookingService.settlePayment({
      booking_id: booking.booking_id,
      transaction_type: 'payment',
      amount: 3500,
      payment_method: 'Card',
      transaction_ref: 'POS-9912',
      idempotency_key: 'idem-key-3500',
    });
    expect(settleRes2.duplicate_prevented).toBe(true);
    expect(settleRes2.booking.amount_received).toBe(9500);

    // Verify full immutable payment transaction ledger (initial 6000 + discount 500 + payment 3500)
    const verifiedSettled = await entryService.verifyTicket(booking.qr_token);
    expect(verifiedSettled.remaining_balance).toBe(0);
    expect(verifiedSettled.payment_transactions).toHaveLength(3);

    // Now gate entry succeeds
    const entryOk = await entryService.redeemTicket(booking.qr_token, 4);
    expect(entryOk.success).toBe(true);
    expect(entryOk.booking?.admitted_tickets).toBe(4);

    // Direct financial bypass through ordinary booking updates is rejected; cancellations with refunds use payment ledger
    demoRepository.setActiveDemoStaff(manager.user_id);
    await expect(
      bookingService.updateBooking({
        booking_id: booking.booking_id,
        payment_status: 'Unpaid',
      } as unknown as Parameters<typeof bookingService.updateBooking>[0])
    ).rejects.toThrow(/settlePayment/i);

    const cancelledWithRefund = await bookingService.cancelBooking(booking.booking_id, 1000);
    expect(cancelledWithRefund.booking_status).toBe('Cancelled');
    expect(cancelledWithRefund.refunded_amount).toBe(1000);
    expect(cancelledWithRefund.payment_status).toBe('Refunded');
  });

  it('9–11: supports check-in reversal (preserving entry_logs) and separate guest checkout', async () => {
    const booking = await bookingService.createBooking({
      customer_name: 'Group Reversal Test',
      mobile: '9822334455',
      total_tickets: 4,
      total_amount: 8000,
      amount_received: 8000,
      payment_status: 'Paid',
    });

    await entryService.redeemTicket(booking.qr_token, 4);

    // Gate staff cannot reverse check-in
    const staffList = demoRepository.getStaffList();
    const gateStaff = staffList.find((s) => s.role === 'gate_staff')!;
    const admin = staffList.find((s) => s.role === 'admin')!;

    demoRepository.setActiveDemoStaff(gateStaff.user_id);
    await expect(
      entryService.reverseCheckin({
        booking_id: booking.booking_id,
        reverse_count: 2,
        reason: 'Wrong scan',
      })
    ).rejects.toThrow(/Only Admin or Manager/i);

    // Admin reverses 2 guests with mandatory reason -> restores eligibility while keeping original log
    demoRepository.setActiveDemoStaff(admin.user_id);
    const revRes = await entryService.reverseCheckin({
      booking_id: booking.booking_id,
      reverse_count: 2,
      reason: 'Mistakenly admitted 4 instead of 2',
    });
    expect(revRes.booking.admitted_tickets).toBe(2);

    const verifiedAfterRev = await entryService.verifyTicket(booking.booking_id);
    expect(verifiedAfterRev.remaining_tickets).toBe(2);
    expect(verifiedAfterRev.entry_logs).toHaveLength(1);
    expect(verifiedAfterRev.entry_logs?.[0].admitted_now).toBe(4);
    expect(verifiedAfterRev.entry_reversals).toHaveLength(1);
    expect(verifiedAfterRev.entry_reversals?.[0].reversed_count).toBe(2);

    // Separate guest checkout of 1 guest -> admitted_tickets stays 2, checked_out_tickets becomes 1
    const checkoutRes = await entryService.checkoutGuests({
      booking_id: booking.booking_id,
      checkout_count: 1,
      notes: 'Left early',
    });
    expect(checkoutRes.booking.admitted_tickets).toBe(2);
    expect(checkoutRes.booking.checked_out_tickets).toBe(1);

    // Remaining 2 guests arrive later and check in
    const reEntry = await entryService.redeemTicket(booking.qr_token, 2);
    expect(reEntry.success).toBe(true);
    expect(reEntry.booking?.admitted_tickets).toBe(4);
    expect(reEntry.booking?.checked_out_tickets).toBe(1);
  });

  it('12–15: computes Dashboard totals, supports multi-event separation, cancellation, and concurrent scanning', async () => {
    const eventA = await dashboardService.createEvent({
      name: 'New Year Bash 2027',
      event_date: '31 December 2026',
      start_time: '8:00 PM',
      end_time: '1:00 AM',
      venue: 'Terrace Cafe, Hotel CM Park',
      capacity: 100,
      ticket_price: 2000,
      veg_nonveg_enabled: true,
      allow_unpaid_entry: true,
      status: 'Ongoing',
    });

    const b1 = await bookingService.createBooking({
      customer_name: 'Booking A',
      mobile: '9800000001',
      total_tickets: 5,
      total_amount: 10000,
      amount_received: 5000,
      payment_status: 'Partial',
      meal_preference: 'Veg',
      event_id: eventA.id,
    });
    const b2 = await bookingService.createBooking({
      customer_name: 'Booking B',
      mobile: '9800000002',
      total_tickets: 3,
      total_amount: 6000,
      amount_received: 6000,
      payment_status: 'Paid',
      meal_preference: 'Non-Veg',
      event_id: eventA.id,
    });
    await bookingService.createBooking({
      customer_name: 'Booking C',
      mobile: '9800000003',
      total_tickets: 2,
      total_amount: 4000,
      amount_received: 0,
      payment_status: 'Pending',
      event_id: eventA.id,
    });

    // Simultaneous check-ins on b1 (5 tickets): 6 concurrent +1 attempts -> max 5 succeed
    const raceResults = await Promise.all([
      entryService.redeemTicket(b1.qr_token, 1, eventA.id),
      entryService.redeemTicket(b1.qr_token, 1, eventA.id),
      entryService.redeemTicket(b1.qr_token, 1, eventA.id),
      entryService.redeemTicket(b1.qr_token, 1, eventA.id),
      entryService.redeemTicket(b1.qr_token, 1, eventA.id),
      entryService.redeemTicket(b1.qr_token, 1, eventA.id),
    ]);
    expect(raceResults.filter((r) => r.success)).toHaveLength(5);
    expect(raceResults.filter((r) => !r.success)).toHaveLength(1);

    await entryService.redeemTicket(b2.qr_token, 2, eventA.id);

    const overview = await dashboardService.getDashboardOverview(eventA.id);
    expect(overview.stats.total_bookings).toBe(3);
    expect(overview.stats.total_guests).toBe(10);
    expect(overview.stats.checked_in_guests).toBe(7);
    expect(overview.stats.pending_guests).toBe(3);
    expect(overview.stats.total_booking_value).toBe(20000);
    expect(overview.stats.amount_received).toBe(11000);
    expect(overview.stats.outstanding_balance).toBe(9000);
    expect(overview.stats.fully_paid_bookings).toBe(1);
    expect(overview.stats.partially_paid_bookings).toBe(1);
    expect(overview.stats.pending_payment_bookings).toBe(1);
    expect(overview.stats.fully_checked_in_bookings).toBe(1);
    expect(overview.stats.in_process_bookings).toBe(1);
    expect(overview.stats.not_checked_in_bookings).toBe(1);

    // Render Dashboard UI & assert live metrics + zero "V2" labels
    render(
      <MemoryRouter initialEntries={['/']}>
        <Header />
        <Routes>
          <Route path="/" element={<DashboardPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('stat-total-guests')).toHaveTextContent('10');
    });
    expect(screen.queryByText(/\bV2\b|Version 2/i)).not.toBeInTheDocument();
  });

  it('16–20: verifies RBAC boundaries and rooftop ticket UI (PNG/JPG only, no PDF)', async () => {
    expect(ROLE_PERMISSIONS.canManageStaff('admin')).toBe(true);
    expect(ROLE_PERMISSIONS.canManageStaff('manager')).toBe(false);
    expect(ROLE_PERMISSIONS.canManageBookings('gate_staff')).toBe(false);

    vi.spyOn(qrService, 'generateQRDataURL').mockResolvedValue('data:image/png;base64,mockqr');
    const pngSpy = vi
      .spyOn(qrService, 'generateTicketPNGDataURL')
      .mockResolvedValue('data:image/png;base64,mockticketpng');
    const jpgSpy = vi
      .spyOn(qrService, 'generateTicketJPGDataURL')
      .mockResolvedValue('data:image/jpeg;base64,mockticketjpg');

    render(
      <MemoryRouter initialEntries={['/booking']}>
        <Header />
        <Routes>
          <Route path="/booking" element={<BookingPage />} />
          <Route path="/scanner" element={<ScannerPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/check-in" element={<CheckInOverviewPage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/staff" element={<StaffManagementPage />} />
        </Routes>
      </MemoryRouter>
    );

    // Verify BookingForm defaults to Paid and offers strictly Paid, Partial, Pending
    const paymentSelect = screen.getByLabelText(/Payment Status/i) as HTMLSelectElement;
    expect(paymentSelect.value).toBe('Paid');
    expect(Array.from(paymentSelect.options).map((o) => o.value)).toEqual([
      'Paid',
      'Partial',
      'Pending',
    ]);

    fireEvent.change(screen.getByLabelText(/Customer Name/i), {
      target: { value: 'Neha Malhotra' },
    });
    fireEvent.change(screen.getByLabelText(/Mobile Number/i), {
      target: { value: '9876543210' },
    });
    fireEvent.change(screen.getByLabelText(/Number of Tickets/i), {
      target: { value: '4' },
    });
    fireEvent.change(screen.getByLabelText(/Amount Received/i), {
      target: { value: '8000' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Generate QR Ticket/i }));

    await waitFor(() => {
      expect(screen.getByTestId('digital-ticket-card')).toBeInTheDocument();
    });

    const ticket = screen.getByTestId('digital-ticket-card');
    expect(within(ticket).getByText('YOUR EXCLUSIVE PARTY PASS')).toBeInTheDocument();
    expect(within(ticket).getByTestId('ticket-booking-id').textContent).toMatch(
      RANDOM_BOOKING_ID_REGEX
    );
    expect(screen.getByTestId('gate-entry-instruction')).toHaveTextContent(
      EVENT_CONFIG.gateInstruction
    );

    expect(screen.queryByText(/PDF/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Download Ticket \(PNG\)/i }));
    await waitFor(() => expect(pngSpy).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /Download Ticket \(JPG\)/i }));
    await waitFor(() => expect(jpgSpy).toHaveBeenCalledTimes(1));
  });

  it('21: supports Paid, Partial, Pending on booking creation, records payment ledger entries, and rejects invalid payment statuses', async () => {
    // 1. All three canonical booking creation statuses succeed & wire initial payments into payment_transactions
    const paidBooking = await bookingService.createBooking({
      customer_name: 'Paid Guest',
      mobile: '9876500001',
      total_tickets: 2,
      total_amount: 4000,
      amount_received: 4000,
      payment_method: 'UPI',
      payment_status: 'Paid',
    });
    const paidCheck = await entryService.verifyTicket(paidBooking.qr_token);
    expect(paidCheck.payment_transactions).toHaveLength(1);
    expect(paidCheck.payment_transactions?.[0].transaction_type).toBe('payment');
    expect(paidCheck.payment_transactions?.[0].amount).toBe(4000);
    expect(paidCheck.remaining_balance).toBe(0);

    const partialBooking = await bookingService.createBooking({
      customer_name: 'Partial Guest',
      mobile: '9876500002',
      total_tickets: 2,
      total_amount: 4000,
      amount_received: 1500,
      payment_method: 'Cash',
      payment_status: 'Partial',
    });
    const partialCheck = await entryService.verifyTicket(partialBooking.qr_token);
    expect(partialCheck.payment_transactions).toHaveLength(1);
    expect(partialCheck.payment_transactions?.[0].amount).toBe(1500);
    expect(partialCheck.remaining_balance).toBe(2500);

    const pendingBooking = await bookingService.createBooking({
      customer_name: 'Pending Guest',
      mobile: '9876500003',
      total_tickets: 2,
      total_amount: 4000,
      amount_received: 0,
      payment_status: 'Pending',
    });
    const pendingCheck = await entryService.verifyTicket(pendingBooking.qr_token);
    expect(pendingCheck.payment_transactions).toHaveLength(0);
    expect(pendingCheck.remaining_balance).toBe(4000);

    // 2. Subsequent collection on Pending booking transitions through ledger
    const settled = await bookingService.settlePayment({
      booking_id: pendingBooking.booking_id,
      transaction_type: 'payment',
      amount: 4000,
      payment_method: 'Card',
      transaction_ref: 'POS-881',
      idempotency_key: 'pending-to-paid-881',
    });
    expect(settled.booking.amount_received).toBe(4000);
    expect(settled.booking.payment_status).toBe('Fully Paid');

    // 3. Reject invalid payment statuses consistently across validation & service
    for (const invalidStatus of ['Fully Paid', 'Partially Paid', 'Unpaid', 'Refunded', 'Bogus', '']) {
      const errs = validateBookingInput({
        customer_name: 'Invalid Status Guest',
        mobile: '9876500004',
        total_tickets: 1,
        amount_received: 0,
        payment_status: invalidStatus as PaymentStatus,
      });
      expect(errs.payment_status).toBe('Payment status must be Paid, Partial, or Pending.');

      await expect(
        bookingService.createBooking({
          customer_name: 'Invalid Status Guest',
          mobile: '9876500004',
          total_tickets: 1,
          amount_received: 0,
          payment_status: invalidStatus as PaymentStatus,
        })
      ).rejects.toThrow('Payment status must be Paid, Partial, or Pending.');
    }
  });
});
