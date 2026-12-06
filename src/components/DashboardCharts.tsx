import { useMemo } from 'react';
import { BarChart3, PieChart, TrendingUp, Utensils } from 'lucide-react';
import type { Booking, HotelEvent } from '../types/booking';
import type { DashboardEntryLog } from '../types/entry';
import { resolveMealPreference } from '../utils/formatters';

interface DashboardChartsProps {
  bookings: Booking[];
  events: HotelEvent[];
  recentLogs: DashboardEntryLog[];
}

export function DashboardCharts({ bookings, events, recentLogs }: DashboardChartsProps) {
  const timeSeries = useMemo(() => {
    const map = new Map<
      string,
      { label: string; bookingsCount: number; guestsCount: number; checkInsCount: number }
    >();

    const ensureBucket = (iso: string) => {
      const date = new Date(iso);
      const isInvalid = Number.isNaN(date.getTime());
      const key = isInvalid
        ? 'Unknown'
        : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
            date.getDate()
          ).padStart(2, '0')}`;
      const label = isInvalid
        ? 'Unknown'
        : new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' }).format(date);
      if (!map.has(key)) {
        map.set(key, { label, bookingsCount: 0, guestsCount: 0, checkInsCount: 0 });
      }
      return map.get(key)!;
    };

    const activeBookingIds = new Set<string>();
    for (const b of bookings) {
      if ((b.booking_status ?? 'Confirmed') === 'Cancelled') continue;
      activeBookingIds.add(b.booking_id);
      const bucket = ensureBucket(b.created_at);
      bucket.bookingsCount += 1;
      bucket.guestsCount += b.total_tickets;
    }

    for (const log of recentLogs) {
      if (bookings.length > 0 && !activeBookingIds.has(log.booking_id)) continue;
      const bucket = ensureBucket(log.entry_time);
      bucket.checkInsCount += log.admitted_now;
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-8)
      .map(([, v]) => v);
  }, [bookings, recentLogs]);

  const eventDistribution = useMemo(() => {
    return events.map((ev, index) => {
      const evBookings = bookings.filter((b) =>
        (b.booking_status ?? 'Confirmed') !== 'Cancelled' &&
        (b.event_id ? b.event_id === ev.id : index === 0)
      );
      const guests = evBookings.reduce((s, b) => s + b.total_tickets, 0);
      const admitted = evBookings.reduce((s, b) => s + b.admitted_tickets, 0);
      return {
        id: ev.id,
        name: ev.name,
        bookingsCount: evBookings.length,
        guests,
        admitted,
      };
    });
  }, [bookings, events]);

  const mealDistribution = useMemo(() => {
    let veg = 0;
    let nonVeg = 0;
    let mixed = 0;
    let unspecified = 0;
    for (const b of bookings) {
      if ((b.booking_status ?? 'Confirmed') === 'Cancelled') continue;
      const pref = resolveMealPreference(b);
      if (pref === 'Veg') veg += b.total_tickets;
      else if (pref === 'Non-Veg') nonVeg += b.total_tickets;
      else if (pref === 'Veg & Non-Veg') mixed += b.total_tickets;
      else unspecified += b.total_tickets;
    }
    return { veg, nonVeg, mixed, unspecified, total: veg + nonVeg + mixed + unspecified };
  }, [bookings]);

  const paymentDistribution = useMemo(() => {
    let paid = 0;
    let partial = 0;
    let pending = 0;
    for (const b of bookings) {
      if ((b.booking_status ?? 'Confirmed') === 'Cancelled') continue;
      if (
        b.payment_status === 'Paid' ||
        b.payment_status === 'Fully Paid' ||
        b.payment_status === 'Discounted'
      ) {
        paid += 1;
      } else if (
        b.payment_status === 'Partial' ||
        b.payment_status === 'Partially Paid'
      ) {
        partial += 1;
      } else {
        pending += 1;
      }
    }
    return { paid, partial, pending, total: paid + partial + pending };
  }, [bookings]);

  const maxSeriesValue = Math.max(
    1,
    ...timeSeries.flatMap((d) => [d.guestsCount, d.checkInsCount, d.bookingsCount])
  );
  const maxEventGuests = Math.max(1, ...eventDistribution.map((e) => e.guests));

  return (
    <section aria-label="Analytics and Charts" className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {/* 1. Bookings, Guest Registrations & Check-ins Over Time */}
      <div className="cmp-card p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-burgundy" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal">
              Registrations &amp; Check-ins Over Time
            </h3>
          </div>
          <span className="text-xs text-charcoal-muted">Last {timeSeries.length} active days</span>
        </div>

        {timeSeries.length === 0 ? (
          <p className="py-10 text-center text-xs text-charcoal-muted">
            No booking or check-in activity recorded yet.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap gap-4 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-charcoal">
                <span className="h-2.5 w-2.5 rounded-sm bg-burgundy" />
                Bookings
              </span>
              <span className="inline-flex items-center gap-1.5 text-charcoal">
                <span className="h-2.5 w-2.5 rounded-sm bg-champagne" />
                Registered Guests
              </span>
              <span className="inline-flex items-center gap-1.5 text-charcoal">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" />
                Checked-in Guests
              </span>
            </div>

            <div className="space-y-3">
              {timeSeries.map((day) => (
                <div key={day.label} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold text-charcoal-soft">
                    <span>{day.label}</span>
                    <span>
                      {day.bookingsCount} bk • {day.guestsCount} guests • {day.checkInsCount} in
                    </span>
                  </div>
                  <div className="space-y-1 rounded-lg bg-warmwhite p-1.5">
                    <div
                      className="h-2 rounded-full bg-burgundy transition-all"
                      style={{ width: `${Math.max(4, (day.bookingsCount / maxSeriesValue) * 100)}%` }}
                    />
                    <div
                      className="h-2 rounded-full bg-champagne transition-all"
                      style={{ width: `${Math.max(4, (day.guestsCount / maxSeriesValue) * 100)}%` }}
                    />
                    <div
                      className="h-2 rounded-full bg-emerald-600 transition-all"
                      style={{ width: `${day.checkInsCount > 0 ? Math.max(4, (day.checkInsCount / maxSeriesValue) * 100) : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2. Event-wise Booking Distribution */}
      <div className="cmp-card p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-burgundy" />
          <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal">
            Event-wise Booking Distribution
          </h3>
        </div>

        {eventDistribution.length === 0 ? (
          <p className="py-10 text-center text-xs text-charcoal-muted">
            No events available.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            {eventDistribution.map((ev) => (
              <div key={ev.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-bold text-charcoal">{ev.name}</span>
                  <span className="shrink-0 font-semibold text-charcoal-muted">
                    {ev.bookingsCount} bk • {ev.admitted}/{ev.guests} guests
                  </span>
                </div>
                <div className="h-3.5 w-full overflow-hidden rounded-full bg-stone-200">
                  <div
                    className="h-full rounded-full bg-burgundy transition-all"
                    style={{ width: `${ev.guests > 0 ? (ev.guests / maxEventGuests) * 100 : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Veg vs Non-Veg Distribution */}
      <div className="cmp-card p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Utensils className="h-4 w-4 text-burgundy" />
          <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal">
            Veg &amp; Non-Veg Guest Distribution
          </h3>
        </div>

        {mealDistribution.total === 0 ? (
          <p className="py-8 text-center text-xs text-charcoal-muted">
            No active guest bookings yet.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center">
              <p className="text-[11px] font-bold uppercase text-emerald-900">Veg</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-700">
                {mealDistribution.veg}
              </p>
              <p className="text-[11px] text-emerald-800/80">guests</p>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-center">
              <p className="text-[11px] font-bold uppercase text-rose-900">Non-Veg</p>
              <p className="mt-1 text-2xl font-extrabold text-rose-700">
                {mealDistribution.nonVeg}
              </p>
              <p className="text-[11px] text-rose-800/80">guests</p>
            </div>
            <div className="rounded-xl border border-champagne bg-champagne-muted p-3 text-center">
              <p className="text-[11px] font-bold uppercase text-burgundy">Veg &amp; Non-Veg</p>
              <p className="mt-1 text-2xl font-extrabold text-burgundy">
                {mealDistribution.mixed}
              </p>
              <p className="text-[11px] text-burgundy/80">guests</p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-warmwhite p-3 text-center">
              <p className="text-[11px] font-bold uppercase text-charcoal-muted">Unspecified</p>
              <p className="mt-1 text-2xl font-extrabold text-charcoal">
                {mealDistribution.unspecified}
              </p>
              <p className="text-[11px] text-charcoal-muted">guests</p>
            </div>
          </div>
        )}
      </div>

      {/* 4. Payment Status Distribution */}
      <div className="cmp-card p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <PieChart className="h-4 w-4 text-burgundy" />
          <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal">
            Payment Status Distribution
          </h3>
        </div>

        {paymentDistribution.total === 0 ? (
          <p className="py-8 text-center text-xs text-charcoal-muted">
            No active bookings to summarize payments.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {[
              { label: 'Paid', count: paymentDistribution.paid, color: 'bg-emerald-600' },
              { label: 'Partial', count: paymentDistribution.partial, color: 'bg-amber-500' },
              { label: 'Pending', count: paymentDistribution.pending, color: 'bg-rose-600' },
            ].map((row) => {
              const pct = Math.round((row.count / paymentDistribution.total) * 100);
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-charcoal">{row.label}</span>
                    <span className="text-charcoal-muted">
                      {row.count} bookings ({pct}%)
                    </span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-stone-200">
                    <div
                      className={`h-full rounded-full ${row.color} transition-all`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
