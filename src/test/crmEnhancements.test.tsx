import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

import { LeadsPage } from '../pages/LeadsPage';
import { bookingService } from '../services/bookingService';
import {
  pickMultipleDeviceContacts,
  type NativeContactResult,
} from '../services/contactPickerService';
import { demoRepository } from '../services/demoRepository';
import { leadService } from '../services/leadService';
import { externalNavigation, parseLeadCallActivity } from '../utils/leadActivity';

function renderLeadsPage() {
  return render(
    <MemoryRouter initialEntries={['/leads']}>
      <LeadsPage />
    </MemoryRouter>
  );
}

function setNativeContactsSelectMock(
  fn: (
    properties: Array<'name' | 'tel'>,
    options?: { multiple?: boolean }
  ) => Promise<NativeContactResult[]>
) {
  Object.defineProperty(navigator, 'contacts', {
    configurable: true,
    value: { select: fn },
  });
}

function clearNativeContactsMock() {
  Object.defineProperty(navigator, 'contacts', {
    configurable: true,
    value: undefined,
  });
}

describe('Potential Customers CRM Enhancements — Bulk Import & Automatic Activity History', () => {
  beforeEach(() => {
    demoRepository.clearAll();
    demoRepository.setActiveDemoStaff('demo-admin-1');
    clearNativeContactsMock();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    clearNativeContactsMock();
    vi.restoreAllMocks();
  });

  describe('Bulk Import Contacts', () => {
    it('supports unsupported fallback, permission denial, and graceful cancellation without mutating leads', async () => {
      // 1. Unsupported desktop browser
      renderLeadsPage();
      await waitFor(() => expect(screen.getByTestId('bulk-import-contacts-btn')).toBeInTheDocument());
      fireEvent.click(screen.getByTestId('bulk-import-contacts-btn'));

      await waitFor(() => expect(screen.getByTestId('bulk-import-notice')).toBeInTheDocument());
      expect(screen.getByTestId('bulk-import-notice')).toHaveTextContent(/not supported/i);

      // 2. Permission denied
      const deniedSelect = vi.fn().mockRejectedValue(
        Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' })
      );
      setNativeContactsSelectMock(deniedSelect);
      fireEvent.click(screen.getByTestId('bulk-import-contacts-btn'));

      await waitFor(() =>
        expect(screen.getByTestId('bulk-import-notice')).toHaveTextContent(/permission was denied/i)
      );
      expect(deniedSelect).toHaveBeenCalledWith(['name', 'tel'], { multiple: true });

      // 3. Cancellation via AbortError & empty result
      const abortSelect = vi.fn().mockRejectedValue(
        Object.assign(new Error('Aborted'), { name: 'AbortError' })
      );
      setNativeContactsSelectMock(abortSelect);
      fireEvent.click(screen.getByTestId('bulk-import-contacts-btn'));
      await waitFor(() =>
        expect(screen.getByTestId('bulk-import-notice')).toHaveTextContent(/cancelled/i)
      );

      setNativeContactsSelectMock(vi.fn().mockResolvedValue([]));
      fireEvent.click(screen.getByTestId('bulk-import-contacts-btn'));
      await waitFor(() =>
        expect(screen.getByTestId('bulk-import-notice')).toHaveTextContent(/cancelled/i)
      );

      const leadsAfter = await leadService.listLeads();
      expect(leadsAfter.leads).toHaveLength(0);
    });

    it('normalizes Indian & international numbers cleanly via pickMultipleDeviceContacts', async () => {
      const selectSpy = vi.fn().mockResolvedValue([
        { name: ['India Mobile'], tel: ['+91 98765-43210'] },
        { name: ['UK Guest'], tel: ['0044 7911 123456'] },
        { name: ['Zero Prefixed'], tel: ['09822334455'] },
        { name: ['91 Prefixed'], tel: ['919833445566'] },
      ]);
      setNativeContactsSelectMock(selectSpy);

      const outcome = await pickMultipleDeviceContacts();
      expect(selectSpy).toHaveBeenCalledWith(['name', 'tel'], { multiple: true });
      expect(outcome.status).toBe('selected');
      if (outcome.status === 'selected') {
        expect(outcome.contacts.map((c) => c.selectedPhone)).toEqual([
          '9876543210',
          '+447911123456',
          '9822334455',
          '9833445566',
        ]);
      }
    });

    it('bulk selects and imports 10 contacts and 25 contacts cleanly without creating bookings', async () => {
      // Test 10 contacts through full UI flow
      const tenContacts: NativeContactResult[] = Array.from({ length: 10 }, (_, idx) => ({
        name: [`Bulk Guest ${idx + 1}`],
        tel: [`+91 98100000${String(idx).padStart(2, '0')}`],
      }));
      setNativeContactsSelectMock(vi.fn().mockResolvedValue(tenContacts));

      renderLeadsPage();
      await waitFor(() => expect(screen.getByTestId('bulk-import-contacts-btn')).toBeInTheDocument());
      fireEvent.click(screen.getByTestId('bulk-import-contacts-btn'));

      await waitFor(() =>
        expect(screen.getByRole('dialog', { name: /Bulk Import Contacts Review/i })).toBeInTheDocument()
      );
      fireEvent.click(screen.getByTestId('confirm-bulk-import-btn'));

      await waitFor(() => expect(screen.getByTestId('bulk-import-summary')).toBeInTheDocument());
      expect(screen.getByTestId('summary-total')).toHaveTextContent('10');
      expect(screen.getByTestId('summary-imported')).toHaveTextContent('10');
      expect(screen.getByTestId('summary-skipped')).toHaveTextContent('0');
      expect(screen.getByTestId('summary-invalid')).toHaveTextContent('0');

      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.getByTestId('lead-stat-total')).toHaveTextContent('10'));

      // Now select and import 25 fresh contacts cleanly
      const twentyFiveContacts: NativeContactResult[] = Array.from({ length: 25 }, (_, idx) => ({
        name: [`VIP Group ${idx + 1}`],
        tel: [`98200000${String(idx + 10).padStart(2, '0')}`],
      }));
      setNativeContactsSelectMock(vi.fn().mockResolvedValue(twentyFiveContacts));

      fireEvent.click(screen.getByTestId('bulk-import-contacts-btn'));
      await waitFor(() =>
        expect(screen.getByRole('dialog', { name: /Bulk Import Contacts Review/i })).toBeInTheDocument()
      );
      fireEvent.click(screen.getByTestId('confirm-bulk-import-btn'));

      await waitFor(() => expect(screen.getByTestId('bulk-import-summary')).toBeInTheDocument());
      expect(screen.getByTestId('summary-total')).toHaveTextContent('25');
      expect(screen.getByTestId('summary-imported')).toHaveTextContent('25');

      const storedLeads = await leadService.listLeads();
      expect(storedLeads.leads).toHaveLength(35);
      expect(storedLeads.leads.every((l) => l.lead_status === 'New Lead')).toBe(true);
    });

    it('detects batch, CRM, and booking duplicates; handles multi-phone selection, missing name, invalid phone, and row removal', async () => {
      // Seed existing CRM lead + existing Booking
      const { lead: existingLead } = await leadService.createLead({
        customer_name: 'Existing CRM Lead',
        mobile_number: '9876511111',
        source: 'Phone Call',
        interested_guests: 4,
        lead_status: 'Hot Lead',
        notes: 'Must never be overwritten',
      });
      await bookingService.createBooking({
        customer_name: 'Existing Booking Guest',
        mobile: '9876522222',
        total_tickets: 2,
        amount_received: 5000,
        total_amount: 5000,
        payment_status: 'Paid',
      });

      setNativeContactsSelectMock(
        vi.fn().mockResolvedValue([
          // Existing CRM duplicate (+91 format)
          { name: ['CRM Override Attempt'], tel: ['+91 98765-11111'] },
          // Existing Booking duplicate (0-prefixed format)
          { name: ['Booking Override Attempt'], tel: ['09876522222'] },
          // Valid fresh Indian contact
          { name: ['Fresh Lead One'], tel: ['9876533333'] },
          // Intra-batch duplicate of Fresh Lead One
          { name: ['Fresh Lead Dup'], tel: ['+91 98765 33333'] },
          // Multi-number contact (will choose second UK number)
          { name: ['Multi Number VIP'], tel: ['9876511111', '+44 7911 123456'] },
          // Missing name contact (can leave invalid or fill via button — we leave invalid first)
          { name: [], tel: ['9876544444'] },
          // Invalid/short phone
          { name: ['Invalid Phone Guest'], tel: ['12345'] },
          // Missing phone
          { name: ['No Phone Guest'], tel: [] },
          // Contact to remove during review
          { name: ['Remove Me Contact'], tel: ['9876599999'] },
        ])
      );

      renderLeadsPage();
      await waitFor(() => expect(screen.getByTestId('bulk-import-contacts-btn')).toBeInTheDocument());
      fireEvent.click(screen.getByTestId('bulk-import-contacts-btn'));

      const dialog = await screen.findByRole('dialog', {
        name: /Bulk Import Contacts Review/i,
      });

      // Switch Multi Number VIP from duplicate Indian number to UK number +447911123456
      const multiSelect = within(dialog).getByLabelText(/Select phone number for Multi Number VIP/i);
      fireEvent.change(multiSelect, { target: { value: '+447911123456' } });

      // Remove "Remove Me Contact" cleanly
      fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Remove Me Contact' }));
      expect(within(dialog).queryByDisplayValue('Remove Me Contact')).not.toBeInTheDocument();

      // Confirm import
      fireEvent.click(within(dialog).getByTestId('confirm-bulk-import-btn'));

      await waitFor(() => expect(within(dialog).getByTestId('bulk-import-summary')).toBeInTheDocument());
      expect(within(dialog).getByTestId('summary-total')).toHaveTextContent('8');
      expect(within(dialog).getByTestId('summary-imported')).toHaveTextContent('2');
      expect(within(dialog).getByTestId('summary-skipped')).toHaveTextContent('3');
      expect(within(dialog).getByTestId('summary-invalid')).toHaveTextContent('3');
      expect(within(dialog).getByTestId('summary-failed')).toHaveTextContent('0');

      // Verify existing CRM lead was NOT overwritten
      const preserved = await leadService.getLeadDetails(existingLead.id);
      expect(preserved.lead.customer_name).toBe('Existing CRM Lead');
      expect(preserved.lead.lead_status).toBe('Hot Lead');
      expect(preserved.lead.notes).toBe('Must never be overwritten');

      // Verify newly imported international contact preserved country code
      const afterLeads = await leadService.listLeads();
      const importedUk = afterLeads.leads.find((l) => l.customer_name === 'Multi Number VIP');
      expect(importedUk?.mobile_number).toBe('+447911123456');
    });

    it('retries ONLY failed contacts on partial failure without duplicating already-imported contacts', async () => {
      setNativeContactsSelectMock(
        vi.fn().mockResolvedValue([
          { name: ['First Succeeds'], tel: ['9876501111'] },
          { name: ['Second Fails Once'], tel: ['9876502222'] },
          { name: ['Third Succeeds'], tel: ['9876503333'] },
        ])
      );

      const originalCreateLead = leadService.createLead.bind(leadService);
      let failOnce = true;
      const createSpy = vi.spyOn(leadService, 'createLead').mockImplementation(async (input) => {
        if (input.mobile_number === '9876502222' && failOnce) {
          failOnce = false;
          throw new Error('Simulated temporary network timeout');
        }
        return originalCreateLead(input);
      });

      renderLeadsPage();
      await waitFor(() => expect(screen.getByTestId('bulk-import-contacts-btn')).toBeInTheDocument());
      fireEvent.click(screen.getByTestId('bulk-import-contacts-btn'));

      const dialog = await screen.findByRole('dialog', {
        name: /Bulk Import Contacts Review/i,
      });
      fireEvent.click(within(dialog).getByTestId('confirm-bulk-import-btn'));

      await waitFor(() =>
        expect(within(dialog).getByTestId('bulk-retry-failed-btn')).toBeInTheDocument()
      );
      expect(within(dialog).getByTestId('summary-imported')).toHaveTextContent('2');
      expect(within(dialog).getByTestId('summary-failed')).toHaveTextContent('1');
      expect(createSpy).toHaveBeenCalledTimes(3);

      // Click Retry Failed (1) -> ONLY Second Fails Once should call createLead!
      fireEvent.click(within(dialog).getByTestId('bulk-retry-failed-btn'));

      await waitFor(() =>
        expect(within(dialog).getByTestId('summary-imported')).toHaveTextContent('3')
      );
      expect(within(dialog).getByTestId('summary-failed')).toHaveTextContent('0');
      expect(createSpy).toHaveBeenCalledTimes(4);

      const finalLeads = await leadService.listLeads();
      expect(finalLeads.leads).toHaveLength(3);
    });
  });

  describe('Automatic Call & WhatsApp Follow-up History', () => {
    it('logs Call Initiated & WhatsApp Opened on the exact lead without false answered outcome and opens tel:/wa.me cleanly', async () => {
      const { lead: leadA } = await leadService.createLead({
        customer_name: 'Aarav Mehta',
        mobile_number: '9876500101',
        source: 'Walk-in',
        interested_guests: 3,
        lead_status: 'New Lead',
      });
      const { lead: leadB } = await leadService.createLead({
        customer_name: 'Bhavna Nair',
        mobile_number: '+44 7911 123456',
        source: 'WhatsApp',
        interested_guests: 2,
        lead_status: 'Interested',
      });

      const openTelSpy = vi.spyOn(externalNavigation, 'openTel').mockImplementation(() => {});
      const openWaSpy = vi.spyOn(externalNavigation, 'openWhatsApp').mockImplementation(() => {});

      renderLeadsPage();
      await waitFor(() => expect(screen.getAllByText('Aarav Mehta').length).toBeGreaterThan(0));

      // Click Call on Lead A (first matching desktop button)
      fireEvent.click(screen.getAllByRole('button', { name: 'Call Aarav Mehta' })[0]);
      await waitFor(() => expect(openTelSpy).toHaveBeenCalledWith('tel:+919876500101'));

      // Click WhatsApp on Lead B
      fireEvent.click(screen.getAllByRole('button', { name: 'WhatsApp Bhavna Nair' })[0]);
      await waitFor(() => expect(openWaSpy).toHaveBeenCalledTimes(1));
      expect(openWaSpy.mock.calls[0][0]).toMatch(/^https:\/\/wa\.me\/447911123456\?text=/);

      // Verify exact isolation and metadata on Lead A & Lead B
      const detailsA = await leadService.getLeadDetails(leadA.id);
      const detailsB = await leadService.getLeadDetails(leadB.id);

      expect(detailsA.call_history).toHaveLength(1);
      expect(detailsA.lead.lead_status).toBe('New Lead');
      const parsedA = parseLeadCallActivity(detailsA.call_history[0]);
      expect(parsedA).toMatchObject({
        isAutomatic: true,
        activityLabel: 'Call Initiated',
        displayOutcome: 'Outcome unconfirmed',
        phone: '9876500101',
        staffRole: 'admin',
      });

      expect(detailsB.call_history).toHaveLength(1);
      const parsedB = parseLeadCallActivity(detailsB.call_history[0]);
      expect(parsedB).toMatchObject({
        isAutomatic: true,
        activityLabel: 'WhatsApp Opened',
        displayOutcome: 'Outcome unconfirmed',
        phone: '+447911123456',
        staffRole: 'admin',
      });

      // Open Lead A History drawer reliably via Aarav's table row and verify Automatic badge & no false completion
      const aaravRow = screen.getByRole('row', { name: /Aarav Mehta/i });
      fireEvent.click(within(aaravRow).getByRole('button', { name: /History/i }));
      const profileDialog = await screen.findByRole('dialog', {
        name: /Lead profile for Aarav Mehta/i,
      });
      const timeline = await within(profileDialog).findByTestId('lead-activity-timeline');
      expect(timeline).toHaveTextContent('Call Initiated');
      expect(timeline).toHaveTextContent('Automatic');
      expect(timeline).toHaveTextContent('Outcome unconfirmed');
      expect(timeline).toHaveTextContent('Phone: 9876500101');
      expect(timeline).toHaveTextContent(/by Hotel Owner \(Demo\) \(admin\)/i);
      expect(timeline).not.toHaveTextContent(/Answered -/i);
      expect(timeline).not.toHaveTextContent(/Confirmed Booking/i);
    });

    it('never blocks opening Call/WhatsApp on logging failure and debounces rapid repeated clicks', async () => {
      await leadService.createLead({
        customer_name: 'Debounce Guest',
        mobile_number: '9876500999',
        source: 'Phone Call',
        interested_guests: 2,
        lead_status: 'New Lead',
      });

      const openTelSpy = vi.spyOn(externalNavigation, 'openTel').mockImplementation(() => {});
      const openWaSpy = vi.spyOn(externalNavigation, 'openWhatsApp').mockImplementation(() => {});

      const originalLog = leadService.logCallInteraction.bind(leadService);
      let shouldFailNext = true;
      const logSpy = vi
        .spyOn(leadService, 'logCallInteraction')
        .mockImplementation(async (input) => {
          if (shouldFailNext) {
            shouldFailNext = false;
            throw new Error('Logging backend offline');
          }
          return originalLog(input);
        });

      renderLeadsPage();
      await waitFor(() => expect(screen.getAllByText('Debounce Guest').length).toBeGreaterThan(0));

      // 1. Failing log must STILL open Call dialer and show non-blocking warning
      fireEvent.click(screen.getAllByRole('button', { name: 'Call Debounce Guest' })[0]);
      await waitFor(() => expect(openTelSpy).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId('activity-log-warning')).toHaveTextContent(/could not be saved/i);

      // 2. Rapid double-click on WhatsApp must only log once
      const waButton = screen.getAllByRole('button', { name: 'WhatsApp Debounce Guest' })[0];
      fireEvent.click(waButton);
      fireEvent.click(waButton);
      fireEvent.click(waButton);

      await waitFor(() => expect(openWaSpy).toHaveBeenCalledTimes(1));
      // 1 failed call attempt + 1 WhatsApp success attempt = 2 total calls despite 3 rapid WhatsApp clicks
      expect(logSpy).toHaveBeenCalledTimes(2);
    });
  });
});
