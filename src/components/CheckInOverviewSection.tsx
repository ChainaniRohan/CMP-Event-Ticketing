import {
  Activity,
  CalendarDays,
  CheckCircle2,
  Clock,
  Hourglass,
  IndianRupee,
  LogOut,
  PhoneCall,
  RefreshCw,
  Ticket,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { DashboardOverview } from '../types/entry';
import { calculateEntryProgress, formatDateTime, formatINR } from '../utils/formatters';

interface CheckInOverviewSectionProps {
  overview: DashboardOverview;
  isRefreshing: boolean;
  onRefresh: () => void;
  showRecentLogs?: boolean;
  showFullManagementMetrics?: boolean;
}

export function CheckInOverviewSection({
  overview,
  isRefreshing,
  onRefresh,
  showRecentLogs = true,
  showFullManagementMetrics = true,
}: CheckInOverviewSectionProps) {
  const { stats, recent_logs } = overview;
  const progressPct = calculateEntryProgress(stats.checked_in_guests, stats.total_guests);

  return (
    <section aria-labelledby="live-checkin-overview-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 ring-4 ring-emerald-100" />
            <h2
              id="live-checkin-overview-heading"
              className="font-display text-2xl font-bold text-charcoal sm:text-3xl"
            >
              Live Check-in &amp; Financial Overview
            </h2>
          </div>
          <p className="mt-0.5 text-sm text-charcoal-muted">
            Real-time event, booking, payment settlement, and guest entry metrics • Synced{' '}
            {formatDateTime(overview.fetched_at)}
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-charcoal transition-colors hover:bg-lightgrey disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>{isRefreshing ? 'Syncing...' : 'Refresh Live'}</span>
        </button>
      </div>

      {/* Overall Event + Booking + Payment Status Cards */}
      {showFullManagementMetrics && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="cmp-card p-4" data-testid="stat-total-events">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
                Total Events
              </p>
              <CalendarDays className="h-4 w-4 text-burgundy" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-charcoal">{stats.total_events}</p>
            <p className="mt-1 text-[11px] text-charcoal-muted">
              {stats.upcoming_events} Up • {stats.ongoing_events} Live • {stats.completed_events} Done
            </p>
          </div>

          <div className="cmp-card p-4" data-testid="stat-total-bookings">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
                Total Bookings
              </p>
              <Ticket className="h-4 w-4 text-burgundy" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-charcoal">{stats.total_bookings}</p>
            <p className="mt-1 text-[11px] text-charcoal-muted">
              {stats.confirmed_bookings} Conf • {stats.pending_bookings} Pend • {stats.cancelled_bookings} Canc
            </p>
          </div>

          <div className="cmp-card border-emerald-200 bg-emerald-50/30 p-4" data-testid="stat-fully-paid-bookings">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                Fully Paid
              </p>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-emerald-700">
              {stats.fully_paid_bookings}
            </p>
            <p className="mt-1 text-[11px] text-emerald-900/70">Active paid bookings</p>
          </div>

          <div className="cmp-card border-amber-200 bg-amber-50/30 p-4" data-testid="stat-partially-paid-bookings">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-900">
                Partially Paid
              </p>
              <Clock className="h-4 w-4 text-amber-600" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-amber-700">
              {stats.partially_paid_bookings}
            </p>
            <p className="mt-1 text-[11px] text-amber-900/70">Balance due at gate</p>
          </div>

          <div className="cmp-card border-rose-200 bg-rose-50/30 p-4" data-testid="stat-pending-payment-bookings">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-900">
                Pending Pay
              </p>
              <XCircle className="h-4 w-4 text-rose-600" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-rose-700">
              {stats.pending_payment_bookings}
            </p>
            <p className="mt-1 text-[11px] text-rose-900/70">Unpaid active bookings</p>
          </div>

          <div className="cmp-card border-champagne/60 bg-champagne-muted/40 p-4" data-testid="stat-amount-received">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-burgundy">
                Received
              </p>
              <IndianRupee className="h-4 w-4 text-burgundy" />
            </div>
            <p className="mt-2 text-xl font-extrabold text-burgundy sm:text-2xl">
              {formatINR(stats.amount_received)}
            </p>
            <p className="mt-1 text-[11px] text-charcoal-muted">
              Due: {stats.bookings_with_total_value > 0 ? formatINR(stats.outstanding_balance) : '—'}
            </p>
          </div>
        </div>
      )}

      {/* Guest Check-in Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div data-testid="stat-total-guests" className="cmp-card border-champagne/40 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-charcoal-muted">
                Total Guests
              </p>
              <p className="mt-2 text-3xl font-extrabold tracking-tight text-charcoal sm:text-4xl">
                {stats.total_guests}
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-burgundy/10 text-burgundy">
              <Users className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-2.5 text-xs text-charcoal-muted">
            Expected guests across active bookings
          </p>
        </div>

        <div data-testid="stat-checked-in" className="cmp-card border-emerald-200 bg-emerald-50/35 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                Checked In
              </p>
              <p className="mt-2 text-3xl font-extrabold tracking-tight text-emerald-700 sm:text-4xl">
                {stats.checked_in_guests}
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <UserCheck className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-2.5 flex items-center gap-1 text-xs text-emerald-900/80">
            <LogOut className="h-3.5 w-3.5" />
            <span>Checked out: {stats.checked_out_guests}</span>
          </p>
        </div>

        <div data-testid="stat-pending-guests" className="cmp-card border-amber-200 bg-amber-50/35 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-900">
                Pending
              </p>
              <p className="mt-2 text-3xl font-extrabold tracking-tight text-amber-700 sm:text-4xl">
                {stats.pending_guests}
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Hourglass className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-2.5 text-xs text-amber-900/80">
            Expected guests yet to arrive
          </p>
        </div>

        <div data-testid="stat-in-process" className="cmp-card border-burgundy/25 bg-burgundy-muted/50 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-burgundy">
                In Process
              </p>
              <p className="mt-2 text-3xl font-extrabold tracking-tight text-burgundy sm:text-4xl">
                {stats.in_process_bookings}
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-burgundy text-champagne">
              <Activity className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-2.5 text-xs text-burgundy-dark/90">
            Partially checked-in bookings
          </p>
        </div>
      </div>

      {/* Entry Progress + Financial Ledger Breakdown + Gate Feed */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="cmp-card p-5 sm:p-6 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal">
                Overall Guest Entry Progress
              </h3>
              <p className="mt-0.5 text-xs text-charcoal-muted">
                {stats.checked_in_guests} of {stats.total_guests} expected guests checked in
              </p>
            </div>
            <span
              data-testid="entry-progress-percentage"
              className="rounded-full bg-burgundy px-3.5 py-1 text-sm font-extrabold text-champagne"
            >
              {progressPct}%
            </span>
          </div>

          <div
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Overall guest entry progress"
            className="mt-4 h-4 w-full overflow-hidden rounded-full bg-stone-200"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-burgundy via-burgundy-light to-champagne transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2.5 border-t border-stone-200 pt-4 text-center sm:gap-4">
            <div className="rounded-xl bg-warmwhite px-3 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal-muted">
                Not Checked In
              </p>
              <p
                data-testid="stat-not-checked-in-bookings"
                className="mt-0.5 text-xl font-extrabold text-charcoal"
              >
                {stats.not_checked_in_bookings}
              </p>
              <p className="text-[11px] text-charcoal-muted">bookings</p>
            </div>

            <div className="rounded-xl bg-amber-50 px-3 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-amber-900">
                Partially Checked In
              </p>
              <p
                data-testid="stat-partially-checked-in-bookings"
                className="mt-0.5 text-xl font-extrabold text-amber-700"
              >
                {stats.in_process_bookings}
              </p>
              <p className="text-[11px] text-amber-900/70">bookings</p>
            </div>

            <div className="rounded-xl bg-emerald-50 px-3 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-900">
                Fully Checked In
              </p>
              <p
                data-testid="stat-fully-checked-in-bookings"
                className="mt-0.5 text-xl font-extrabold text-emerald-700"
              >
                {stats.fully_checked_in_bookings}
              </p>
              <p className="text-[11px] text-emerald-900/70">bookings</p>
            </div>
          </div>

          {showFullManagementMetrics && (
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-stone-200 pt-4 sm:grid-cols-5">
              <div>
                <p className="text-[11px] font-bold uppercase text-charcoal-muted">
                  Active Booking Value
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-charcoal" data-testid="stat-booking-value">
                  {stats.bookings_with_total_value > 0
                    ? formatINR(stats.total_booking_value)
                    : 'Not tracked'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-charcoal-muted">
                  Discounts
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-indigo-700" data-testid="stat-discounts">
                  {formatINR(stats.discount_amount)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-charcoal-muted">
                  Active Collected
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-emerald-700" data-testid="stat-active-collected">
                  {formatINR(stats.amount_received)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-charcoal-muted">
                  Active Outstanding
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-amber-700" data-testid="stat-outstanding-balance">
                  {stats.bookings_with_total_value > 0
                    ? formatINR(stats.outstanding_balance)
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-charcoal-muted">
                  Refunded
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-rose-700" data-testid="stat-refunded">
                  {formatINR(stats.refunded_amount)}
                </p>
              </div>
            </div>
          )}

          {showFullManagementMetrics &&
            (stats.cancelled_bookings > 0 ||
              (stats.refund_due ?? 0) > 0 ||
              stats.refunded_amount > 0) && (
              <div
                data-testid="cancelled-financial-summary"
                className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-xs sm:grid-cols-4"
              >
                <div>
                  <p className="text-[10px] font-bold uppercase text-rose-900">
                    Cancelled Bookings
                  </p>
                  <p className="mt-0.5 font-extrabold text-rose-800">
                    {stats.cancelled_bookings} (Orig: {formatINR(stats.cancelled_booking_value ?? 0)})
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-rose-900">
                    Collected Before Cancel
                  </p>
                  <p className="mt-0.5 font-extrabold text-charcoal">
                    {formatINR(stats.cancelled_collected ?? 0)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-rose-900">
                    Refunded
                  </p>
                  <p className="mt-0.5 font-extrabold text-emerald-700">
                    {formatINR(stats.refunded_amount)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-rose-900">
                    Refund Due
                  </p>
                  <p
                    data-testid="stat-refund-due"
                    className={`mt-0.5 font-extrabold ${
                      (stats.refund_due ?? 0) > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatINR(stats.refund_due ?? 0)}
                  </p>
                </div>
              </div>
            )}
        </div>

        {showRecentLogs && (
          <div className="cmp-card flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-stone-200 bg-warmwhite px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-burgundy" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-charcoal">
                  Recent Gate Entries
                </h3>
              </div>
              <span className="text-xs font-semibold text-charcoal-muted">
                {recent_logs.length} logs
              </span>
            </div>

            {recent_logs.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-charcoal-muted">
                <Ticket className="mb-2 h-7 w-7 text-stone-300" />
                <p>No gate check-ins recorded yet.</p>
              </div>
            ) : (
              <ul className="max-h-[290px] divide-y divide-stone-100 overflow-y-auto">
                {recent_logs.slice(0, 10).map((log) => (
                  <li
                    key={log.id}
                    className="flex items-center justify-between gap-2 px-5 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-charcoal">
                        {log.customer_name || log.booking_id}
                      </p>
                      <p className="font-mono text-[11px] text-burgundy">
                        {log.booking_id}
                        {log.staff_name ? ` • ${log.staff_name}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />+{log.admitted_now}
                      </span>
                      <p className="mt-0.5 text-[10px] text-charcoal-muted">
                        {formatDateTime(log.entry_time)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {showFullManagementMetrics && overview.lead_metrics && (
        <div
          data-testid="dashboard-lead-metrics"
          className="cmp-card space-y-4 border-champagne/60 p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PhoneCall className="h-4 w-4 text-burgundy" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-charcoal">
                Potential Customers &amp; Lead Conversion
              </h3>
            </div>
            <Link
              to="/leads"
              className="text-xs font-bold text-burgundy underline hover:text-burgundy-dark"
            >
              Open Potential Customers CRM →
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            <div className="rounded-xl bg-warmwhite p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-charcoal-muted">Total Leads</p>
              <p className="mt-1 text-xl font-extrabold text-charcoal">
                {overview.lead_metrics.total_leads}
              </p>
            </div>
            <div className="rounded-xl bg-rose-50 p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-rose-800">Hot Leads</p>
              <p className="mt-1 text-xl font-extrabold text-rose-700">
                {overview.lead_metrics.hot_leads}
              </p>
            </div>
            <div className="rounded-xl bg-amber-50 p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-amber-800">Due Today</p>
              <p className="mt-1 text-xl font-extrabold text-amber-700">
                {overview.lead_metrics.due_today}
              </p>
            </div>
            <div className="rounded-xl bg-rose-100/70 p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-rose-900">Overdue</p>
              <p className="mt-1 text-xl font-extrabold text-rose-800">
                {overview.lead_metrics.overdue}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-50 p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-emerald-800">Converted</p>
              <p className="mt-1 text-xl font-extrabold text-emerald-700">
                {overview.lead_metrics.confirmed_leads}
              </p>
            </div>
            <div className="rounded-xl bg-champagne-muted p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-burgundy">Conversion</p>
              <p className="mt-1 text-xl font-extrabold text-burgundy">
                {overview.lead_metrics.conversion_rate}%
              </p>
            </div>
          </div>

          {overview.lead_metrics.staff_stats.length > 0 && (
            <div className="flex flex-wrap gap-2 border-t border-stone-100 pt-3 text-xs">
              <span className="font-bold text-charcoal-muted">Staff Pipeline:</span>
              {overview.lead_metrics.staff_stats.map((st) => (
                <span
                  key={st.staff_name}
                  className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 font-semibold text-charcoal"
                >
                  {st.staff_name}: {st.confirmed}/{st.total} converted
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
