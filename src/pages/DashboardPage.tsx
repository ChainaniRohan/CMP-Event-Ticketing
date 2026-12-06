import { useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Filter,
  Loader2,
  QrCode,
  ShieldAlert,
  Ticket,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { CheckInOverviewSection } from '../components/CheckInOverviewSection';
import { CheckInStatusBadge } from '../components/CheckInStatusBadge';
import { DashboardCharts } from '../components/DashboardCharts';
import { StaffAccessGate } from '../components/StaffAccessGate';
import { useDashboardData } from '../hooks/useDashboardData';
import { APP_CONFIG, EVENT_CONFIG } from '../lib/config';
import { authService, ROLE_PERMISSIONS } from '../services/authService';
import { getBookingCheckInStatus, maskMobileNumber } from '../utils/formatters';

export function DashboardPage() {
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const actor = authService.getCurrentActor();
  const canView = !actor || ROLE_PERMISSIONS.canViewDashboardAndReports(actor.role);

  const dateFromIso = dateFrom ? new Date(`${dateFrom}T00:00:00`).toISOString() : null;
  const dateToIso = dateTo ? new Date(`${dateTo}T23:59:59.999`).toISOString() : null;

  const { data, isLoading, isRefreshing, error, needsUnlock, refresh, markUnlocked } =
    useDashboardData({
      eventId: selectedEventId || null,
      dateFrom: dateFromIso,
      dateTo: dateToIso,
    });

  if (!canView) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="cmp-card space-y-4 p-8">
          <ShieldAlert className="mx-auto h-10 w-10 text-burgundy" />
          <h2 className="font-display text-2xl font-bold text-charcoal">
            Gate Staff Access Mode
          </h2>
          <p className="text-sm text-charcoal-muted">
            Management dashboards and financial reports are restricted to Admin and Manager accounts. Please use the Gate Scanner to check in guests.
          </p>
          <Link to="/scanner" className="cmp-btn-primary w-full">
            <QrCode className="h-4 w-4" />
            <span>Go to Gate Scanner</span>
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
          title="Staff Dashboard Sign In"
          description="Sign in with Front Office or Owner Admin access to view Hotel CM Park management analytics and live check-ins."
          onUnlocked={markUnlocked}
        />
      </main>
    );
  }

  const events = data?.events ?? [];
  const activeEvent =
    events.find((e) => e.id === selectedEventId) ?? events[0];

  return (
    <main className="mx-auto max-w-7xl space-y-7 px-4 py-6 sm:px-6 sm:py-8">
      {/* Management Hero Banner */}
      <section className="overflow-hidden rounded-3xl border border-champagne/45 bg-gradient-to-br from-[#12070B] via-burgundy to-[#2C0B17] p-6 text-warmwhite shadow-card sm:p-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-champagne/50 bg-black/30 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-champagne">
              Management Control Panel
            </span>
            <h2 className="font-display text-3xl font-bold tracking-tight text-warmwhite sm:text-4xl">
              {selectedEventId && activeEvent ? activeEvent.name : EVENT_CONFIG.appTitle}
            </h2>
            <p className="text-sm text-champagne-light sm:text-base">
              {selectedEventId && activeEvent
                ? `${activeEvent.event_date} • ${activeEvent.event_timing} • ${activeEvent.venue}`
                : `${EVENT_CONFIG.hotelName} • Multi-Event Bookings, Check-in Analytics & Live Gate Control`}
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Link to="/booking" className="cmp-btn-gold whitespace-nowrap">
              <Ticket className="h-4 w-4" />
              <span>Create Booking</span>
            </Link>
            <Link
              to="/scanner"
              className="inline-flex min-h-[52px] items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-champagne/60 bg-black/35 px-5 py-3.5 text-sm font-bold text-warmwhite transition-colors hover:bg-black/55"
            >
              <QrCode className="h-4 w-4 text-champagne" />
              <span>Gate Scanner</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Event & Date Filter Bar */}
      <section
        aria-label="Dashboard filters"
        className="cmp-card flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5"
      >
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1 sm:max-w-xs">
            <label
              htmlFor="dashboard-event-filter"
              className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-charcoal-muted"
            >
              <Filter className="h-3.5 w-3.5 text-burgundy" />
              <span>Event Scope</span>
            </label>
            <select
              id="dashboard-event-filter"
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="cmp-input py-2.5 text-sm"
            >
              <option value="">All Events ({events.length})</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name} ({ev.event_date})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="dashboard-date-from"
              className="mb-1 block text-xs font-bold uppercase tracking-wider text-charcoal-muted"
            >
              From Date
            </label>
            <input
              id="dashboard-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="cmp-input py-2.5 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="dashboard-date-to"
              className="mb-1 block text-xs font-bold uppercase tracking-wider text-charcoal-muted"
            >
              To Date
            </label>
            <input
              id="dashboard-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="cmp-input py-2.5 text-sm"
            />
          </div>
        </div>

        {(selectedEventId || dateFrom || dateTo) && (
          <button
            type="button"
            onClick={() => {
              setSelectedEventId('');
              setDateFrom('');
              setDateTo('');
            }}
            className="cmp-btn-secondary min-h-[42px] px-4 py-2 text-xs"
          >
            Reset Filters
          </button>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-800"
        >
          {error}
        </div>
      )}

      {isLoading && !data ? (
        <div className="cmp-card flex items-center justify-center gap-3 py-16 text-sm font-semibold text-charcoal-muted">
          <Loader2 className="h-5 w-5 animate-spin text-burgundy" />
          <span>Loading real-time Hotel CM Park dashboard...</span>
        </div>
      ) : data ? (
        <>
          <CheckInOverviewSection
            overview={data}
            isRefreshing={isRefreshing}
            onRefresh={() => void refresh()}
          />

          <DashboardCharts
            bookings={data.bookings}
            events={data.events}
            recentLogs={data.recent_logs}
          />

          {/* Recent Bookings Snapshot */}
          <section className="cmp-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-warmwhite px-5 py-4 sm:px-6">
              <div>
                <h3 className="font-display text-lg font-bold text-charcoal">
                  Recent Bookings &amp; Check-in Status
                </h3>
                <p className="text-xs text-charcoal-muted">
                  Showing latest {Math.min(8, data.bookings.length)} of {data.bookings.length}{' '}
                  bookings
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Link
                  to="/events"
                  className="inline-flex items-center gap-1 text-xs font-bold text-charcoal-soft hover:text-burgundy"
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  <span>Events ({data.events.length})</span>
                </Link>
                <Link
                  to="/booking"
                  className="inline-flex items-center gap-1 text-xs font-bold text-burgundy hover:underline"
                >
                  <span>Manage All Bookings</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {data.bookings.length === 0 ? (
              <div className="p-8 text-center text-sm text-charcoal-muted">
                No bookings match the current filter. Create a booking on the{' '}
                <Link to="/booking" className="font-bold text-burgundy underline">
                  Bookings
                </Link>{' '}
                page.
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {data.bookings.slice(0, 8).map((b) => {
                  const status = getBookingCheckInStatus(b);
                  return (
                    <div
                      key={b.id}
                      className="flex flex-col justify-between gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:px-6"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-burgundy">
                            {b.booking_id}
                          </span>
                          <span className="rounded-full border border-stone-200 bg-warmwhite px-2 py-0.5 text-[10px] font-bold uppercase text-charcoal-soft">
                            {b.booking_status ?? 'Confirmed'}
                          </span>
                          <CheckInStatusBadge status={status} size="sm" />
                        </div>
                        <p className="mt-0.5 text-sm font-semibold text-charcoal">
                          {b.customer_name} •{' '}
                          <span className="font-mono font-normal text-charcoal-muted">
                            {maskMobileNumber(b.mobile)}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-4 text-xs font-semibold text-charcoal-soft">
                        <span>
                          Admitted:{' '}
                          <strong className="text-burgundy">
                            {b.admitted_tickets} / {b.total_tickets}
                          </strong>{' '}
                          guests
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : null}
    </main>
  );
}
