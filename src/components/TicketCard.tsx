import { useState } from 'react';
import {
  Calendar,
  Download,
  Loader2,
  MapPin,
  PlusCircle,
  Printer,
  Share2,
} from 'lucide-react';
import { EVENT_CONFIG } from '../lib/config';
import { qrService } from '../services/qrService';
import type { Booking } from '../types/booking';
import { formatINR, maskMobileNumber } from '../utils/formatters';
import { PaymentStatusBadge } from './PaymentStatusBadge';
import { QRCodeDisplay } from './QRCodeDisplay';

interface TicketCardProps {
  booking: Booking;
  onCreateAnother: () => void;
}

export function TicketCard({ booking, onCreateAnother }: TicketCardProps) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const qrPayload = qrService.buildQRPayload(booking);

  const handleDownloadPNG = async () => {
    setIsDownloading(true);
    setDownloadError(null);
    try {
      const pngDataUrl = await qrService.generateTicketPNGDataURL(booking);
      const link = document.createElement('a');
      link.href = pngDataUrl;
      link.download = `${booking.booking_id}-Hotel-CM-Park.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Unable to export ticket image.'
      );
    } finally {
      setIsDownloading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Printable & Shareable Digital Ticket */}
      <article
        data-testid="digital-ticket-card"
        className="print-only-ticket mx-auto max-w-xl overflow-hidden rounded-3xl border border-champagne/50 bg-white shadow-ticket"
      >
        {/* Burgundy & Champagne Header */}
        <div className="border-b-4 border-champagne bg-burgundy px-6 py-6 text-center text-warmwhite">
          <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-champagne/60 bg-burgundy-dark/70 px-4 py-1">
            <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-champagne-light">
              {EVENT_CONFIG.hotelName}
            </span>
          </div>

          <h2 className="font-display text-2xl font-bold tracking-tight text-warmwhite sm:text-3xl">
            {EVENT_CONFIG.eventName}
          </h2>

          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-medium text-champagne-light sm:text-sm">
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

        {/* Ticket Body */}
        <div className="p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Booking ID
              </p>
              <p
                data-testid="ticket-booking-id"
                className="mt-0.5 font-mono text-2xl font-bold tracking-tight text-burgundy"
              >
                {booking.booking_id}
              </p>
            </div>
            <PaymentStatusBadge status={booking.payment_status} />
          </div>

          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 text-sm sm:gap-x-6">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Guest Name
              </dt>
              <dd className="mt-1 text-base font-bold text-charcoal sm:text-lg">
                {booking.customer_name}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Mobile Number
              </dt>
              <dd className="mt-1 font-mono text-base font-semibold text-charcoal sm:text-lg">
                {maskMobileNumber(booking.mobile)}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Number of Tickets
              </dt>
              <dd className="mt-1 text-lg font-bold text-burgundy">
                {booking.total_tickets} {booking.total_tickets === 1 ? 'Guest' : 'Guests'}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Amount Received
              </dt>
              <dd className="mt-1 text-base font-semibold text-charcoal">
                {formatINR(booking.amount_received)}
              </dd>
            </div>
          </dl>

          {booking.comments && (
            <div className="mt-4 rounded-xl bg-warmwhite px-4 py-3 text-xs text-charcoal-soft">
              <span className="font-semibold text-charcoal">Notes: </span>
              {booking.comments}
            </div>
          )}

          {/* Perforated Divider */}
          <div className="relative my-6 border-t-2 border-dashed border-champagne/70">
            <span className="absolute -left-10 -top-3.5 h-7 w-7 rounded-full bg-warmwhite no-print" />
            <span className="absolute -right-10 -top-3.5 h-7 w-7 rounded-full bg-warmwhite no-print" />
          </div>

          {/* QR Code Centerpiece */}
          <div className="flex flex-col items-center text-center">
            <QRCodeDisplay
              value={qrPayload}
              size={220}
              alt={`QR code for booking ${booking.booking_id}`}
            />

            <p className="mt-4 text-xs font-bold uppercase tracking-[0.16em] text-charcoal">
              Present QR Code at Terrace Cafe Gate
            </p>
            <p className="mt-1 max-w-xs text-xs text-charcoal-muted">
              Supports partial or full group entry. Guests arriving separately can present this same pass.
            </p>
          </div>
        </div>
      </article>

      {/* Download / Print / New Booking Actions */}
      <div className="no-print mx-auto max-w-xl space-y-3">
        {downloadError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
          >
            {downloadError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={handleDownloadPNG}
            disabled={isDownloading}
            className="cmp-btn-primary w-full"
          >
            {isDownloading ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>Preparing PNG...</span>
              </>
            ) : (
              <>
                <Download className="h-5 w-5" />
                <span>Download QR Ticket as PNG</span>
              </>
            )}
          </button>

          <button type="button" onClick={handlePrint} className="cmp-btn-secondary w-full">
            <Printer className="h-5 w-5" />
            <span>Print Ticket</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onCreateAnother}
          className="cmp-btn-gold w-full"
        >
          <PlusCircle className="h-5 w-5" />
          <span>Create Another Booking</span>
        </button>

        <p className="flex items-center justify-center gap-2 pt-1 text-center text-xs text-charcoal-muted">
          <Share2 className="h-3.5 w-3.5 text-burgundy" />
          <span>
            Tip: Download the PNG ticket and share it manually with the guest on WhatsApp.
          </span>
        </p>
      </div>
    </div>
  );
}
