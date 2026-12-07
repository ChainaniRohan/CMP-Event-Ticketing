import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Clock,
  Download,
  Image as ImageIcon,
  Loader2,
  MapPin,
  PlusCircle,
  Printer,
  Share2,
  Sparkles,
  Utensils,
} from 'lucide-react';
import hotelLogoUrl from '../assets/hotel-cm-park-logo.jpg';
import rooftopPartyHeroUrl from '../assets/rooftop-party-hero.jpg';
import { EVENT_CONFIG } from '../lib/config';
import { qrService } from '../services/qrService';
import type { Booking, HotelEvent } from '../types/booking';
import {
  formatINR,
  getBookingCheckInStatus,
  getPaymentFinancials,
  maskMobileNumber,
  resolveMealPreference,
} from '../utils/formatters';
import { CheckInStatusBadge } from './CheckInStatusBadge';
import { PaymentStatusBadge } from './PaymentStatusBadge';
import { QRCodeDisplay } from './QRCodeDisplay';

interface TicketCardProps {
  booking: Booking;
  eventDetails?: Partial<
    Pick<HotelEvent, 'name' | 'event_date' | 'event_timing' | 'start_time' | 'end_time' | 'venue'>
  >;
  onCreateAnother: () => void;
  createAnotherLabel?: string;
}

export function TicketCard({
  booking,
  eventDetails,
  onCreateAnother,
  createAnotherLabel = 'Create Another Booking',
}: TicketCardProps) {
  const ticketRef = useRef<HTMLElement | null>(null);
  const [downloadingFormat, setDownloadingFormat] = useState<'png' | 'jpg' | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const qrPayload = qrService.buildQRPayload(booking);
  const eventName = eventDetails?.name || EVENT_CONFIG.eventName;
  const eventDate = eventDetails?.event_date || EVENT_CONFIG.eventDate;
  const eventTime =
    eventDetails?.start_time && eventDetails?.end_time
      ? `${eventDetails.start_time} – ${eventDetails.end_time}`
      : eventDetails?.event_timing || EVENT_CONFIG.eventTiming;
  const venue = eventDetails?.venue || EVENT_CONFIG.venue;
  const mealPreference = resolveMealPreference(booking);
  const checkInStatus = getBookingCheckInStatus(booking);
  const financials = getPaymentFinancials(booking);

  const handleDownloadImage = async (format: 'png' | 'jpg') => {
    setDownloadingFormat(format);
    setDownloadError(null);
    try {
      const dataUrl =
        format === 'jpg'
          ? await qrService.generateTicketJPGDataURL(booking, eventDetails)
          : await qrService.generateTicketPNGDataURL(booking, eventDetails);

      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `${booking.booking_id}-Hotel-CM-Park.${format}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : `Unable to export ${format.toUpperCase()} ticket.`
      );
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handleNativeShare = async () => {
    setIsSharing(true);
    setDownloadError(null);
    try {
      const pngDataUrl = await qrService.generateTicketPNGDataURL(booking, eventDetails);
      const blob = await (await fetch(pngDataUrl)).blob();
      const file = new File([blob], `${booking.booking_id}-Hotel-CM-Park.png`, {
        type: 'image/png',
      });

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: `${EVENT_CONFIG.hotelName} – ${eventName}`,
          text: `Booking ${booking.booking_id} for ${booking.customer_name} (${booking.total_tickets} Guests). ${EVENT_CONFIG.gateInstruction}`,
          files: [file],
        });
      } else {
        const link = document.createElement('a');
        link.href = pngDataUrl;
        link.download = `${booking.booking_id}-Hotel-CM-Park.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setDownloadError(err.message || 'Unable to share ticket image.');
      }
    } finally {
      setIsSharing(false);
    }
  };

  const syncDynamicPrintPageSize = useCallback(() => {
    if (typeof document === 'undefined' || !ticketRef.current) return;
    const rect = ticketRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const pageWidthMm = 120;
    const pageHeightMm = Math.max(160, Math.ceil((rect.height / rect.width) * pageWidthMm));
    let styleEl = document.getElementById('cmp-dynamic-print-page') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'cmp-dynamic-print-page';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `
      @page {
        size: ${pageWidthMm}mm ${pageHeightMm}mm;
        margin: 0;
      }
      @media print {
        html, body {
          width: ${pageWidthMm}mm !important;
          min-height: ${pageHeightMm}mm !important;
        }
        .print-only-ticket {
          width: ${pageWidthMm}mm !important;
          max-width: ${pageWidthMm}mm !important;
        }
      }
    `;
  }, []);

  useEffect(() => {
    syncDynamicPrintPageSize();
    if (typeof window === 'undefined') return;
    window.addEventListener('beforeprint', syncDynamicPrintPageSize);
    return () => {
      window.removeEventListener('beforeprint', syncDynamicPrintPageSize);
    };
  }, [syncDynamicPrintPageSize]);

  const handlePrint = () => {
    syncDynamicPrintPageSize();
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Rooftop Party-Themed VIP Invitation Pass */}
      <article
        ref={ticketRef}
        data-testid="digital-ticket-card"
        className="print-only-ticket relative mx-auto max-w-xl overflow-hidden rounded-[30px] border-2 border-champagne bg-gradient-to-b from-[#070B1A] via-[#59172D] to-[#070914] text-warmwhite shadow-ticket"
      >
        {/* Real Hotel CM Park Rooftop Party Hero Backdrop (2027 Edition) */}
        <img
          src={rooftopPartyHeroUrl}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[475px] w-full object-cover object-[50%_24%] opacity-70 sm:h-[510px]"
          style={{
            WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.85) 62%, transparent 100%)',
            maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.85) 62%, transparent 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[480px] bg-gradient-to-b from-[#070B1A]/25 via-[#2C0E22]/50 to-transparent sm:h-[515px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-20 h-60 rounded-full bg-[#070B1A]/65 blur-2xl"
        />

        {/* Rooftop Blue Stage Spotlights + Inner Gold Filigree */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -left-12 h-64 w-64 rounded-full bg-blue-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -right-12 h-64 w-64 rounded-full bg-sky-400/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-3 rounded-[22px] border border-champagne/45"
        />

        {/* Official Hotel CM Park Logo + Party Hero */}
        <div className="relative px-6 pt-7 pb-4 text-center sm:px-8">
          <div className="mb-3 flex justify-center">
            <div className="inline-flex items-center justify-center rounded-2xl border border-champagne/80 bg-[#030303] px-3 py-2 shadow-lg">
              <img
                src={hotelLogoUrl}
                alt="Hotel CM Park Official Logo"
                className="h-28 w-auto object-contain sm:h-32"
              />
            </div>
          </div>

          <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-champagne/80 bg-[#070B1A]/75 px-4 py-1 text-[11px] font-bold uppercase tracking-[0.24em] text-amber-100 shadow-md backdrop-blur-xs">
            <Sparkles className="h-3.5 w-3.5 text-champagne" />
            <span>YOUR EXCLUSIVE PARTY PASS</span>
            <Sparkles className="h-3.5 w-3.5 text-champagne" />
          </div>

          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-warmwhite drop-shadow-[0_3px_14px_rgba(0,0,0,0.85)] sm:text-4xl">
            {eventName}
          </h2>

          <div className="mx-auto my-3 h-px w-48 bg-gradient-to-r from-transparent via-champagne to-transparent" />

          <div className="inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 rounded-2xl border border-champagne/30 bg-[#070B1A]/60 px-4 py-2 text-xs font-semibold text-amber-100 backdrop-blur-xs sm:text-sm">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-champagne" />
              {eventDate}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-champagne" />
              {eventTime}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-champagne" />
              {venue}
            </span>
          </div>
        </div>

        {/* Guest & Booking Inset Card */}
        <div className="relative mx-5 rounded-2xl border-2 border-champagne/75 bg-warmwhite p-5 text-charcoal shadow-inner sm:mx-7 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
                Booking ID / Ticket ID
              </p>
              <p
                data-testid="ticket-booking-id"
                className="mt-0.5 font-mono text-xl font-extrabold tracking-tight text-burgundy sm:text-2xl"
              >
                {booking.booking_id}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PaymentStatusBadge status={booking.payment_status} size="sm" />
              <CheckInStatusBadge status={checkInStatus} size="sm" />
            </div>
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 text-sm sm:gap-x-6">
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
                Guest Name
              </dt>
              <dd className="mt-0.5 text-base font-bold text-charcoal sm:text-lg">
                {booking.customer_name}
              </dd>
            </div>

            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
                Number of Guests
              </dt>
              <dd className="mt-0.5 text-lg font-extrabold text-burgundy">
                {booking.total_tickets} {booking.total_tickets === 1 ? 'Guest' : 'Guests'}
              </dd>
            </div>

            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
                Mobile Number
              </dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold text-charcoal sm:text-base">
                {maskMobileNumber(booking.mobile)}
              </dd>
            </div>

            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-charcoal-muted">
                Amount Received
              </dt>
              <dd className="mt-0.5 text-sm font-semibold text-charcoal sm:text-base">
                {formatINR(booking.amount_received)}
                {financials.remainingBalance !== null && financials.remainingBalance > 0
                  ? ` (Bal: ${formatINR(financials.remainingBalance)})`
                  : ''}
              </dd>
            </div>
          </dl>

          {mealPreference && (
            <div className="mt-4 flex items-center justify-between rounded-xl border border-champagne/60 bg-champagne-muted px-3.5 py-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-charcoal-soft">
                <Utensils className="h-3.5 w-3.5 text-burgundy" />
                Veg / Non-Veg Preference
              </span>
              <span
                className={`rounded-full px-3 py-0.5 font-bold uppercase ${
                  mealPreference === 'Veg'
                    ? 'bg-emerald-100 text-emerald-800'
                    : mealPreference === 'Non-Veg'
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-burgundy text-champagne'
                }`}
              >
                {mealPreference}
              </span>
            </div>
          )}

          {booking.comments && (
            <div className="mt-3 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-xs text-charcoal-soft">
              <span className="font-semibold text-charcoal">Notes: </span>
              {booking.comments}
            </div>
          )}
        </div>

        {/* Perforated Tear Line */}
        <div className="relative my-5 border-t-2 border-dashed border-champagne/70">
          <span className="no-print absolute -left-3.5 -top-3.5 h-7 w-7 rounded-full bg-warmwhite" />
          <span className="no-print absolute -right-3.5 -top-3.5 h-7 w-7 rounded-full bg-warmwhite" />
        </div>

        {/* Dedicated Pure White QR Sanctuary (No Graphics Behind QR) */}
        <div className="relative px-6 pb-5 text-center sm:px-8">
          <div className="inline-block rounded-2xl border-2 border-champagne bg-white p-3.5 shadow-lg">
            <QRCodeDisplay
              value={qrPayload}
              size={220}
              alt={`QR code for booking ${booking.booking_id}`}
            />
          </div>

          <div
            data-testid="one-time-entry-warning"
            className="mx-auto mt-5 max-w-md rounded-2xl border-2 border-amber-400 bg-amber-50/95 px-4 py-3.5 text-left text-charcoal shadow-md"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div className="space-y-2.5 text-xs leading-relaxed sm:text-[13px]">
                <div>
                  <p className="font-extrabold uppercase tracking-wide text-amber-950">
                    {EVENT_CONFIG.oneTimeEntryNotice.englishTitle}
                  </p>
                  <p className="mt-0.5 font-medium text-stone-800">
                    {EVENT_CONFIG.oneTimeEntryNotice.englishBody}
                  </p>
                </div>

                <div className="border-t border-amber-300/80 pt-2" lang="hi">
                  <p className="font-extrabold tracking-wide text-amber-950">
                    {EVENT_CONFIG.oneTimeEntryNotice.hindiTitle}
                  </p>
                  <p className="mt-0.5 font-medium text-stone-800">
                    {EVENT_CONFIG.oneTimeEntryNotice.hindiBody}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <p
            data-testid="gate-entry-instruction"
            className="mx-auto mt-4 max-w-md rounded-xl border border-champagne/40 bg-black/45 px-4 py-3 text-xs font-semibold leading-relaxed text-warmwhite sm:text-sm"
          >
            {EVENT_CONFIG.gateInstruction}
          </p>
        </div>

        {/* Bottom Hotel CM Park Branding Footer */}
        <div className="border-t border-champagne/30 bg-black/55 px-6 py-4 text-center">
          <p className="font-display text-sm font-bold tracking-[0.2em] text-champagne">
            {EVENT_CONFIG.hotelName.toUpperCase()}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-100/85">
            {EVENT_CONFIG.hotelTagline}
          </p>
        </div>
      </article>

      {/* Download PNG / JPG / Share / Print Actions (NO PDF) */}
      <div className="no-print mx-auto max-w-xl space-y-3">
        {downloadError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
          >
            {downloadError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void handleDownloadImage('png')}
            disabled={downloadingFormat !== null || isSharing}
            className="cmp-btn-primary w-full"
          >
            {downloadingFormat === 'png' ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Generating PNG...</span>
              </>
            ) : (
              <>
                <Download className="h-4 w-4" />
                <span>Download Ticket (PNG)</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadImage('jpg')}
            disabled={downloadingFormat !== null || isSharing}
            className="cmp-btn-gold w-full"
          >
            {downloadingFormat === 'jpg' ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Generating JPG...</span>
              </>
            ) : (
              <>
                <ImageIcon className="h-4 w-4" />
                <span>Download Ticket (JPG)</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void handleNativeShare()}
            disabled={downloadingFormat !== null || isSharing}
            className="cmp-btn-secondary w-full"
          >
            {isSharing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Preparing Share...</span>
              </>
            ) : (
              <>
                <Share2 className="h-4 w-4 text-burgundy" />
                <span>Share via WhatsApp / Apps</span>
              </>
            )}
          </button>

          <button type="button" onClick={handlePrint} className="cmp-btn-secondary w-full">
            <Printer className="h-4 w-4" />
            <span>Print Ticket</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onCreateAnother}
          className="cmp-btn-secondary w-full border-champagne bg-champagne-muted/60 text-burgundy-dark hover:bg-champagne-light/40"
        >
          <PlusCircle className="h-5 w-5" />
          <span>{createAnotherLabel}</span>
        </button>

        <p className="text-center text-xs text-charcoal-muted">
          PNG and JPG exports preserve full resolution (1080×1680) and crisp QR scannability for WhatsApp sharing.
        </p>
      </div>
    </div>
  );
}
