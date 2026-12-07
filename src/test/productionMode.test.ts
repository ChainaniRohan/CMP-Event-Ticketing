import { afterEach, describe, expect, it, vi } from 'vitest';

describe('Production Mode fail-loud behavior', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('throws explicit errors in Production Mode instead of silently falling back to Demo Mode', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example-project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test_key');
    vi.resetModules();

    const { APP_CONFIG } = await import('../lib/config');
    expect(APP_CONFIG.isSupabaseConfigured).toBe(true);
    expect(APP_CONFIG.mode).toBe('production');

    const { authService, AccessUnauthorizedError } = await import('../services/authService');
    const { bookingService } = await import('../services/bookingService');
    const { entryService } = await import('../services/entryService');

    // Locked sessions must fail with AccessUnauthorizedError
    await expect(
      bookingService.createBooking({
        customer_name: 'Test Guest',
        mobile: '9876543210',
        total_tickets: 2,
        amount_received: 1000,
        payment_status: 'Paid',
      })
    ).rejects.toBeInstanceOf(AccessUnauthorizedError);

    // Unlock front_office and gate_scanner via mocked verify-access fetch
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          valid: true,
          role: 'front_office',
          app_role: 'manager',
          session_token: 'fo_mock_token_123',
          expires_at: null,
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );

    await authService.verifyAndStoreAccessCode('front_office', 'FO-SECRET');
    expect(authService.isRoleUnlocked('front_office')).toBe(true);
    // Must store opaque token with infinite null expiry by default, never the raw access code
    const storedRaw = window.localStorage.getItem('cmp_staff_shared_session_v1');
    expect(storedRaw).toContain('fo_mock_token_123');
    expect(storedRaw).not.toContain('FO-SECRET');
    expect(JSON.parse(storedRaw || '{}').expiresAt).toBeNull();

    // Simulate backend 500 failure on create-booking -> must throw, NOT create a demo booking
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Database unavailable' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await expect(
      bookingService.createBooking({
        customer_name: 'Test Guest',
        mobile: '9876543210',
        total_tickets: 2,
        amount_received: 1000,
        payment_status: 'Paid',
      })
    ).rejects.toThrow('Database unavailable');

    // Simulate backend network failure on verify-ticket -> must throw, NOT fall back to demo
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          valid: true,
          role: 'gate_scanner',
          app_role: 'gate_staff',
          session_token: 'gs_mock_token_456',
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );
    await authService.verifyAndStoreAccessCode('gate_scanner', 'GS-SECRET');

    fetchMock.mockRejectedValueOnce(new Error('Network offline'));
    await expect(entryService.verifyTicket('CMP-2027-0001')).rejects.toThrow('Network offline');
  });
});
