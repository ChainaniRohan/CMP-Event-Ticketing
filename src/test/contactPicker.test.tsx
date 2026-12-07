import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

function setMockContactsApi(selectFn?: (...args: unknown[]) => Promise<unknown>) {
  if (!selectFn) {
    Object.defineProperty(navigator, 'contacts', {
      value: undefined,
      configurable: true,
    });
    return;
  }
  Object.defineProperty(navigator, 'contacts', {
    value: { select: selectFn },
    configurable: true,
  });
}

describe('Mobile Contact Picker Feature', () => {
  afterEach(() => {
    setMockContactsApi(undefined);
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('normalizes Indian +91/0 numbers while preserving international country codes', async () => {
    const { normalizePickedPhoneNumber } = await import('../services/contactPickerService');
    const { validateBookingInput } = await import('../utils/validation');

    expect(normalizePickedPhoneNumber('+91 98765-43210')).toBe('9876543210');
    expect(normalizePickedPhoneNumber('09876543210')).toBe('9876543210');
    expect(normalizePickedPhoneNumber('+44 7911 123456')).toBe('+447911123456');
    expect(normalizePickedPhoneNumber('001 (415) 555-0199')).toBe('+14155550199');

    const intlErrors = validateBookingInput({
      customer_name: 'Oliver Smith',
      mobile: '+447911123456',
      total_tickets: 2,
      amount_received: 2000,
      payment_status: 'Paid',
    });
    expect(intlErrors.mobile).toBeUndefined();
  });

  it('disables Select Contact with fallback message on unsupported desktop browsers', async () => {
    setMockContactsApi(undefined);
    const { ContactPickerButton } = await import('../components/ContactPickerButton');
    const onApply = vi.fn();

    render(<ContactPickerButton onApplyContact={onApply} testIdPrefix="desktop-picker" />);

    const btn = screen.getByTestId('desktop-picker-btn');
    expect(btn).toBeDisabled();
    expect(screen.getByTestId('desktop-picker-unsupported')).toHaveTextContent(
      'Contact selection is not supported on this device. Please enter the number manually.'
    );
  });

  it('populates BookingForm name and phone when supported on Android Chrome and requests only name and tel', async () => {
    const selectMock = vi.fn().mockResolvedValue([
      { name: ['Priya Kapoor'], tel: ['+91 98765-11223'] },
    ]);
    setMockContactsApi(selectMock);

    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    vi.resetModules();

    const { BookingForm } = await import('../components/BookingForm');

    render(
      <MemoryRouter>
        <BookingForm
          isSubmitting={false}
          serverError={null}
          onSubmit={vi.fn()}
          onClearServerError={vi.fn()}
        />
      </MemoryRouter>
    );

    const pickBtn = screen.getByTestId('booking-contact-picker-btn');
    expect(pickBtn).toBeEnabled();
    fireEvent.click(pickBtn);

    await waitFor(() => {
      expect(screen.getByLabelText(/Mobile Number/i)).toHaveValue('9876511223');
    });
    expect(screen.getByLabelText(/Customer Name/i)).toHaveValue('Priya Kapoor');
    expect(selectMock).toHaveBeenCalledWith(['name', 'tel'], { multiple: false });

    // Staff can still manually edit both populated fields afterward
    fireEvent.change(screen.getByLabelText(/Customer Name/i), {
      target: { value: 'Priya K. Verma' },
    });
    expect(screen.getByLabelText(/Customer Name/i)).toHaveValue('Priya K. Verma');
  });

  it('handles permission denied, contact without name, multiple numbers, cancelled pick, and overwrite guard', async () => {
    // 1. Permission denied
    const deniedMock = vi.fn().mockRejectedValue(Object.assign(new Error('Denied'), { name: 'NotAllowedError' }));
    setMockContactsApi(deniedMock);
    const { ContactPickerButton } = await import('../components/ContactPickerButton');

    const onApply = vi.fn();
    const { rerender } = render(
      <ContactPickerButton
        currentName=""
        currentPhone=""
        onApplyContact={onApply}
        testIdPrefix="edge-picker"
      />
    );

    fireEvent.click(screen.getByTestId('edge-picker-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('edge-picker-status')).toHaveTextContent(/permission was denied/i);
    });
    expect(onApply).not.toHaveBeenCalled();

    // 2. Contact with multiple telephone numbers -> choose second international number
    const multiMock = vi.fn().mockResolvedValue([
      { name: ['Arjun Rao'], tel: ['+91 98111 22334', '+44 7911 123456'] },
    ]);
    setMockContactsApi(multiMock);
    fireEvent.click(screen.getByTestId('edge-picker-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('edge-picker-multi-phone')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '+447911123456' }));
    expect(onApply).toHaveBeenCalledWith({ name: 'Arjun Rao', phone: '+447911123456' });

    // 3. Overwrite confirmation guard when fields already have manual values
    rerender(
      <ContactPickerButton
        currentName="Existing Guest"
        currentPhone="9899001122"
        onApplyContact={onApply}
        testIdPrefix="edge-picker"
      />
    );
    const overwriteMock = vi.fn().mockResolvedValue([
      { name: [], tel: ['09822334455'] },
    ]);
    setMockContactsApi(overwriteMock);
    fireEvent.click(screen.getByTestId('edge-picker-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('edge-picker-overwrite-confirm')).toBeInTheDocument();
    });
    // Keep current cancels overwrite cleanly
    fireEvent.click(screen.getByRole('button', { name: /Keep Current/i }));
    expect(screen.queryByTestId('edge-picker-overwrite-confirm')).not.toBeInTheDocument();

    // Pick again and Replace Details -> contact has no name, so name is omitted (preserves existing)
    fireEvent.click(screen.getByTestId('edge-picker-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('edge-picker-overwrite-confirm')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Replace Details/i }));
    expect(onApply).toHaveBeenLastCalledWith({ phone: '9822334455' });

    // 4. Cancelled contact selection returns empty [] gracefully
    const cancelMock = vi.fn().mockResolvedValue([]);
    setMockContactsApi(cancelMock);
    const prevCalls = onApply.mock.calls.length;
    fireEvent.click(screen.getByTestId('edge-picker-btn'));
    await waitFor(() => expect(cancelMock).toHaveBeenCalled());
    expect(onApply.mock.calls.length).toBe(prevCalls);
  });

  it('integrates Contact Picker cleanly inside Potential Customers modal and triggers duplicate warning', async () => {
    const selectMock = vi.fn().mockResolvedValue([
      { name: ['CRM Contact Guest'], tel: ['+91 98220 01122'] },
    ]);
    setMockContactsApi(selectMock);

    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    vi.resetModules();

    const { leadService } = await import('../services/leadService');
    await leadService.createLead({
      customer_name: 'Existing CRM Lead',
      mobile_number: '9822001122',
      interested_guests: 2,
      lead_status: 'New Lead',
      source: 'Walk-in',
    });

    const { LeadsPage } = await import('../pages/LeadsPage');
    render(
      <MemoryRouter>
        <LeadsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Existing CRM Lead').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('button', { name: /Add Potential Customer/i }));
    fireEvent.click(screen.getByTestId('lead-contact-picker-btn'));

    await waitFor(() => {
      expect(screen.getByLabelText(/Mobile Number/i)).toHaveValue('9822001122');
    });
    expect(screen.getByLabelText(/Customer Name/i)).toHaveValue('CRM Contact Guest');
    await waitFor(() => {
      expect(screen.getByTestId('lead-duplicate-warning')).toBeInTheDocument();
    });
  });
});
