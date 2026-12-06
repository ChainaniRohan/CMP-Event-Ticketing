import { useMemo, useState } from 'react';
import { Loader2, QrCode, Search, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CheckInOverviewSection } from '../components/CheckInOverviewSection';
import { CheckInStatusBadge } from '../components/CheckInStatusBadge';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { StaffAccessGate } from '../components/StaffAccessGate';
import { useDashboardData } from '../hooks/useDashboardData';
import { APP_CONFIG } from '../lib/config';
import { authService, ROLE_PERMISSIONS } from '../services/authService';
import type { CheckInStatus } from '../types/booking';
import { getBookingCheckInStatus, maskMobileNumber } from '../utils/formatters';

export function CheckInOverviewPage() {
  const actor = authService.getCurrentActor();
  const canView = !actor || ROLE_PERMISSIONS.canViewDashboardAndReports(actor.role);
  const { data, isLoading, isRefreshing, error, needsUnlock, refresh, markUnlocked } =
    useDashboardData();
  const [statusFilter, setStatusFilter] = useState<'ALL' | CheckInStatus>('ALL');
  const [query, setQuery] = useState('');

  const filteredBookings = useMemo(() => {
    const list = data?.bookings ?? [];
    const q = query.trim().toLowerCase();
    return list.filter((b) => {
      const checkInStatus = getBookingCheckInStatus(b);
      if (statusFilter !== 'ALL' && checkInStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        b.customer_name.toLowerCase().includes(q) ||
        b.booking_id.toLowerCase().includes(q) ||
        b.mobile.includes(q)
      );
    });
  }, [data?.bookings, query, statusFilter]);

  if (APP_CONFIG.isSupabaseConfigured && needsUnlock && canView) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <StaffAccessGate
          role="front_office"
          title="Check-in Overview Access"
          description="Sign in as Front Office or Owner Admin to monitor Live Check-in Overview."
          onUnlocked={markUnlocked}
        />
      </main>
    );
  }

  if (!canView) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="cmp-card space-y-4 p-8">
          <ShieldAlert className="mx-auto h-10 w-10 text-burgundy" />
          <h2 className="font-display text-2xl font-bold text-charcoal">
            Gate Staff Access Mode
          </h2>
          <p className="text-sm text-charcoal-muted">
            Live check-in overview and guest directories are restricted to Front Office and Admin accounts.
          </p>
          <Link to="/scanner" className="cmp-btn-primary w-full">
            <QrCode className="h-4 w-4" />
            <span>Go to Gate Scanner</span>
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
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
          <span>Loading Live Check-in Overview...</span>
        </div>
      ) : data ? (
        <>
          <CheckInOverviewSection
            overview={data}
            isRefreshing={isRefreshing}
            onRefresh={() => void refresh()}
          />

          {/* Booking Check-in Status Directory */}
          <section className="cmp-card overflow-hidden">
            <div className="flex flex-col justify-between gap-4 border-b border-stone-200 bg-warmwhite px-5 py-4 sm:flex-row sm:items-center sm:px-6">
              <div>
                <h3 className="font-display text-xl font-bold text-charcoal">
                  Guest Check-in Status Monitor
                </h3>
                <p className="text-xs text-charcoal-muted">
                  Track Not Checked In, Partially Checked In, and Fully Checked In bookings.
                </p>
              </div>

              <Link to="/scanner" className="cmp-btn-primary text-sm">
                <QrCode className="h-4 w-4" />
                <span>Open Gate Scanner</span>
              </Link>
            </div>

            <div className="flex flex-col gap-3 border-b border-stone-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex flex-wrap gap-2">
                {(['ALL', 'Not Checked In', 'Partially Checked In', 'Fully Checked In'] as const).map(
                  (tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setStatusFilter(tab)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                        statusFilter === tab
                          ? 'border-burgundy bg-burgundy text-warmwhite'
                          : 'border-stone-300 bg-white text-charcoal-soft hover:bg-lightgrey'
                      }`}
                    >
                      {tab === 'ALL' ? 'All Bookings' : tab}
                    </button>
                  )
                )}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search guest or ID..."
                  className="cmp-input py-2 pl-9 text-sm"
                />
              </div>
            </div>

            {filteredBookings.length === 0 ? (
              <div className="p-8 text-center text-sm text-charcoal-muted">
                No bookings match the selected filter.
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {filteredBookings.map((b) => {
                  const status = getBookingCheckInStatus(b);
                  const remaining = Math.max(0, b.total_tickets - b.admitted_tickets);
                  return (
                    <div
                      key={b.id}
                      className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-burgundy">
                            {b.booking_id}
                          </span>
                          <CheckInStatusBadge status={status} size="sm" />
                          <PaymentStatusBadge status={b.payment_status} size="sm" />
                        </div>
                        <p className="mt-1 text-base font-bold text-charcoal">
                          {b.customer_name}{' '}
                          <span className="font-mono text-xs font-normal text-charcoal-muted">
                            ({maskMobileNumber(b.mobile)})
                          </span>
                        </p>
                      </div>

                      <div className="grid grid-cols-3 gap-3 text-center sm:w-72">
                        <div className="rounded-xl bg-warmwhite px-2.5 py-2">
                          <p className="text-[10px] font-bold uppercase text-charcoal-muted">
                            Booked
                          </p>
                          <p className="text-sm font-extrabold text-charcoal">
                            {b.total_tickets}
                          </p>
                        </div>
                        <div className="rounded-xl bg-emerald-50 px-2.5 py-2">
                          <p className="text-[10px] font-bold uppercase text-emerald-900">
                            Entered
                          </p>
                          <p className="text-sm font-extrabold text-emerald-700">
                            {b.admitted_tickets}
                          </p>
                        </div>
                        <div className="rounded-xl bg-amber-50 px-2.5 py-2">
                          <p className="text-[10px] font-bold uppercase text-amber-900">
                            Pending
                          </p>
                          <p className="text-sm font-extrabold text-amber-700">{remaining}</p>
                        </div>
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
