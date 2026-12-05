import QRCode from 'qrcode';
import { EVENT_CONFIG } from '../lib/config';
import type { Booking } from '../types/booking';
import { maskMobileNumber } from '../utils/formatters';

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export const qrService = {
  /**
   * Encodes the booking's cryptographically secure qr_token UUID into the QR code.
   * Keeping the payload compact ensures fast, reliable scanning in low-light venues.
   */
  buildQRPayload(booking: Pick<Booking, 'qr_token'>): string {
    return booking.qr_token;
  },

  /**
   * Extracts a QR token or Booking ID from scanned QR text or manual input.
   * Supports raw UUIDs, CMP-2027-XXXX IDs, prefixed strings, or JSON payloads.
   */
  parseQRPayload(rawText: string): string {
    const trimmed = rawText.trim();
    if (!trimmed) return '';

    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        if (typeof parsed.qr_token === 'string' && parsed.qr_token.trim()) {
          return parsed.qr_token.trim();
        }
        if (typeof parsed.token === 'string' && parsed.token.trim()) {
          return parsed.token.trim();
        }
        if (typeof parsed.booking_id === 'string' && parsed.booking_id.trim()) {
          return parsed.booking_id.trim();
        }
      } catch {
        // Fall through to raw trimmed text
      }
    }

    if (trimmed.toUpperCase().startsWith('CMP2027:')) {
      return trimmed.slice('CMP2027:'.length).trim();
    }

    return trimmed;
  },

  async generateQRDataURL(payload: string, size = 320): Promise<string> {
    return QRCode.toDataURL(payload, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#202020',
        light: '#FFFFFF',
      },
    });
  },

  /**
   * Renders a clean, WhatsApp-shareable PNG digital ticket card for the guest.
   */
  async generateTicketPNGDataURL(booking: Booking): Promise<string> {
    const width = 960;
    const height = 1360;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to initialize canvas for PNG ticket generation.');
    }

    // Background warm white
    ctx.fillStyle = '#FAF8F4';
    ctx.fillRect(0, 0, width, height);

    // Outer card shadow & border
    const cardX = 48;
    const cardY = 48;
    const cardW = width - 96;
    const cardH = height - 96;

    ctx.save();
    roundRectPath(ctx, cardX, cardY, cardW, cardH, 32);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#D6B56D';
    ctx.stroke();
    ctx.clip();

    // Burgundy Header Band
    ctx.fillStyle = '#641C32';
    ctx.fillRect(cardX, cardY, cardW, 270);

    // Subtle gold accent strip at bottom of header
    ctx.fillStyle = '#D6B56D';
    ctx.fillRect(cardX, cardY + 262, cardW, 8);

    // Logo placeholder pill
    roundRectPath(ctx, cardX + cardW / 2 - 120, cardY + 34, 240, 42, 21);
    ctx.fillStyle = 'rgba(214, 181, 109, 0.16)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#D6B56D';
    ctx.stroke();

    ctx.fillStyle = '#EAD7AA';
    ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('HOTEL CM PARK', width / 2, cardY + 62);

    // Event Title
    ctx.fillStyle = '#FAF8F4';
    ctx.font = '700 46px "Playfair Display", Georgia, serif';
    ctx.fillText(EVENT_CONFIG.eventName, width / 2, cardY + 142);

    // Date & Venue
    ctx.fillStyle = '#EAD7AA';
    ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(`${EVENT_CONFIG.eventDate}  •  ${EVENT_CONFIG.venue}`, width / 2, cardY + 196);

    // Official Digital Entry Pass subtitle
    ctx.fillStyle = '#FAF8F4';
    ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('OFFICIAL DIGITAL ENTRY PASS', width / 2, cardY + 236);

    // Guest Details Section
    const bodyStartY = cardY + 322;
    ctx.textAlign = 'left';

    // Booking ID badge
    ctx.fillStyle = '#5C5C5C';
    ctx.font = '600 17px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('BOOKING ID', cardX + 56, bodyStartY);

    ctx.fillStyle = '#641C32';
    ctx.font = '700 34px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(booking.booking_id, cardX + 56, bodyStartY + 42);

    // Payment Status Badge (top right of details)
    const statusColors: Record<Booking['payment_status'], { bg: string; border: string; text: string }> = {
      Paid: { bg: '#ECFDF5', border: '#6EE7B7', text: '#065F46' },
      Partial: { bg: '#FFFBEB', border: '#FCD34D', text: '#92400E' },
      Pending: { bg: '#FEF2F2', border: '#FCA5A5', text: '#991B1B' },
    };
    const badge = statusColors[booking.payment_status];
    const badgeW = 166;
    const badgeH = 44;
    const badgeX = cardX + cardW - 56 - badgeW;
    const badgeY = bodyStartY - 6;

    roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 22);
    ctx.fillStyle = badge.bg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = badge.border;
    ctx.stroke();

    ctx.fillStyle = badge.text;
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(booking.payment_status.toUpperCase(), badgeX + badgeW / 2, badgeY + 28);

    // Divider
    ctx.strokeStyle = '#E5E2DC';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cardX + 56, bodyStartY + 72);
    ctx.lineTo(cardX + cardW - 56, bodyStartY + 72);
    ctx.stroke();

    // Detail Grid
    ctx.textAlign = 'left';
    const row1Y = bodyStartY + 120;
    const col2X = cardX + cardW / 2 + 24;

    ctx.fillStyle = '#5C5C5C';
    ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('GUEST NAME', cardX + 56, row1Y);
    ctx.fillText('MOBILE NUMBER', col2X, row1Y);

    ctx.fillStyle = '#202020';
    ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(booking.customer_name.slice(0, 22), cardX + 56, row1Y + 38);
    ctx.fillText(maskMobileNumber(booking.mobile), col2X, row1Y + 38);

    const row2Y = row1Y + 100;
    ctx.fillStyle = '#5C5C5C';
    ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('ADMITS (TOTAL TICKETS)', cardX + 56, row2Y);
    ctx.fillText('VENUE', col2X, row2Y);

    ctx.fillStyle = '#641C32';
    ctx.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      `${booking.total_tickets} ${booking.total_tickets === 1 ? 'Guest' : 'Guests'}`,
      cardX + 56,
      row2Y + 40
    );

    ctx.fillStyle = '#202020';
    ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(EVENT_CONFIG.shortVenue, col2X, row2Y + 38);

    // Perforation dashed divider
    const perfY = row2Y + 86;
    ctx.save();
    ctx.setLineDash([10, 10]);
    ctx.strokeStyle = '#D6B56D';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cardX + 36, perfY);
    ctx.lineTo(cardX + cardW - 36, perfY);
    ctx.stroke();
    ctx.restore();

    // QR Code section
    const qrDataUrl = await this.generateQRDataURL(this.buildQRPayload(booking), 420);
    const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to load generated QR image.'));
      img.src = qrDataUrl;
    });

    const qrBoxSize = 380;
    const qrBoxX = width / 2 - qrBoxSize / 2;
    const qrBoxY = perfY + 40;

    roundRectPath(ctx, qrBoxX - 18, qrBoxY - 18, qrBoxSize + 36, qrBoxSize + 36, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#E5E2DC';
    ctx.stroke();

    ctx.drawImage(qrImg, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);

    // Footer text under QR
    ctx.textAlign = 'center';
    ctx.fillStyle = '#202020';
    ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('SCAN AT GATE FOR ENTRY', width / 2, qrBoxY + qrBoxSize + 64);

    ctx.fillStyle = '#5C5C5C';
    ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      'Group guests arriving separately may scan this same pass until all tickets are redeemed.',
      width / 2,
      qrBoxY + qrBoxSize + 98
    );

    ctx.restore();

    return canvas.toDataURL('image/png');
  },
};
