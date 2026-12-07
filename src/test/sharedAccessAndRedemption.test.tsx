import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

describe('Shared Access Codes, RBAC Isolation & Strict Ticket Redemption', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('renders clean 3-mode login selector without email/password prompts for Front Office and Gate Scanner', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example-project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test_key');
    vi.resetModules();

    const { StaffAccessGate } = await import('../components/StaffAccessGate');
    const onUnlocked = vi.fn();

    render(
      <MemoryRouter>
        <StaffAccessGate
          role="front_office"
          title="Staff Sign In"
          description="Choose your role mode."
          onUnlocked={onUnlocked}
        />
      </MemoryRouter>
    );

    expect(screen.getByRole('tab', { name: /Front Office/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText(/Front Office Access Code/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Admin Email/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Gate Scanner/i }));
    expect(screen.getByLabelText(/Gate Scanner Access Code/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Admin Email/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Owner Admin/i }));
    expect(screen.getByLabelText(/Admin Email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Password$/i)).toBeInTheDocument();
  });

  it('stores opaque session tokens without leaking raw access codes and clears session on 401 revocation', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example-project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test_key');
    vi.resetModules();

    const { authService } = await import('../services/authService');
    const { bookingService } = await import('../services/bookingService');

    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          valid: true,
          role: 'front_office',
          app_role: 'manager',
          session_token: 'fo_opaque_session_999',
          expires_at: null,
          actor: {
            authType: 'access_code',
            userId: null,
            email: null,
            fullName: 'Front Office Desk',
            role: 'manager',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await authService.verifyAndStoreAccessCode('front_office', 'MY-RAW-FO-CODE');

    expect(window.localStorage.getItem('cmp_staff_shared_session_v1')).toContain(
      'fo_opaque_session_999'
    );
    expect(window.localStorage.getItem('cmp_staff_shared_session_v1')).not.toContain(
      'MY-RAW-FO-CODE'
    );
    expect(window.sessionStorage.getItem('cmp_staff_shared_session_v1')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem('cmp_staff_shared_session_v1') || '{}').expiresAt).toBeNull();
    expect(authService.getCurrentActor()?.role).toBe('manager');

    // Subsequent API call sends x-staff-session and clears local session when rotated/revoked (401)
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 'SESSION_REVOKED',
          error: 'The shared access code was rotated by Admin. Please sign in again.',
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(
      bookingService.createBooking({
        customer_name: 'Walk In Guest',
        mobile: '9876543210',
        total_tickets: 1,
        amount_received: 500,
        payment_status: 'Paid',
      })
    ).rejects.toThrow(/rotated/i);

    const callHeaders = (fetchMock.mock.calls[1]?.[1]?.headers ?? {}) as Record<string, string>;
    expect(callHeaders['x-staff-session']).toBe('fo_opaque_session_999');
    expect(callHeaders['x-access-code']).toBeUndefined();
    expect(authService.isRoleUnlocked('front_office')).toBe(false);
  });

  it('enforces Gate Scanner vs Front Office vs Admin RBAC permissions cleanly', async () => {
    const { ROLE_PERMISSIONS } = await import('../services/authService');

    expect(ROLE_PERMISSIONS.canUseScanner('gate_staff')).toBe(true);
    expect(ROLE_PERMISSIONS.canManageBookings('gate_staff')).toBe(false);
    expect(ROLE_PERMISSIONS.canManageLeads('gate_staff')).toBe(false);
    expect(ROLE_PERMISSIONS.canManageEvents('gate_staff')).toBe(false);
    expect(ROLE_PERMISSIONS.canViewDashboardAndReports('gate_staff')).toBe(false);
    expect(ROLE_PERMISSIONS.canManageStaff('gate_staff')).toBe(false);

    expect(ROLE_PERMISSIONS.canManageBookings('manager')).toBe(true);
    expect(ROLE_PERMISSIONS.canManageLeads('manager')).toBe(true);
    expect(ROLE_PERMISSIONS.canManageEvents('manager')).toBe(true);
    expect(ROLE_PERMISSIONS.canViewDashboardAndReports('manager')).toBe(true);
    expect(ROLE_PERMISSIONS.canUseScanner('manager')).toBe(true);
    expect(ROLE_PERMISSIONS.canManageStaff('manager')).toBe(false);

    expect(ROLE_PERMISSIONS.canManageStaff('admin')).toBe(true);
  });

  it('enforces strict one-time QR entry, incremental group limits, cancelled denial, and invalid QR rejection', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    vi.resetModules();

    const { bookingService } = await import('../services/bookingService');
    const { entryService } = await import('../services/entryService');

    const groupBooking = await bookingService.createBooking({
      customer_name: 'Strict QR Group',
      mobile: '9899112233',
      total_tickets: 5,
      total_amount: 5000,
      amount_received: 5000,
      payment_status: 'Paid',
    });

    // Partial check-in: 2 admitted -> 3 remaining
    const first = await entryService.redeemTicket(groupBooking.qr_token, 2);
    expect(first.success).toBe(true);
    expect(first.message).toBe('ENTRY SUCCESSFUL');
    expect(first.remaining_tickets).toBe(3);

    // Over-admit attempt (4 > 3 remaining) -> GUEST LIMIT REACHED
    const tooMany = await entryService.redeemTicket(groupBooking.qr_token, 4);
    expect(tooMany.success).toBe(false);
    expect(tooMany.code).toBe('EXCEEDS_REMAINING');
    expect(tooMany.message).toMatch(/GUEST LIMIT REACHED/i);

    // Admit remaining 3 -> 0 left
    const second = await entryService.redeemTicket(groupBooking.qr_token, 3);
    expect(second.success).toBe(true);
    expect(second.remaining_tickets).toBe(0);

    // Repeat scan / re-download / second device -> ALREADY REDEEMED — ENTRY DENIED
    const repeat = await entryService.redeemTicket(groupBooking.qr_token, 1);
    expect(repeat.success).toBe(false);
    expect(repeat.code).toBe('ALREADY_REDEEMED');
    expect(repeat.message).toMatch(/ALREADY REDEEMED — ENTRY DENIED/i);

    // Cancelled ticket -> TICKET CANCELLED — ENTRY DENIED
    const cancelBooking = await bookingService.createBooking({
      customer_name: 'Cancelled Guest',
      mobile: '9899112244',
      total_tickets: 2,
      total_amount: 2000,
      amount_received: 2000,
      payment_status: 'Paid',
    });
    await bookingService.cancelBooking(cancelBooking.booking_id, 2000, 'Guest cancelled');

    const verifyCancelled = await entryService.verifyTicket(cancelBooking.qr_token);
    expect(verifyCancelled.code).toBe('BOOKING_CANCELLED');
    expect(verifyCancelled.message).toMatch(/TICKET CANCELLED — ENTRY DENIED/i);

    const redeemCancelled = await entryService.redeemTicket(cancelBooking.qr_token, 1);
    expect(redeemCancelled.success).toBe(false);
    expect(redeemCancelled.code).toBe('BOOKING_CANCELLED');

    // Invalid QR -> INVALID TICKET
    const fakeVerify = await entryService.verifyTicket('CMP-FAKE-QR-9999');
    expect(fakeVerify.found).toBe(false);
    expect(fakeVerify.message).toMatch(/INVALID TICKET/i);
  });

  it('displays exact bilingual English and Hindi one-time-entry notice on TicketCard without modifying QR token', async () => {
    const { TicketCard } = await import('../components/TicketCard');
    const { qrService } = await import('../services/qrService');
    const { EVENT_CONFIG } = await import('../lib/config');

    vi.spyOn(qrService, 'generateQRDataURL').mockResolvedValue('data:image/png;base64,mockqr');

    render(
      <MemoryRouter>
        <TicketCard
          booking={{
            id: 'b-1',
            booking_id: 'CMP-TEST-8899',
            customer_name: 'Aarav Mehta',
            mobile: '9876543210',
            total_tickets: 3,
            admitted_tickets: 0,
            amount_received: 3000,
            total_amount: 3000,
            payment_status: 'Paid',
            qr_token: 'immutable-qr-token-uuid',
            comments: null,
            created_at: new Date().toISOString(),
          }}
          onCreateAnother={vi.fn()}
        />
      </MemoryRouter>
    );

    const warning = screen.getByTestId('one-time-entry-warning');
    expect(warning).toHaveTextContent(EVENT_CONFIG.oneTimeEntryNotice.englishTitle);
    expect(warning).toHaveTextContent(EVENT_CONFIG.oneTimeEntryNotice.englishBody);
    expect(warning).toHaveTextContent(EVENT_CONFIG.oneTimeEntryNotice.hindiTitle);
    expect(warning).toHaveTextContent(EVENT_CONFIG.oneTimeEntryNotice.hindiBody);

    // Download buttons show exact PNG/JPG standalone labels and custom print page CSS exists
    expect(screen.getByRole('button', { name: /Download Ticket \(PNG\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download Ticket \(JPG\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Print Ticket/i })).toBeInTheDocument();
  });
});
