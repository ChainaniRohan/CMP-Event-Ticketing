import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Loader2, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StaffAccessGate } from '../components/StaffAccessGate';
import { useDashboardData } from '../hooks/useDashboardData';
import { APP_CONFIG } from '../lib/config';
import { authService, ROLE_PERMISSIONS } from '../services/authService';
import { leadService } from '../services/leadService';
import type { PotentialCustomer } from '../types/leads';
import {
  formatDateTime,
  formatINR,
  getBookingCheckInStatus,
  getPaymentFinancials,
  resolveMealPreference,
} from '../utils/formatters';

type ReportTab =
  | 'event_wise'
  | 'guest_list'
  | 'check_in'
  | 'pending_guests'
  | 'partial_checkins'
  | 'veg_nonveg'
  | 'payments'
  | 'cancelled_refunds'
  | 'leads';

function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const csvContent = '\uFEFF' + csvLines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const [selectedEventId, setSelectedEventId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [activeTab, setActiveTab] = useState<ReportTab>('event_wise');

  const actor = authService.getCurrentActor();
  const canView = !actor || ROLE_PERMISSIONS.canViewDashboardAndReports(actor.role);

  const dateFromIso = dateFrom ? new Date(`${dateFrom}T00:00:00`).toISOString() : null;
  const dateToIso = dateTo ? new Date(`${dateTo}T23:59:59.999`).toISOString() : null;

  const { data, isLoading, error, needsUnlock, markUnlocked } = useDashboardData({
    eventId: selectedEventId || null,
    dateFrom: dateFromIso,
    dateTo: dateToIso,
  });

  const [leads, setLeads] = useState<PotentialCustomer[]>([]);
  useEffect(() => {
    if (!canView || (APP_CONFIG.isSupabaseConfigured && needsUnlock)) return;
    leadService
      .listLeads()
      .then((res) => setLeads(res.leads))
      .catch(() => {});
  }, [canView, needsUnlock]);

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (selectedEventId && l.event_id !== selectedEventId) return false;
      if (dateFromIso && new Date(l.created_at) < new Date(dateFromIso)) return false;
      if (dateToIso && new Date(l.created_at) > new Date(dateToIso)) return false;
      return true;
    });
  }, [dateFromIso, dateToIso, leads, selectedEventId]);

  const events = data?.events ?? [];
  const bookings = data?.bookings ?? [];
  const logs = data?.recent_logs ?? [];

  const eventNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of events) map.set(ev.id, ev.name);
    return map;
  }, [events]);

  const activeBookings = useMemo(
    () => bookings.filter((b) => (b.booking_status ?? 'Confirmed') !== 'Cancelled'),
    [bookings]
  );

  const cancelledBookings = useMemo(
    () => bookings.filter((b) => (b.booking_status ?? 'Confirmed') === 'Cancelled'),
    [bookings]
  );

  const paymentTransactions = data?.payment_transactions ?? [];

  const eventWiseRows = useMemo(() => {
    return events.map((ev, index) => {
      const evBookings = activeBookings.filter((b) =>
        b.event_id ? b.event_id === ev.id : index === 0
      );
      const totalGuests = evBookings.reduce((s, b) => s + b.total_tickets, 0);
      const checkedIn = evBookings.reduce((s, b) => s + b.admitted_tickets, 0);
      const received = evBookings.reduce((s, b) => s + (Number(b.amount_received) || 0), 0);
      return {
        eventName: ev.name,
        eventDate: ev.event_date,
        bookingsCount: evBookings.length,
        totalGuests,
        checkedIn,
        pending: Math.max(0, totalGuests - checkedIn),
        received,
      };
    });
  }, [activeBookings, events]);

  const pendingGuestsBookings = useMemo(
    () => activeBookings.filter((b) => b.total_tickets - b.admitted_tickets > 0),
    [activeBookings]
  );

  const partialCheckinBookings = useMemo(
    () => activeBookings.filter((b) => b.admitted_tickets > 0 && b.admitted_tickets < b.total_tickets),
    [activeBookings]
  );

  const handleExportCurrentCsv = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (activeTab === 'event_wise') {
      downloadCsvFile(
        `hotel-cm-park-event-report-${dateStamp}.csv`,
        ['Event Name', 'Date', 'Active Bookings', 'Total Guests', 'Checked In', 'Pending', 'Amount Received (INR)'],
        eventWiseRows.map((r) => [
          r.eventName,
          r.eventDate,
          r.bookingsCount,
          r.totalGuests,
          r.checkedIn,
          r.pending,
          r.received,
        ])
      );
      return;
    }

    if (activeTab === 'check_in') {
      downloadCsvFile(
        `hotel-cm-park-checkin-report-${dateStamp}.csv`,
        ['Booking ID', 'Guest Name', 'Guests Admitted Now', 'Entry Time', 'Staff Member', 'Staff Role'],
        logs.map((l) => [
          l.booking_id,
          l.customer_name ?? '',
          l.admitted_now,
          formatDateTime(l.entry_time),
          l.staff_name ?? 'Staff',
          l.staff_role ?? '',
        ])
      );
      return;
    }

    if (activeTab === 'leads') {
      downloadCsvFile(
        `hotel-cm-park-leads-report-${dateStamp}.csv`,
        [
          'Lead ID',
          'Customer Name',
          'Mobile Number',
          'Alternate Phone',
          'Email',
          'Source',
          'Event Interested In',
          'Expected Guests',
          'Quoted Budget (INR)',
          'Lead Status',
          'Assigned Staff',
          'Next Follow-up',
          'Last Contacted',
          'Converted Booking ID',
          'Notes',
          'Created At',
        ],
        filteredLeads.map((l) => [
          l.id,
          l.customer_name,
          l.mobile_number,
          l.alternate_mobile ?? '',
          l.email ?? '',
          l.source,
          (l.event_id ? eventNameMap.get(l.event_id) : '') ?? 'Any Event',
          l.interested_guests,
          l.budget_quoted ?? '',
          l.lead_status,
          l.assigned_staff_name ?? 'Unassigned',
          formatDateTime(l.next_follow_up_at),
          formatDateTime(l.last_contacted_at),
          l.converted_booking_id ?? '',
          l.notes ?? '',
          formatDateTime(l.created_at),
        ])
      );
      return;
    }

    if (activeTab === 'cancelled_refunds') {
      downloadCsvFile(
        `hotel-cm-park-cancelled-refunds-${dateStamp}.csv`,
        [
          'Booking ID',
          'Guest Name',
          'Mobile',
          'Event',
          'Original Booking Value (INR)',
          'Collected Before Cancel (INR)',
          'Refunded (INR)',
          'Refund Due (INR)',
          'Payment Status',
          'Cancellation Reason',
          'Cancelled By',
          'Cancelled At',
        ],
        cancelledBookings.map((b) => {
          const fin = getPaymentFinancials(b);
          return [
            b.booking_id,
            b.customer_name,
            b.mobile,
            (b.event_id ? eventNameMap.get(b.event_id) : events[0]?.name) ?? 'New Year Bash 2027',
            fin.totalValue ?? '',
            fin.received,
            fin.refunded,
            fin.refundDue,
            b.payment_status,
            b.cancellation_reason ?? 'Cancelled by management',
            b.cancelled_by_name ?? 'Staff',
            formatDateTime(b.cancelled_at ?? b.updated_at),
          ];
        })
      );
      return;
    }

    const sourceList =
      activeTab === 'pending_guests'
        ? pendingGuestsBookings
        : activeTab === 'partial_checkins'
        ? partialCheckinBookings
        : activeBookings;

    downloadCsvFile(
      `hotel-cm-park-${activeTab}-${dateStamp}.csv`,
      [
        'Booking ID',
        'Guest Name',
        'Mobile',
        'Event',
        'Booking Status',
        'Total Guests',
        'Checked In',
        'Remaining',
        'Check-in Status',
        'Meal Preference',
        'Payment Status',
        'Original Value (INR)',
        'Discount (INR)',
        'Active Collected (INR)',
        'Active Outstanding (INR)',
        'Created At',
      ],
      sourceList.map((b) => {
        const fin = getPaymentFinancials(b);
        return [
          b.booking_id,
          b.customer_name,
          b.mobile,
          (b.event_id ? eventNameMap.get(b.event_id) : events[0]?.name) ?? 'New Year Bash 2027',
          b.booking_status ?? 'Confirmed',
          b.total_tickets,
          b.admitted_tickets,
          Math.max(0, b.total_tickets - b.admitted_tickets),
          getBookingCheckInStatus(b),
          resolveMealPreference(b) ?? 'Not Specified',
          b.payment_status,
          fin.totalValue ?? '',
          fin.discount,
          fin.received,
          fin.remainingBalance ?? '',
          formatDateTime(b.created_at),
        ];
      })
    );
  };

  if (!canView) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="cmp-card space-y-4 p-8">
          <ShieldAlert className="mx-auto h-10 w-10 text-burgundy" />
          <h2 className="font-display text-2xl font-bold text-charcoal">Reports Restricted</h2>
          <p className="text-sm text-charcoal-muted">
            Reports and exports are available to Admin and Manager roles only.
          </p>
          <Link to="/scanner" className="cmp-btn-primary w-full">
            Go to Gate Scanner
          </Link>
        </div>
      </main>
    );
  }

  if (APP_CONFIG.isSupabaseConfigured && needsUnlock) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <StaffAccessGate
          role="front_office"
          title="Management Reports Sign In"
          description="Sign in with Front Office or Owner Admin access to view and export event reports."
          onUnlocked={markUnlocked}
        />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-charcoal sm:text-3xl">
            Reports &amp; CSV Exports
          </h2>
          <p className="text-sm text-charcoal-muted">
            Generate live event, guest, check-in, meal preference, and payment reports from real records.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCurrentCsv}
          disabled={!data}
          className="cmp-btn-primary"
        >
          <Download className="h-4 w-4" />
          <span>Export CSV / Excel</span>
        </button>
      </div>

      {/* Filters */}
      <div className="cmp-card grid grid-cols-1 gap-3 p-4 sm:grid-cols-3 sm:p-5">
        <div>
          <label className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
            Event
          </label>
          <select
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="cmp-input py-2.5 text-sm"
          >
            <option value="">All Events</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
            From Date
          </label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="cmp-input py-2.5 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
            To Date
          </label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="cmp-input py-2.5 text-sm"
          />
        </div>
      </div>

      {/* Report Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['event_wise', 'Event-wise Bookings'],
            ['guest_list', 'Complete Guest List'],
            ['check_in', 'Check-in Log Report'],
            ['pending_guests', 'Pending Guests'],
            ['partial_checkins', 'Partial Check-ins'],
            ['veg_nonveg', 'Veg / Non-Veg Report'],
            ['payments', 'Active Payment Report'],
            ['cancelled_refunds', `Cancelled & Refunds (${cancelledBookings.length})`],
            ['leads', 'Potential Customers / Leads'],
          ] as Array<[ReportTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
              activeTab === id
                ? 'border-burgundy bg-burgundy text-warmwhite'
                : 'border-stone-300 bg-white text-charcoal hover:bg-lightgrey'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {isLoading && !data ? (
        <div className="cmp-card flex items-center justify-center gap-3 py-14 text-sm text-charcoal-muted">
          <Loader2 className="h-5 w-5 animate-spin text-burgundy" />
          <span>Loading report data...</span>
        </div>
      ) : (
        <div className="cmp-card overflow-x-auto">
          {activeTab === 'event_wise' && (
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-stone-200 bg-warmwhite text-xs font-bold uppercase text-charcoal-muted">
                <tr>
                  <th className="px-4 py-3">Event</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Bookings</th>
                  <th className="px-4 py-3">Total Guests</th>
                  <th className="px-4 py-3">Checked In</th>
                  <th className="px-4 py-3">Pending</th>
                  <th className="px-4 py-3">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {eventWiseRows.map((row) => (
                  <tr key={row.eventName}>
                    <td className="px-4 py-3 font-bold text-charcoal">{row.eventName}</td>
                    <td className="px-4 py-3">{row.eventDate}</td>
                    <td className="px-4 py-3">{row.bookingsCount}</td>
                    <td className="px-4 py-3 font-bold">{row.totalGuests}</td>
                    <td className="px-4 py-3 font-bold text-emerald-700">{row.checkedIn}</td>
                    <td className="px-4 py-3 font-bold text-amber-700">{row.pending}</td>
                    <td className="px-4 py-3 font-semibold">{formatINR(row.received)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === 'check_in' && (
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-stone-200 bg-warmwhite text-xs font-bold uppercase text-charcoal-muted">
                <tr>
                  <th className="px-4 py-3">Booking ID</th>
                  <th className="px-4 py-3">Guest Name</th>
                  <th className="px-4 py-3">Admitted Now</th>
                  <th className="px-4 py-3">Entry Time</th>
                  <th className="px-4 py-3">Staff Member</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-charcoal-muted">
                      No check-in entries recorded yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-3 font-mono font-bold text-burgundy">
                        {l.booking_id}
                      </td>
                      <td className="px-4 py-3 font-semibold">{l.customer_name || 'Guest'}</td>
                      <td className="px-4 py-3 font-bold text-emerald-700">+{l.admitted_now}</td>
                      <td className="px-4 py-3">{formatDateTime(l.entry_time)}</td>
                      <td className="px-4 py-3 text-xs">{l.staff_name || 'Gate Staff'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeTab === 'leads' && (
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-stone-200 bg-warmwhite text-xs font-bold uppercase text-charcoal-muted">
                <tr>
                  <th className="px-4 py-3">Lead Name</th>
                  <th className="px-4 py-3">Mobile</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Event</th>
                  <th className="px-4 py-3">Guests</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Assigned</th>
                  <th className="px-4 py-3">Converted Booking</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredLeads.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-charcoal-muted">
                      No potential customer leads matching current filters.
                    </td>
                  </tr>
                ) : (
                  filteredLeads.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-3 font-bold text-charcoal">{l.customer_name}</td>
                      <td className="px-4 py-3 font-mono text-xs">{l.mobile_number}</td>
                      <td className="px-4 py-3 text-xs">{l.source}</td>
                      <td className="px-4 py-3 text-xs">
                        {(l.event_id ? eventNameMap.get(l.event_id) : '') ?? 'Any Event'}
                      </td>
                      <td className="px-4 py-3">{l.interested_guests}</td>
                      <td className="px-4 py-3 text-xs font-semibold">{l.lead_status}</td>
                      <td className="px-4 py-3 text-xs">{l.assigned_staff_name || 'Unassigned'}</td>
                      <td className="px-4 py-3 font-mono text-xs font-bold text-emerald-700">
                        {l.converted_booking_id ?? '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeTab === 'cancelled_refunds' && (
            <div className="space-y-6 p-4">
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-xs sm:grid-cols-4">
                <div>
                  <p className="font-bold uppercase text-rose-900">Cancelled Count</p>
                  <p className="mt-0.5 text-lg font-extrabold text-rose-800">{cancelledBookings.length}</p>
                </div>
                <div>
                  <p className="font-bold uppercase text-rose-900">Collected Before Cancel</p>
                  <p className="mt-0.5 text-lg font-extrabold text-charcoal">
                    {formatINR(data?.stats.cancelled_collected ?? 0)}
                  </p>
                </div>
                <div>
                  <p className="font-bold uppercase text-rose-900">Refunded Total</p>
                  <p className="mt-0.5 text-lg font-extrabold text-emerald-700">
                    {formatINR(data?.stats.refunded_amount ?? 0)}
                  </p>
                </div>
                <div>
                  <p className="font-bold uppercase text-rose-900">Refund Due</p>
                  <p className="mt-0.5 text-lg font-extrabold text-amber-700">
                    {formatINR(data?.stats.refund_due ?? 0)}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead className="border-b border-stone-200 bg-warmwhite text-xs font-bold uppercase text-charcoal-muted">
                    <tr>
                      <th className="px-4 py-3">Booking ID</th>
                      <th className="px-4 py-3">Guest Name</th>
                      <th className="px-4 py-3">Orig. Value</th>
                      <th className="px-4 py-3">Collected</th>
                      <th className="px-4 py-3">Refunded</th>
                      <th className="px-4 py-3">Refund Due</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Reason / Cancelled By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {cancelledBookings.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-charcoal-muted">
                          No cancelled bookings recorded.
                        </td>
                      </tr>
                    ) : (
                      cancelledBookings.map((b) => {
                        const fin = getPaymentFinancials(b);
                        return (
                          <tr key={b.id}>
                            <td className="px-4 py-3 font-mono font-bold text-rose-800">{b.booking_id}</td>
                            <td className="px-4 py-3 font-semibold">{b.customer_name}</td>
                            <td className="px-4 py-3">
                              {fin.totalValue !== null ? formatINR(fin.totalValue) : '—'}
                            </td>
                            <td className="px-4 py-3 font-semibold">{formatINR(fin.received)}</td>
                            <td className="px-4 py-3 font-semibold text-emerald-700">
                              {formatINR(fin.refunded)}
                            </td>
                            <td className="px-4 py-3 font-bold text-amber-700">
                              {formatINR(fin.refundDue)}
                            </td>
                            <td className="px-4 py-3 text-xs font-bold">{b.payment_status}</td>
                            <td className="px-4 py-3 text-xs">
                              <p>{b.cancellation_reason ?? 'Cancelled'}</p>
                              <p className="text-[11px] text-charcoal-muted">
                                {b.cancelled_by_name ?? 'Staff'} •{' '}
                                {formatDateTime(b.cancelled_at ?? b.updated_at)}
                              </p>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {paymentTransactions.length > 0 && (
                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-charcoal-muted">
                    Financial Ledger Transactions (Payments &amp; Refunds: {paymentTransactions.length})
                  </h4>
                  <div className="overflow-x-auto rounded-xl border border-stone-200">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="border-b border-stone-200 bg-warmwhite font-bold uppercase text-charcoal-muted">
                        <tr>
                          <th className="px-3 py-2">Booking ID</th>
                          <th className="px-3 py-2">Type</th>
                          <th className="px-3 py-2">Amount</th>
                          <th className="px-3 py-2">Method</th>
                          <th className="px-3 py-2">Reason</th>
                          <th className="px-3 py-2">Staff &amp; Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {paymentTransactions.slice(0, 50).map((tx) => (
                          <tr key={tx.id}>
                            <td className="px-3 py-2 font-mono font-bold text-burgundy">{tx.booking_id}</td>
                            <td className="px-3 py-2 font-bold uppercase">{tx.transaction_type}</td>
                            <td className="px-3 py-2 font-semibold">{formatINR(tx.amount)}</td>
                            <td className="px-3 py-2">{tx.payment_method}</td>
                            <td className="px-3 py-2">{tx.reason ?? '—'}</td>
                            <td className="px-3 py-2 text-charcoal-muted">
                              {tx.staff_name} • {formatDateTime(tx.created_at)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab !== 'event_wise' &&
            activeTab !== 'check_in' &&
            activeTab !== 'leads' &&
            activeTab !== 'cancelled_refunds' && (
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-stone-200 bg-warmwhite text-xs font-bold uppercase text-charcoal-muted">
                <tr>
                  <th className="px-4 py-3">Booking ID</th>
                  <th className="px-4 py-3">Guest Name</th>
                  <th className="px-4 py-3">Booked</th>
                  <th className="px-4 py-3">Checked In</th>
                  <th className="px-4 py-3">Pending</th>
                  <th className="px-4 py-3">Meal</th>
                  <th className="px-4 py-3">Active Payment</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {(activeTab === 'pending_guests'
                  ? pendingGuestsBookings
                  : activeTab === 'partial_checkins'
                  ? partialCheckinBookings
                  : activeBookings
                ).map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 font-mono font-bold text-burgundy">
                      {b.booking_id}
                    </td>
                    <td className="px-4 py-3 font-semibold">{b.customer_name}</td>
                    <td className="px-4 py-3">{b.total_tickets}</td>
                    <td className="px-4 py-3 font-bold text-emerald-700">{b.admitted_tickets}</td>
                    <td className="px-4 py-3 font-bold text-amber-700">
                      {Math.max(0, b.total_tickets - b.admitted_tickets)}
                    </td>
                    <td className="px-4 py-3">{resolveMealPreference(b) ?? '—'}</td>
                    <td className="px-4 py-3">
                      {b.payment_status} ({formatINR(b.amount_received)})
                    </td>
                    <td className="px-4 py-3">{getBookingCheckInStatus(b)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </main>
  );
}
