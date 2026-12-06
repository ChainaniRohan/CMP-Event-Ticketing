import { useState, type FormEvent } from 'react';
import {
  Calendar,
  CalendarPlus,
  Clock,
  Edit3,
  IndianRupee,
  Loader2,
  MapPin,
  QrCode,
  ShieldCheck,
  Ticket,
  Users,
  Utensils,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { StaffAccessGate } from '../components/StaffAccessGate';
import { useDashboardData } from '../hooks/useDashboardData';
import { APP_CONFIG, EVENT_CONFIG } from '../lib/config';
import { AccessUnauthorizedError, authService, ROLE_PERMISSIONS } from '../services/authService';
import { dashboardService } from '../services/dashboardService';
import { DEFAULT_DEMO_EVENT } from '../services/demoRepository';
import type { EventStatus, HotelEvent } from '../types/booking';
import { formatINR } from '../utils/formatters';

export function EventsPage() {
  const { data, isLoading, error, needsUnlock, refresh, markUnlocked } = useDashboardData();
  const actor = authService.getCurrentActor();
  const canManage = !actor || ROLE_PERMISSIONS.canManageEvents(actor.role);
  const canView = !actor || ROLE_PERMISSIONS.canViewDashboardAndReports(actor.role);

  const [showForm, setShowForm] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [startTime, setStartTime] = useState('8:00 PM');
  const [endTime, setEndTime] = useState('1:00 AM');
  const [venue, setVenue] = useState('Hotel CM Park');
  const [description, setDescription] = useState('');
  const [capacity, setCapacity] = useState('300');
  const [ticketPrice, setTicketPrice] = useState('0');
  const [vegNonvegEnabled, setVegNonvegEnabled] = useState(true);
  const [allowUnpaidEntry, setAllowUnpaidEntry] = useState(false);
  const [status, setStatus] = useState<EventStatus>('Upcoming');
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  if (APP_CONFIG.isSupabaseConfigured && needsUnlock && canView) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <StaffAccessGate
          role="front_office"
          title="Events Management Access"
          description="Sign in with Front Office or Owner Admin access to view or manage Hotel CM Park events."
          onUnlocked={markUnlocked}
        />
      </main>
    );
  }

  if (!canView) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="cmp-card space-y-4 p-8">
          <ShieldCheck className="mx-auto h-10 w-10 text-burgundy" />
          <h2 className="font-display text-2xl font-bold text-charcoal">
            Gate Staff Access Mode
          </h2>
          <p className="text-sm text-charcoal-muted">
            Event management and capacities are restricted to Front Office and Owner Admin. Use the Gate Scanner for check-ins.
          </p>
          <Link to="/scanner" className="cmp-btn-primary w-full">
            <QrCode className="h-4 w-4" />
            <span>Go to Gate Scanner</span>
          </Link>
        </div>
      </main>
    );
  }

  const events = data?.events && data.events.length > 0 ? data.events : [DEFAULT_DEMO_EVENT];
  const bookings = data?.bookings ?? [];

  const openCreateForm = () => {
    setEditingEventId(null);
    setName('');
    setEventDate('');
    setStartTime('8:00 PM');
    setEndTime('1:00 AM');
    setVenue('Hotel CM Park');
    setDescription('');
    setCapacity('300');
    setTicketPrice('0');
    setVegNonvegEnabled(true);
    setAllowUnpaidEntry(false);
    setStatus('Upcoming');
    setFormError(null);
    setFormSuccess(null);
    setShowForm(true);
  };

  const openEditForm = (ev: HotelEvent) => {
    setEditingEventId(ev.id);
    setName(ev.name);
    setEventDate(ev.event_date);
    setStartTime(ev.start_time || EVENT_CONFIG.startTime);
    setEndTime(ev.end_time || EVENT_CONFIG.endTime);
    setVenue(ev.venue);
    setDescription(ev.description ?? '');
    setCapacity(String(ev.capacity ?? 300));
    setTicketPrice(String(ev.ticket_price ?? 0));
    setVegNonvegEnabled(ev.veg_nonveg_enabled ?? true);
    setAllowUnpaidEntry(ev.allow_unpaid_entry ?? false);
    setStatus(ev.status ?? 'Upcoming');
    setFormError(null);
    setFormSuccess(null);
    setShowForm(true);
  };

  const handleSaveEvent = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const parsedCapacity = Number(capacity);
    const parsedPrice = Number(ticketPrice || '0');
    if (!name.trim() || name.trim().length < 3) {
      setFormError('Event name must be at least 3 characters.');
      return;
    }
    if (!eventDate.trim()) {
      setFormError('Event date is required.');
      return;
    }
    if (!startTime.trim() || !endTime.trim()) {
      setFormError('Start time and end time are required.');
      return;
    }
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1) {
      setFormError('Capacity must be a positive whole number.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setFormError('Ticket price cannot be negative.');
      return;
    }

    setIsSaving(true);
    try {
      if (editingEventId) {
        const updated = await dashboardService.updateEvent({
          id: editingEventId,
          name: name.trim(),
          event_date: eventDate.trim(),
          start_time: startTime.trim(),
          end_time: endTime.trim(),
          venue: venue.trim(),
          description: description.trim(),
          capacity: parsedCapacity,
          ticket_price: parsedPrice,
          veg_nonveg_enabled: vegNonvegEnabled,
          allow_unpaid_entry: allowUnpaidEntry,
          status,
        });
        setFormSuccess(`Event "${updated.name}" updated successfully.`);
      } else {
        const created = await dashboardService.createEvent({
          name: name.trim(),
          event_date: eventDate.trim(),
          start_time: startTime.trim(),
          end_time: endTime.trim(),
          venue: venue.trim(),
          description: description.trim(),
          capacity: parsedCapacity,
          ticket_price: parsedPrice,
          veg_nonveg_enabled: vegNonvegEnabled,
          allow_unpaid_entry: allowUnpaidEntry,
          status,
        });
        setFormSuccess(`Event "${created.name}" created successfully.`);
      }

      setShowForm(false);
      setEditingEventId(null);
      await refresh();
    } catch (err) {
      if (err instanceof AccessUnauthorizedError) {
        setFormError(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : 'Unable to save event.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-charcoal sm:text-3xl">
            Hotel CM Park Events
          </h2>
          <p className="text-sm text-charcoal-muted">
            Manage event schedules, capacities, pricing, gate payment policies, and guest attendance.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => (showForm ? setShowForm(false) : openCreateForm())}
            className="cmp-btn-primary"
          >
            <CalendarPlus className="h-4 w-4" />
            <span>{showForm ? 'Close Form' : 'Create Event'}</span>
          </button>
        )}
      </div>

      {formSuccess && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-sm font-semibold text-emerald-800">
          {formSuccess}
        </div>
      )}

      {showForm && canManage && (
        <div className="cmp-card overflow-hidden">
          <div className="border-b border-champagne/30 bg-champagne-muted/60 px-5 py-4 sm:px-6">
            <h3 className="font-display text-xl font-bold text-charcoal">
              {editingEventId ? 'Edit Event Details' : 'Create New Hotel Event'}
            </h3>
          </div>
          <form onSubmit={handleSaveEvent} className="space-y-4 p-5 sm:p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor="event-name" className="mb-1.5 block text-sm font-semibold text-charcoal">
                  Event Name <span className="text-burgundy">*</span>
                </label>
                <input
                  id="event-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Valentine Gala Night 2027"
                  className="cmp-input"
                />
              </div>

              <div>
                <label htmlFor="event-date" className="mb-1.5 block text-sm font-semibold text-charcoal">
                  Event Date <span className="text-burgundy">*</span>
                </label>
                <input
                  id="event-date"
                  type="text"
                  required
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  placeholder="e.g., 14 February 2027"
                  className="cmp-input"
                />
              </div>

              <div>
                <label htmlFor="event-venue" className="mb-1.5 block text-sm font-semibold text-charcoal">
                  Venue
                </label>
                <input
                  id="event-venue"
                  type="text"
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  placeholder="Terrace Cafe, Hotel CM Park"
                  className="cmp-input"
                />
              </div>

              <div>
                <label htmlFor="event-start-time" className="mb-1.5 block text-sm font-semibold text-charcoal">
                  Start Time <span className="text-burgundy">*</span>
                </label>
                <input
                  id="event-start-time"
                  type="text"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="cmp-input"
                />
              </div>

              <div>
                <label htmlFor="event-end-time" className="mb-1.5 block text-sm font-semibold text-charcoal">
                  End Time <span className="text-burgundy">*</span>
                </label>
                <input
                  id="event-end-time"
                  type="text"
                  required
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="cmp-input"
                />
              </div>

              <div>
                <label htmlFor="event-status" className="mb-1.5 block text-sm font-semibold text-charcoal">
                  Event Status
                </label>
                <select
                  id="event-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as EventStatus)}
                  className="cmp-input"
                >
                  <option value="Upcoming">Upcoming</option>
                  <option value="Ongoing">Ongoing</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>

              <div>
                <label htmlFor="event-capacity" className="mb-1.5 block text-sm font-semibold text-charcoal">
                  Total Capacity <span className="text-burgundy">*</span>
                </label>
                <input
                  id="event-capacity"
                  type="number"
                  min={1}
                  required
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  className="cmp-input"
                />
              </div>

              <div>
                <label htmlFor="event-price" className="mb-1.5 block text-sm font-semibold text-charcoal">
                  Ticket Price (INR)
                </label>
                <input
                  id="event-price"
                  type="number"
                  min={0}
                  value={ticketPrice}
                  onChange={(e) => setTicketPrice(e.target.value)}
                  className="cmp-input"
                />
              </div>

              <div className="flex flex-col justify-end gap-2 pb-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-charcoal">
                  <input
                    type="checkbox"
                    checked={vegNonvegEnabled}
                    onChange={(e) => setVegNonvegEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-stone-300 text-burgundy"
                  />
                  <span>Veg / Non-Veg Options Available</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-charcoal">
                  <input
                    type="checkbox"
                    checked={allowUnpaidEntry}
                    onChange={(e) => setAllowUnpaidEntry(e.target.checked)}
                    className="h-4 w-4 rounded border-stone-300 text-burgundy"
                  />
                  <span>Allow Gate Entry with Unpaid Balance</span>
                </label>
              </div>
            </div>

            <div>
              <label htmlFor="event-description" className="mb-1.5 block text-sm font-semibold text-charcoal">
                Description
              </label>
              <textarea
                id="event-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Event highlights, dining inclusions, or special notes..."
                className="cmp-input min-h-[76px]"
              />
            </div>

            {formError && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
                {formError}
              </div>
            )}

            <div className="flex gap-3">
              <button type="submit" disabled={isSaving} className="cmp-btn-primary">
                {isSaving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Saving Event...</span>
                  </>
                ) : (
                  <span>{editingEventId ? 'Update Event' : 'Save Event'}</span>
                )}
              </button>
              <button type="button" onClick={() => setShowForm(false)} className="cmp-btn-secondary">
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}

      {isLoading && !data ? (
        <div className="cmp-card flex items-center justify-center gap-3 py-14 text-sm font-semibold text-charcoal-muted">
          <Loader2 className="h-5 w-5 animate-spin text-burgundy" />
          <span>Loading events...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {events.map((ev, index) => {
            const eventBookings = bookings.filter(
              (b) =>
                (b.booking_status ?? 'Confirmed') !== 'Cancelled' &&
                (b.event_id ? b.event_id === ev.id : index === 0)
            );
            const totalGuests = eventBookings.reduce((sum, b) => sum + b.total_tickets, 0);
            const checkedInGuests = eventBookings.reduce((sum, b) => sum + b.admitted_tickets, 0);
            const pendingGuests = Math.max(0, totalGuests - checkedInGuests);
            const evStatus = ev.status ?? 'Upcoming';
            const evCap = ev.capacity ?? 300;
            const timeLabel =
              ev.start_time && ev.end_time ? `${ev.start_time} – ${ev.end_time}` : ev.event_timing;

            return (
              <article
                key={ev.id}
                data-testid={`event-card-${ev.slug}`}
                className="cmp-card flex flex-col justify-between overflow-hidden"
              >
                <div>
                  <div className="border-b border-champagne/40 bg-gradient-to-r from-[#12070B] via-burgundy to-[#2C0B17] px-5 py-5 text-warmwhite sm:px-6">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full border border-champagne/60 bg-champagne/20 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-champagne-light">
                        {evStatus}
                      </span>

                      {canManage && (
                        <button
                          type="button"
                          onClick={() => openEditForm(ev)}
                          className="inline-flex items-center gap-1 rounded-lg border border-champagne/40 bg-black/30 px-2.5 py-1 text-xs font-semibold text-champagne-light hover:bg-black/50"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                      )}
                    </div>

                    <h3 className="mt-2 font-display text-2xl font-bold text-warmwhite">
                      {ev.name}
                    </h3>

                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-champagne-light">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-champagne" />
                        {ev.event_date}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-champagne" />
                        {timeLabel}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-champagne" />
                        {ev.venue}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-4 p-5 sm:p-6">
                    {ev.description && <p className="text-sm text-charcoal-soft">{ev.description}</p>}

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-warmwhite px-2.5 py-1 font-semibold text-charcoal">
                        <Users className="h-3.5 w-3.5 text-burgundy" />
                        Capacity: {totalGuests} / {evCap}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-warmwhite px-2.5 py-1 font-semibold text-charcoal">
                        <IndianRupee className="h-3.5 w-3.5 text-burgundy" />
                        {ev.ticket_price && ev.ticket_price > 0
                          ? `${formatINR(ev.ticket_price)} / guest`
                          : 'Custom Pricing'}
                      </span>
                      {(ev.veg_nonveg_enabled ?? true) && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-champagne-muted px-2.5 py-1 font-semibold text-burgundy">
                          <Utensils className="h-3.5 w-3.5" />
                          Veg / Non-Veg
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2.5 py-1 font-semibold text-charcoal-soft">
                        <ShieldCheck className="h-3.5 w-3.5 text-burgundy" />
                        {ev.allow_unpaid_entry ? 'Unpaid Entry Allowed' : 'Settle Balance Before Entry'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <div className="rounded-xl bg-warmwhite p-3">
                        <p className="text-[11px] font-bold uppercase text-charcoal-muted">Bookings</p>
                        <p className="mt-0.5 text-xl font-extrabold text-charcoal">
                          {eventBookings.length}
                        </p>
                      </div>
                      <div className="rounded-xl bg-emerald-50 p-3">
                        <p className="text-[11px] font-bold uppercase text-emerald-900">Checked In</p>
                        <p className="mt-0.5 text-xl font-extrabold text-emerald-700">
                          {checkedInGuests}
                        </p>
                      </div>
                      <div className="rounded-xl bg-amber-50 p-3">
                        <p className="text-[11px] font-bold uppercase text-amber-900">Pending</p>
                        <p className="mt-0.5 text-xl font-extrabold text-amber-700">
                          {pendingGuests}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 border-t border-stone-200 bg-warmwhite/60 p-4">
                  <Link to="/booking" className="cmp-btn-primary text-sm">
                    <Ticket className="h-4 w-4" />
                    <span>Book Tickets</span>
                  </Link>
                  <Link to="/scanner" className="cmp-btn-secondary text-sm">
                    <QrCode className="h-4 w-4" />
                    <span>Gate Scanner</span>
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
