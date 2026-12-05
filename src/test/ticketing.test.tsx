import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Header } from '../components/Header';
import { BookingPage } from '../pages/BookingPage';
import { ScannerPage } from '../pages/ScannerPage';
import { bookingService } from '../services/bookingService';
import { demoRepository } from '../services/demoRepository';
import { entryService } from '../services/entryService';
import { qrService } from '../services/qrService';
import { isValidIndianMobile, normalizeIndianMobile } from '../utils/validation';
import { maskMobileNumber } from '../utils/formatters';

describe('Hotel CM Park – New Year Bash 2027 Ticketing & Entry System', () => {
  it('validates and formats Indian mobile numbers and masks properly', () => {
    expect(isValidIndianMobile('9876543210')).toBe(true);
    expect(isValidIndianMobile('+91 98765 43210')).toBe(true);
    expect(isValidIndianMobile('1234567890')).toBe(false);
    expect(isValidIndianMobile('987654321')).toBe(false);
    expect(normalizeIndianMobile('+91 98765-43210')).toBe('9876543210');
    expect(maskMobileNumber('9876543210')).toBe('98****3210');
  });

  it('Scenario 1–5 & 7: handles booking creation, QR uniqueness, partial admissions, over-admission rejection, and full redemption lock', async () => {
    // Scenario 1: Create a booking for 4 tickets and generate QR
    const booking1 = await bookingService.createBooking({
      customer_name: 'Rahul Sharma',
      mobile: '9876543210',
      total_tickets: 4,
      amount_received: 8000,
      payment_status: 'Paid',
      comments: 'VIP Terrace table',
    });

    expect(booking1.booking_id).toBe('CMP-2027-0001');
    expect(booking1.total_tickets).toBe(4);
    expect(booking1.admitted_tickets).toBe(0);
    expect(booking1.qr_token).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );

    const qrPayload = qrService.buildQRPayload(booking1);
    const qrDataUrl = await qrService.generateQRDataURL(qrPayload);
    expect(qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);

    // Scenario 7: Create a second booking and verify unique token & sequential ID
    const booking2 = await bookingService.createBooking({
      customer_name: 'Priya Verma',
      mobile: '9123456789',
      total_tickets: 2,
      amount_received: 2000,
      payment_status: 'Partial',
    });

    expect(booking2.booking_id).toBe('CMP-2027-0002');
    expect(booking2.qr_token).not.toBe(booking1.qr_token);

    // Scenario 5: Try admitting 5 guests against a booking of 4 -> reject
    const overAdmit = await entryService.redeemTicket(qrPayload, 5);
    expect(overAdmit.success).toBe(false);
    expect(overAdmit.code).toBe('EXCEEDS_REMAINING');
    expect(overAdmit.remaining_tickets).toBe(4);

    // Scenario 2: Scan QR and admit 2 guests -> remaining must become 2
    const verified1 = await entryService.verifyTicket(qrPayload);
    expect(verified1.found).toBe(true);
    expect(verified1.remaining_tickets).toBe(4);

    const firstEntry = await entryService.redeemTicket(qrPayload, 2);
    expect(firstEntry.success).toBe(true);
    expect(firstEntry.admitted_now).toBe(2);
    expect(firstEntry.remaining_tickets).toBe(2);
    expect(firstEntry.booking?.admitted_tickets).toBe(2);

    // Scenario 3: Scan same QR again and admit remaining 2 guests
    const verified2 = await entryService.verifyTicket(qrPayload);
    expect(verified2.found).toBe(true);
    expect(verified2.remaining_tickets).toBe(2);

    const secondEntry = await entryService.redeemTicket(qrPayload, 2);
    expect(secondEntry.success).toBe(true);
    expect(secondEntry.admitted_now).toBe(2);
    expect(secondEntry.remaining_tickets).toBe(0);
    expect(secondEntry.booking?.admitted_tickets).toBe(4);
    expect(secondEntry.entry_logs?.length).toBe(2);

    // Scenario 4: Scan same QR again -> reject further admissions
    const thirdEntry = await entryService.redeemTicket(qrPayload, 1);
    expect(thirdEntry.success).toBe(false);
    expect(thirdEntry.code).toBe('ALREADY_REDEEMED');
    expect(thirdEntry.message).toBe('ALL TICKETS ALREADY REDEEMED');
    expect(thirdEntry.last_entry_time).toBeTruthy();
  });

  it('Scenario 6: rejects invalid or unknown QR tokens cleanly', async () => {
    const verifyRes = await entryService.verifyTicket('non-existent-qr-token-999');
    expect(verifyRes.found).toBe(false);
    expect(verifyRes.code).toBe('TICKET_NOT_FOUND');

    const redeemRes = await entryService.redeemTicket('non-existent-qr-token-999', 1);
    expect(redeemRes.success).toBe(false);
    expect(redeemRes.code).toBe('TICKET_NOT_FOUND');
  });

  it('Scenario 8: prevents over-admission under simultaneous concurrent admission requests', async () => {
    const booking = await bookingService.createBooking({
      customer_name: 'Concurrent Group',
      mobile: '9988776655',
      total_tickets: 3,
      amount_received: 6000,
      payment_status: 'Paid',
    });

    // Fire 5 simultaneous 1-guest admission requests against 3 total tickets
    const results = await Promise.all([
      entryService.redeemTicket(booking.qr_token, 1),
      entryService.redeemTicket(booking.qr_token, 1),
      entryService.redeemTicket(booking.qr_token, 1),
      entryService.redeemTicket(booking.qr_token, 1),
      entryService.redeemTicket(booking.qr_token, 1),
    ]);

    const successes = results.filter((r) => r.success);
    const failures = results.filter((r) => !r.success);

    expect(successes).toHaveLength(3);
    expect(failures).toHaveLength(2);
    expect(failures.every((f) => f.code === 'ALREADY_REDEEMED')).toBe(true);

    const finalState = await entryService.verifyTicket(booking.booking_id);
    expect(finalState.booking?.admitted_tickets).toBe(3);
    expect(finalState.remaining_tickets).toBe(0);
  });

  it('Scenario 10: persists demo bookings and admission counts across simulated browser refresh', async () => {
    const created = await bookingService.createBooking({
      customer_name: 'Ananya Nair',
      mobile: '9898989898',
      total_tickets: 5,
      amount_received: 5000,
      payment_status: 'Partial',
    });

    await entryService.redeemTicket(created.qr_token, 2);

    // Simulate a fresh read directly from storage (as happens after browser reload)
    const persistedList = await demoRepository.listBookings();
    const persisted = persistedList.find((b) => b.booking_id === created.booking_id);

    expect(persisted).toBeDefined();
    expect(persisted?.customer_name).toBe('Ananya Nair');
    expect(persisted?.total_tickets).toBe(5);
    expect(persisted?.admitted_tickets).toBe(2);

    const verifiedAfterReload = await entryService.verifyTicket(created.qr_token);
    expect(verifiedAfterReload.remaining_tickets).toBe(3);
    expect(verifiedAfterReload.entry_logs).toHaveLength(1);
  });

  it('Scenario 9 & UI integration: renders Front Office BookingPage and Gate ScannerPage end-to-end', async () => {
    vi.spyOn(qrService, 'generateQRDataURL').mockResolvedValue('data:image/png;base64,mockqr');

    render(
      <MemoryRouter initialEntries={['/booking']}>
        <Header />
        <Routes>
          <Route path="/booking" element={<BookingPage />} />
          <Route path="/scanner" element={<ScannerPage />} />
        </Routes>
      </MemoryRouter>
    );

    // Verify Demo Mode badge & branding header
    expect(screen.getByTestId('demo-mode-badge')).toHaveTextContent('DEMO MODE');
    expect(screen.getByText('New Year Bash 2027')).toBeInTheDocument();

    // Fill Front Office Booking form
    fireEvent.change(screen.getByLabelText(/Customer Name/i), {
      target: { value: 'Vikram Singh' },
    });
    fireEvent.change(screen.getByLabelText(/Mobile Number/i), {
      target: { value: '9811223344' },
    });
    fireEvent.change(screen.getByLabelText(/Number of Tickets/i), {
      target: { value: '4' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Generate QR Ticket/i }));

    await waitFor(() => {
      expect(screen.getByTestId('digital-ticket-card')).toBeInTheDocument();
    });

    const bookingIdEl = screen.getByTestId('ticket-booking-id');
    const createdBookingId = bookingIdEl.textContent?.trim() ?? '';
    expect(createdBookingId).toBe('CMP-2027-0001');

    // Navigate to Gate Scanner interface
    fireEvent.click(screen.getByRole('link', { name: /Gate Scanner/i }));

    await waitFor(() => {
      expect(screen.getByText('Gate Entry Scanner')).toBeInTheDocument();
    });

    // Manual lookup for CMP-2027-0001
    fireEvent.change(screen.getByLabelText(/Booking ID or QR token/i), {
      target: { value: createdBookingId },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify Ticket/i }));

    await waitFor(() => {
      expect(screen.getByTestId('verified-booking-card')).toBeInTheDocument();
    });

    expect(screen.getByTestId('total-tickets-count')).toHaveTextContent('4');
    expect(screen.getByTestId('admitted-tickets-count')).toHaveTextContent('0');
    expect(screen.getByTestId('remaining-tickets-count')).toHaveTextContent('4');

    // Admit 2 guests
    fireEvent.change(screen.getByLabelText(/Guests Arriving Now/i), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: /CONFIRM ENTRY/i }));

    await waitFor(() => {
      expect(screen.getByTestId('entry-confirmation-card')).toBeInTheDocument();
    });

    expect(screen.getByText('ENTRY SUCCESSFUL')).toBeInTheDocument();
    expect(screen.getByText('2 GUESTS ADMITTED')).toBeInTheDocument();
    expect(screen.getByText('2 TICKETS REMAINING')).toBeInTheDocument();
  });
});
