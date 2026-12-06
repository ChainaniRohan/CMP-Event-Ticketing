import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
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

import { Header } from '../components/Header';
import { BookingPage } from '../pages/BookingPage';
import { LeadsPage } from '../pages/LeadsPage';
import { StaffManagementPage } from '../pages/StaffManagementPage';
import { ROLE_PERMISSIONS } from '../services/authService';
import { bookingService } from '../services/bookingService';
import { dashboardService } from '../services/dashboardService';
import { demoRepository } from '../services/demoRepository';
import { leadService } from '../services/leadService';
import {
  buildTelHref,
  buildWhatsAppHref,
  getFollowUpBucket,
  isValidLeadPhone,
  normalizeLeadMobileKey,
  validateLeadInput,
} from '../utils/validation';

describe('Potential Customers & Lead CRM + Security Locks', () => {
  beforeEach(() => {
    demoRepository.clearAll();
    demoRepository.setActiveDemoStaff('demo-admin-1');
  });

  it('validates Indian & international phones and builds tel/WhatsApp hrefs cleanly', () => {
    expect(normalizeLeadMobileKey('+91 98765-43210')).toBe('9876543210');
    expect(normalizeLeadMobileKey('09876543210')).toBe('9876543210');
    expect(isValidLeadPhone('+44 7911 123456')).toBe(true);
    expect(isValidLeadPhone('12345')).toBe(false);

    expect(buildTelHref('9876543210')).toBe('tel:+919876543210');
    expect(buildTelHref('+44 7911 123456')).toBe('tel:+447911123456');
    expect(buildWhatsAppHref('9876543210', 'Hello CMP')).toBe(
      'https://wa.me/919876543210?text=Hello%20CMP'
    );

    const invalid = validateLeadInput({
      customer_name: 'A',
      mobile_number: '123',
      email: 'bad-email',
      source: 'Walk-in',
      interested_guests: 0,
      budget_quoted: -10,
      lead_status: 'New Lead',
    });
    expect(invalid.customer_name).toBeTruthy();
    expect(invalid.mobile_number).toBeTruthy();
    expect(invalid.email).toBeTruthy();
    expect(invalid.interested_guests).toBeTruthy();
    expect(invalid.budget_quoted).toBeTruthy();
  });

  it('classifies follow-up buckets accurately and ignores closed lead follow-ups', () => {
    const now = new Date('2026-12-10T12:00:00');
    expect(getFollowUpBucket('2026-12-09T18:00:00', 'Interested', now.getTime())).toBe('overdue');
    expect(getFollowUpBucket('2026-12-10T15:00:00', 'Hot Lead', now.getTime())).toBe('today');
    expect(getFollowUpBucket('2026-12-12T10:00:00', 'Follow-up Required', now.getTime())).toBe(
      'upcoming'
    );
    expect(getFollowUpBucket('2026-12-09T18:00:00', 'Confirmed', now.getTime())).toBe('none');
    expect(getFollowUpBucket('2026-12-09T18:00:00', 'Lost', now.getTime())).toBe('none');
  });

  it('supports lead creation, duplicate detection across leads & bookings, call logs, conversion, and survives booking cancellation', async () => {
    const existingBooking = await bookingService.createBooking({
      customer_name: 'Existing Guest',
      mobile: '9876500001',
      total_tickets: 2,
      amount_received: 4000,
      total_amount: 4000,
      payment_status: 'Paid',
    });

    const dupCreate = await leadService.createLead({
      customer_name: 'Lead Dup Check',
      mobile_number: '+91 98765-00001',
      source: 'Phone Call',
      interested_guests: 4,
      budget_quoted: 8000,
      lead_status: 'Hot Lead',
      assigned_staff_id: 'demo-manager-1',
      next_follow_up_at: new Date().toISOString(),
    });

    expect(dupCreate.duplicate_matches.existing_bookings).toHaveLength(1);
    expect(dupCreate.duplicate_matches.existing_bookings[0].booking_id).toBe(
      existingBooking.booking_id
    );

    const { lead: secondLead } = await leadService.createLead({
      customer_name: 'Conversion Prospect',
      mobile_number: '9876500099',
      source: 'WhatsApp',
      interested_guests: 3,
      budget_quoted: 6000,
      lead_status: 'Interested',
      assigned_staff_id: 'demo-manager-1',
      notes: 'Requested poolside table',
    });

    const callRes = await leadService.logCallInteraction({
      lead_id: secondLead.id,
      call_type: 'Outbound Call',
      call_outcome: 'Answered - Interested',
      discussion_notes: 'Confirmed menu preference',
      next_lead_status: 'Hot Lead',
    });

    expect(callRes.lead.lead_status).toBe('Hot Lead');
    expect(callRes.lead.last_contacted_at).toBeTruthy();

    // Failed validation on booking must NOT prematurely mark lead as Confirmed
    await expect(
      bookingService.createBooking({
        customer_name: '',
        mobile: '9876500099',
        total_tickets: 3,
        amount_received: 6000,
        payment_status: 'Paid',
        source_lead_id: secondLead.id,
      })
    ).rejects.toThrow();
    const stillHot = await leadService.getLeadDetails(secondLead.id);
    expect(stillHot.lead.lead_status).toBe('Hot Lead');
    expect(stillHot.lead.converted_booking_id).toBeNull();

    // Successful booking marks lead Confirmed and stores converted_booking_id
    const converted = await bookingService.createBooking({
      customer_name: secondLead.customer_name,
      mobile: secondLead.mobile_number,
      total_tickets: secondLead.interested_guests,
      amount_received: 6000,
      total_amount: 6000,
      payment_status: 'Paid',
      source_lead_id: secondLead.id,
    });

    const detailsAfter = await leadService.getLeadDetails(secondLead.id);
    expect(detailsAfter.lead.lead_status).toBe('Confirmed');
    expect(detailsAfter.lead.converted_booking_id).toBe(converted.booking_id);
    expect(detailsAfter.call_history.length).toBeGreaterThanOrEqual(2);

    // Duplicate conversion attempt on the same lead must be blocked
    await expect(
      bookingService.createBooking({
        customer_name: secondLead.customer_name,
        mobile: secondLead.mobile_number,
        total_tickets: 1,
        amount_received: 2000,
        total_amount: 2000,
        payment_status: 'Paid',
        source_lead_id: secondLead.id,
      })
    ).rejects.toThrow(/already converted/i);

    // Cancelling the converted booking must preserve full lead & call history
    await bookingService.updateBooking({
      booking_id: converted.booking_id,
      booking_status: 'Cancelled',
    });
    const afterCancel = await leadService.getLeadDetails(secondLead.id);
    expect(afterCancel.lead.converted_booking_id).toBe(converted.booking_id);
    expect(afterCancel.call_history.length).toBeGreaterThanOrEqual(2);

    const overview = await dashboardService.getDashboardOverview();
    expect(overview.lead_metrics?.total_leads).toBe(2);
    expect(overview.lead_metrics?.confirmed_leads).toBe(1);
    expect(overview.lead_metrics?.conversion_rate).toBe(50);
  });

  it('enforces Gate Staff restrictions on Leads and removes Admin creation from Staff Management UI', async () => {
    expect(ROLE_PERMISSIONS.canManageLeads('admin')).toBe(true);
    expect(ROLE_PERMISSIONS.canManageLeads('manager')).toBe(true);
    expect(ROLE_PERMISSIONS.canManageLeads('gate_staff')).toBe(false);

    demoRepository.setActiveDemoStaff('demo-gate-1');
    render(
      <MemoryRouter initialEntries={['/leads']}>
        <Header />
        <Routes>
          <Route path="/leads" element={<LeadsPage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText(/Potential Customers Restricted/i)).toBeInTheDocument();
    expect(screen.queryByText(/Potential Customers/i, { selector: 'nav a span' })).not.toBeInTheDocument();
    cleanup();

    demoRepository.setActiveDemoStaff('demo-admin-1');
    render(
      <MemoryRouter>
        <StaffManagementPage />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText(/Registered Staff/i)).toBeInTheDocument());
    expect(screen.queryByRole('option', { name: /Admin \/ Owner \(Full Access\)/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /^Admin$/i })).not.toBeInTheDocument();
  });

  it('prefills BookingForm when converting a lead via route navigation', async () => {
    const { lead } = await leadService.createLead({
      customer_name: 'Neha Kapoor',
      mobile_number: '9822001122',
      source: 'Instagram',
      interested_guests: 5,
      budget_quoted: 10000,
      lead_status: 'Hot Lead',
      notes: 'Family celebration VIP',
    });

    render(
      <MemoryRouter initialEntries={[{ pathname: '/booking', state: { convertLead: lead } }]}>
        <Routes>
          <Route path="/booking" element={<BookingPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByTestId('converting-lead-banner')).toBeInTheDocument());
    expect(screen.getByDisplayValue('Neha Kapoor')).toBeInTheDocument();
    expect(screen.getByDisplayValue('9822001122')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Generate QR Ticket/i }));
    await waitFor(() => expect(screen.getByTestId('digital-ticket-card')).toBeInTheDocument());

    const updated = await leadService.getLeadDetails(lead.id);
    expect(updated.lead.lead_status).toBe('Confirmed');
    expect(updated.lead.converted_booking_id).toMatch(/^CMP-/);
  });
});
