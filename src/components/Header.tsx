import { Calendar, CheckCircle2, FlaskConical, MapPin, QrCode, Ticket } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { APP_CONFIG, EVENT_CONFIG } from '../lib/config';

export function Header() {
  const location = useLocation();
  const isBooking = location.pathname === '/booking' || location.pathname === '/';
  const isScanner = location.pathname === '/scanner';

  return (
    <header className="no-print border-b border-champagne/40 bg-burgundy text-warmwhite shadow-sm">
      <div className="mx-auto max-w-5xl px-4 py-4 sm:px-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          {/* Hotel Brand + Logo Placeholder */}
          <div className="flex items-center gap-3.5">
            <div
              className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl border border-champagne/60 bg-burgundy-dark/80 px-1 text-center"
              title="Hotel CM Park official logo placeholder"
              aria-label="Hotel CM Park logo placeholder"
            >
              <span className="text-[10px] font-semibold uppercase tracking-widest text-champagne-light">
                Logo
              </span>
              <span className="font-display text-sm font-bold leading-tight text-champagne">
                CMP
              </span>
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-champagne-light">
                  {EVENT_CONFIG.hotelName}
                </span>

                {APP_CONFIG.isSupabaseConfigured ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-200">
                    <CheckCircle2 className="h-3 w-3" />
                    LIVE SUPABASE
                  </span>
                ) : (
                  <span
                    data-testid="demo-mode-badge"
                    className="inline-flex items-center gap-1 rounded-full border border-champagne/60 bg-champagne/20 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-champagne-light"
                  >
                    <FlaskConical className="h-3 w-3" />
                    DEMO MODE
                  </span>
                )}
              </div>

              <h1 className="font-display text-xl font-bold tracking-tight text-warmwhite sm:text-2xl">
                {EVENT_CONFIG.eventName}
              </h1>

              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-champagne-light/95 sm:text-sm">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-champagne" />
                  {EVENT_CONFIG.eventDate}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-champagne" />
                  {EVENT_CONFIG.venue}
                </span>
              </div>
            </div>
          </div>

          {/* Role Interface Switcher */}
          <nav
            aria-label="Primary staff interfaces"
            className="grid grid-cols-2 gap-2 rounded-xl bg-burgundy-dark/70 p-1.5 sm:flex sm:items-center"
          >
            <Link
              to="/booking"
              className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ${
                isBooking
                  ? 'bg-champagne text-charcoal shadow-sm'
                  : 'text-warmwhite/90 hover:bg-white/10'
              }`}
            >
              <Ticket className="h-4 w-4" />
              <span>Front Office</span>
            </Link>

            <Link
              to="/scanner"
              className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ${
                isScanner
                  ? 'bg-champagne text-charcoal shadow-sm'
                  : 'text-warmwhite/90 hover:bg-white/10'
              }`}
            >
              <QrCode className="h-4 w-4" />
              <span>Gate Scanner</span>
            </Link>
          </nav>
        </div>
      </div>
    </header>
  );
}
