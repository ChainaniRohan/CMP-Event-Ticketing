import QRCode from 'qrcode';
import hotelLogoUrl from '../assets/hotel-cm-park-logo.jpg';
import rooftopPartyHeroUrl from '../assets/rooftop-party-hero.jpg';
import { EVENT_CONFIG } from '../lib/config';
import type { Booking, HotelEvent } from '../types/booking';
import {
  maskMobileNumber,
  normalizePaymentStatusLabel,
  resolveMealPreference,
} from '../utils/formatters';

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

function wrapLeftTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';

  for (let i = 0; i < words.length; i++) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      lines.push(line);
      line = words[i];
    } else {
      line = testLine;
    }
  }
  if (line) {
    lines.push(line);
  }
  return lines;
}

function wrapCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  startY: number,
  maxWidth: number,
  lineHeight: number
): number {
  const words = text.split(/\s+/);
  let line = '';
  let y = startY;

  for (let i = 0; i < words.length; i++) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, centerX, y);
      line = words[i];
      y += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, centerX, y);
  }
  return y;
}

async function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRooftopPartyPhotoBackdrop(
  ctx: CanvasRenderingContext2D,
  heroImg: HTMLImageElement | null,
  cardX: number,
  cardY: number,
  cardW: number,
  cardH: number
): void {
  if (!heroImg || heroImg.naturalWidth <= 0 || heroImg.naturalHeight <= 0) {
    return;
  }

  const heroH = 720;
  ctx.save();
  // Cover-crop the upper rooftop scene (blue stage beams, warm string lights, 2027 stage, red carpet)
  const srcW = heroImg.naturalWidth;
  const srcH = Math.min(heroImg.naturalHeight, Math.round(srcW * (heroH / cardW) * 1.18));
  const srcY = Math.round(heroImg.naturalHeight * 0.03);

  ctx.globalAlpha = 0.72;
  ctx.drawImage(heroImg, 0, srcY, srcW, srcH, cardX, cardY, cardW, heroH);
  ctx.globalAlpha = 1;

  // Vertical gradient smoothly blending photo into the burgundy card body
  const verticalFade = ctx.createLinearGradient(0, cardY, 0, cardY + heroH);
  verticalFade.addColorStop(0, 'rgba(7, 11, 26, 0.25)');
  verticalFade.addColorStop(0.45, 'rgba(38, 12, 32, 0.45)');
  verticalFade.addColorStop(0.78, 'rgba(70, 17, 37, 0.85)');
  verticalFade.addColorStop(1, 'rgba(42, 12, 26, 1)');
  ctx.fillStyle = verticalFade;
  ctx.fillRect(cardX, cardY, cardW, heroH + 2);

  // Soft center scrim behind logo & event title so typography stays crisp over the stage
  const centerScrim = ctx.createRadialGradient(
    cardX + cardW / 2,
    cardY + 330,
    30,
    cardX + cardW / 2,
    cardY + 340,
    390
  );
  centerScrim.addColorStop(0, 'rgba(7, 10, 22, 0.80)');
  centerScrim.addColorStop(0.55, 'rgba(18, 9, 24, 0.45)');
  centerScrim.addColorStop(1, 'rgba(18, 9, 24, 0)');
  ctx.fillStyle = centerScrim;
  ctx.fillRect(cardX, cardY, cardW, heroH);

  // Subtle celebratory floor ambiance at bottom footer only (never near QR sanctuary)
  const footerStripH = 190;
  const footerTop = cardY + cardH - footerStripH;
  ctx.globalAlpha = 0.16;
  ctx.drawImage(
    heroImg,
    0,
    Math.round(heroImg.naturalHeight * 0.62),
    srcW,
    Math.round(heroImg.naturalHeight * 0.28),
    cardX,
    footerTop,
    cardW,
    footerStripH
  );
  ctx.globalAlpha = 1;
  const footerFade = ctx.createLinearGradient(0, footerTop, 0, cardY + cardH);
  footerFade.addColorStop(0, 'rgba(24, 10, 22, 1)');
  footerFade.addColorStop(0.65, 'rgba(12, 10, 22, 0.72)');
  footerFade.addColorStop(1, 'rgba(7, 9, 20, 0.92)');
  ctx.fillStyle = footerFade;
  ctx.fillRect(cardX, footerTop, cardW, footerStripH);
  ctx.restore();
}

function drawRooftopPartyAtmosphere(
  ctx: CanvasRenderingContext2D,
  cardX: number,
  cardY: number,
  cardW: number,
  cardH: number
): void {
  // 1. Electric Blue Rooftop Stage Lighting Beams (angled spotlights from upper corners)
  ctx.save();
  const leftBeam = ctx.createLinearGradient(cardX, cardY, cardX + cardW * 0.55, cardY + 520);
  leftBeam.addColorStop(0, 'rgba(59, 130, 246, 0.34)');
  leftBeam.addColorStop(0.55, 'rgba(37, 99, 235, 0.12)');
  leftBeam.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = leftBeam;
  ctx.beginPath();
  ctx.moveTo(cardX, cardY);
  ctx.lineTo(cardX + cardW * 0.62, cardY + 520);
  ctx.lineTo(cardX + cardW * 0.22, cardY + 560);
  ctx.closePath();
  ctx.fill();

  const rightBeam = ctx.createLinearGradient(cardX + cardW, cardY, cardX + cardW * 0.45, cardY + 520);
  rightBeam.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
  rightBeam.addColorStop(0.55, 'rgba(37, 99, 235, 0.1)');
  rightBeam.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rightBeam;
  ctx.beginPath();
  ctx.moveTo(cardX + cardW, cardY);
  ctx.lineTo(cardX + cardW * 0.38, cardY + 520);
  ctx.lineTo(cardX + cardW * 0.78, cardY + 560);
  ctx.closePath();
  ctx.fill();

  // 2. Warm Decorative Overhead Festoon String Lights (catenary curve across rooftop sky)
  const stringYBase = cardY + 36;
  ctx.strokeStyle = 'rgba(214, 181, 109, 0.42)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cardX + 20, stringYBase);
  ctx.quadraticCurveTo(cardX + cardW / 2, stringYBase + 62, cardX + cardW - 20, stringYBase);
  ctx.stroke();

  const bulbCount = 15;
  for (let i = 1; i < bulbCount; i++) {
    const t = i / bulbCount;
    const bx = cardX + 20 + (cardW - 40) * t;
    // Quadratic bezier interpolation for catenary height
    const by =
      (1 - t) * (1 - t) * stringYBase +
      2 * (1 - t) * t * (stringYBase + 62) +
      t * t * stringYBase;

    const glow = ctx.createRadialGradient(bx, by, 1, bx, by, 22);
    glow.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
    glow.addColorStop(0.35, 'rgba(251, 191, 36, 0.45)');
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(bx, by, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FEF3C7';
    ctx.beginPath();
    ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Illuminated Rooftop Dance Floor Perspective Horizon (bottom footer background only)
  const floorTop = cardY + cardH - 185;
  const floorBottom = cardY + cardH;
  const centerX = cardX + cardW / 2;

  const floorGlow = ctx.createLinearGradient(0, floorTop, 0, floorBottom);
  floorGlow.addColorStop(0, 'rgba(37, 99, 235, 0)');
  floorGlow.addColorStop(0.6, 'rgba(59, 130, 246, 0.16)');
  floorGlow.addColorStop(1, 'rgba(214, 181, 109, 0.18)');
  ctx.fillStyle = floorGlow;
  ctx.fillRect(cardX, floorTop, cardW, floorBottom - floorTop);

  ctx.strokeStyle = 'rgba(96, 165, 250, 0.18)';
  ctx.lineWidth = 1;
  for (let offset = -5; offset <= 5; offset++) {
    ctx.beginPath();
    ctx.moveTo(centerX + offset * 48, floorTop + 20);
    ctx.lineTo(centerX + offset * 110, floorBottom);
    ctx.stroke();
  }
  for (let row = 0; row < 4; row++) {
    const ry = floorTop + 40 + row * 36;
    ctx.beginPath();
    ctx.moveTo(cardX + 30, ry);
    ctx.lineTo(cardX + cardW - 30, ry);
    ctx.stroke();
  }

  // Subtle celebratory sparks in upper & lower sky (never overlapping QR sanctuary)
  const sparks: Array<[number, number, number, string]> = [
    [cardX + 86, cardY + 170, 3.5, '#FDE68A'],
    [cardX + 142, cardY + 250, 2.5, '#60A5FA'],
    [cardX + cardW - 92, cardY + 185, 3.5, '#FDE68A'],
    [cardX + cardW - 148, cardY + 265, 2.5, '#60A5FA'],
    [cardX + 110, cardY + 420, 3, '#D6B56D'],
    [cardX + cardW - 108, cardY + 430, 3, '#D6B56D'],
    [cardX + 95, cardY + cardH - 135, 3, '#FDE68A'],
    [cardX + cardW - 95, cardY + cardH - 135, 3, '#60A5FA'],
  ];
  for (const [sx, sy, sr, color] of sparks) {
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export const qrService = {
  buildQRPayload(booking: Pick<Booking, 'qr_token'>): string {
    return booking.qr_token;
  },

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
        // Fall through
      }
    }

    if (trimmed.toUpperCase().startsWith('CMP2027:')) {
      return trimmed.slice('CMP2027:'.length).trim();
    }

    return trimmed;
  },

  async generateQRDataURL(payload: string, size = 380): Promise<string> {
    return QRCode.toDataURL(payload, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#111111',
        light: '#FFFFFF',
      },
    });
  },

  /**
   * Renders a rooftop-party-inspired 2027 VIP pass (blue stage lighting, warm festoon
   * string lights, illuminated dance floor accents, deep burgundy & gold branding)
   * with an unblemished pure-white QR sanctuary. Exports PNG or JPG ONLY (no PDF).
   */
  async renderTicketCanvasDataURL(
    booking: Booking,
    eventDetails: Partial<
      Pick<HotelEvent, 'name' | 'event_date' | 'event_timing' | 'start_time' | 'end_time' | 'venue'>
    > = {},
    format: 'image/png' | 'image/jpeg' = 'image/png'
  ): Promise<string> {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready.catch(() => {});
    }

    const width = 1080;
    const height = 1960;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to initialize canvas for digital ticket rendering.');
    }

    const eventName = eventDetails.name || EVENT_CONFIG.eventName;
    const eventDate = eventDetails.event_date || EVENT_CONFIG.eventDate;
    const eventTime =
      eventDetails.start_time && eventDetails.end_time
        ? `${eventDetails.start_time} – ${eventDetails.end_time}`
        : eventDetails.event_timing || EVENT_CONFIG.eventTiming;
    const venue = eventDetails.venue || EVENT_CONFIG.venue;
    const mealPreference = resolveMealPreference(booking);

    // Rooftop Night Sky & Burgundy Backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, '#070B1A');
    bgGrad.addColorStop(0.28, '#1B1130');
    bgGrad.addColorStop(0.55, '#59172D');
    bgGrad.addColorStop(0.84, '#180B19');
    bgGrad.addColorStop(1, '#070914');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const cardX = 44;
    const cardY = 44;
    const cardW = width - 88;
    const cardH = height - 88;

    ctx.save();
    roundRectPath(ctx, cardX, cardY, cardW, cardH, 36);
    const cardBg = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
    cardBg.addColorStop(0, 'rgba(9, 13, 30, 0.96)');
    cardBg.addColorStop(0.35, 'rgba(58, 16, 36, 0.90)');
    cardBg.addColorStop(0.75, 'rgba(24, 10, 22, 0.96)');
    cardBg.addColorStop(1, 'rgba(7, 10, 22, 0.98)');
    ctx.fillStyle = cardBg;
    ctx.fill();

    const goldBorderGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    goldBorderGrad.addColorStop(0, '#F3DFAA');
    goldBorderGrad.addColorStop(0.5, '#D6B56D');
    goldBorderGrad.addColorStop(1, '#B8954A');
    ctx.lineWidth = 4;
    ctx.strokeStyle = goldBorderGrad;
    ctx.stroke();
    ctx.clip();

    // Load rooftop hero photograph + official Hotel CM Park logo in parallel
    const [rooftopHeroImg, logoImg] = await Promise.all([
      loadImageSafe(rooftopPartyHeroUrl),
      loadImageSafe(hotelLogoUrl),
    ]);

    // Real rooftop party photo backdrop + lighting accents (never overlaps QR sanctuary)
    drawRooftopPartyPhotoBackdrop(ctx, rooftopHeroImg, cardX, cardY, cardW, cardH);
    drawRooftopPartyAtmosphere(ctx, cardX, cardY, cardW, cardH);

    // Inner filigree border
    roundRectPath(ctx, cardX + 16, cardY + 16, cardW - 32, cardH - 32, 26);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(214, 181, 109, 0.45)';
    ctx.stroke();

    // Official Hotel CM Park Logo (Natural proportions preserved)
    let afterLogoY = cardY + 130;
    if (logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) {
      const maxLogoH = 205;
      const ratio = logoImg.naturalWidth / logoImg.naturalHeight;
      const drawH = maxLogoH;
      const drawW = Math.round(drawH * ratio);
      const drawX = Math.round(width / 2 - drawW / 2);
      const drawY = cardY + 58;

      roundRectPath(ctx, drawX - 12, drawY - 8, drawW + 24, drawH + 16, 20);
      ctx.fillStyle = '#030303';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(214, 181, 109, 0.8)';
      ctx.stroke();

      ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
      afterLogoY = drawY + drawH + 34;
    }

    // Headline + Hero Event Title with electric blue/gold stage glow
    ctx.textAlign = 'center';
    roundRectPath(ctx, width / 2 - 220, afterLogoY - 12, 440, 38, 19);
    ctx.fillStyle = 'rgba(37, 99, 235, 0.24)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#D6B56D';
    ctx.stroke();

    ctx.fillStyle = '#FEF3C7';
    ctx.font = '700 17px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('YOUR EXCLUSIVE PARTY PASS', width / 2, afterLogoY + 13);

    const heroTitleY = afterLogoY + 84;
    ctx.save();
    ctx.shadowColor = 'rgba(59, 130, 246, 0.72)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#FAF8F4';
    ctx.font = '700 56px "Playfair Display", Georgia, serif';
    wrapCenteredText(ctx, eventName, width / 2, heroTitleY, cardW - 100, 62);
    ctx.restore();

    const metaY = heroTitleY + 44;
    ctx.strokeStyle = 'rgba(214, 181, 109, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(width / 2 - 210, metaY - 16);
    ctx.lineTo(width / 2 + 210, metaY - 16);
    ctx.stroke();

    ctx.fillStyle = '#FDE68A';
    ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(`${eventDate}  •  ${eventTime}`, width / 2, metaY + 18);

    ctx.fillStyle = 'rgba(250, 248, 244, 0.92)';
    ctx.font = '500 21px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(venue, width / 2, metaY + 52);

    // Guest & Booking Details Card
    const insetX = cardX + 44;
    const insetY = metaY + 80;
    const insetW = cardW - 88;
    const insetH = mealPreference ? 330 : 272;

    roundRectPath(ctx, insetX, insetY, insetW, insetH, 24);
    ctx.fillStyle = '#FAF8F4';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#D6B56D';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#5C5C5C';
    ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('BOOKING ID / TICKET ID', insetX + 36, insetY + 42);

    ctx.fillStyle = '#641C32';
    ctx.font = '800 32px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(booking.booking_id, insetX + 36, insetY + 82);

    const statusLabel = normalizePaymentStatusLabel(booking.payment_status).toUpperCase();
    const isPaidStyle =
      booking.payment_status === 'Paid' ||
      booking.payment_status === 'Fully Paid' ||
      booking.payment_status === 'Discounted';
    const isPartialStyle =
      booking.payment_status === 'Partial' || booking.payment_status === 'Partially Paid';
    const badge = isPaidStyle
      ? { bg: '#ECFDF5', border: '#6EE7B7', text: '#065F46' }
      : isPartialStyle
      ? { bg: '#FFFBEB', border: '#FCD34D', text: '#92400E' }
      : { bg: '#FEF2F2', border: '#FCA5A5', text: '#991B1B' };

    const badgeW = 200;
    const badgeH = 40;
    const badgeX = insetX + insetW - 36 - badgeW;
    const badgeY = insetY + 40;

    roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 20);
    ctx.fillStyle = badge.bg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = badge.border;
    ctx.stroke();

    ctx.fillStyle = badge.text;
    ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(statusLabel, badgeX + badgeW / 2, badgeY + 26);

    ctx.strokeStyle = '#E5DEC9';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(insetX + 36, insetY + 106);
    ctx.lineTo(insetX + insetW - 36, insetY + 106);
    ctx.stroke();

    ctx.textAlign = 'left';
    const colRightX = insetX + insetW * 0.57;

    ctx.fillStyle = '#5C5C5C';
    ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('GUEST NAME', insetX + 36, insetY + 144);
    ctx.fillText('NUMBER OF GUESTS', colRightX, insetY + 144);

    ctx.fillStyle = '#202020';
    ctx.font = '700 29px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(booking.customer_name.slice(0, 22), insetX + 36, insetY + 184);

    ctx.fillStyle = '#641C32';
    ctx.font = '800 32px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      `${booking.total_tickets} ${booking.total_tickets === 1 ? 'Guest' : 'Guests'}`,
      colRightX,
      insetY + 184
    );

    ctx.fillStyle = '#5C5C5C';
    ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('CONTACT NUMBER', insetX + 36, insetY + 222);

    ctx.fillStyle = '#202020';
    ctx.font = '600 21px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(maskMobileNumber(booking.mobile), insetX + 36, insetY + 254);

    if (mealPreference) {
      ctx.fillStyle = '#5C5C5C';
      ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText('MEAL PREFERENCE', colRightX, insetY + 222);

      const mealColor =
        mealPreference === 'Veg'
          ? { bg: '#ECFDF5', border: '#6EE7B7', text: '#065F46' }
          : mealPreference === 'Non-Veg'
          ? { bg: '#FEF2F2', border: '#FCA5A5', text: '#991B1B' }
          : { bg: '#FBF6EA', border: '#D6B56D', text: '#641C32' };

      roundRectPath(ctx, colRightX, insetY + 234, 204, 38, 19);
      ctx.fillStyle = mealColor.bg;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = mealColor.border;
      ctx.stroke();

      ctx.fillStyle = mealColor.text;
      ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(mealPreference.toUpperCase(), colRightX + 102, insetY + 259);
    }

    // Perforated Tear Line
    const perfY = insetY + insetH + 30;
    ctx.save();
    ctx.setLineDash([12, 10]);
    ctx.strokeStyle = '#D6B56D';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cardX + 32, perfY);
    ctx.lineTo(cardX + cardW - 32, perfY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#070B1A';
    ctx.beginPath();
    ctx.arc(cardX, perfY, 22, 0, Math.PI * 2);
    ctx.arc(cardX + cardW, perfY, 22, 0, Math.PI * 2);
    ctx.fill();

    // Pure White QR Sanctuary (Zero decorative patterns behind QR)
    const qrSize = 330;
    const qrPad = 28;
    const qrBoxSize = qrSize + qrPad * 2;
    const qrBoxX = width / 2 - qrBoxSize / 2;
    const qrBoxY = perfY + 24;

    roundRectPath(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 26);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#D6B56D';
    ctx.stroke();

    const qrDataUrl = await this.generateQRDataURL(this.buildQRPayload(booking), 460);
    const qrImg = await loadImageSafe(qrDataUrl);
    if (qrImg) {
      ctx.drawImage(qrImg, qrBoxX + qrPad, qrBoxY + qrPad, qrSize, qrSize);
    }

    // Bilingual English + Hindi One-Time-Entry Warning Box (immediately below QR code)
    const warnX = cardX + 44;
    const warnW = cardW - 88;
    const warnPadX = 28;
    const warnTextMaxW = warnW - warnPadX * 2;
    const enLineHeight = 26;
    const hiLineHeight = 28;

    ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
    const enLines = wrapLeftTextLines(
      ctx,
      EVENT_CONFIG.oneTimeEntryNotice.englishBody,
      warnTextMaxW
    );
    ctx.font = '600 19px "Noto Sans Devanagari", "Plus Jakarta Sans", "Nirmala UI", system-ui, sans-serif';
    const hiLines = wrapLeftTextLines(
      ctx,
      EVENT_CONFIG.oneTimeEntryNotice.hindiBody,
      warnTextMaxW
    );

    const warnY = qrBoxY + qrBoxSize + 24;
    const warnH =
      24 + // top padding
      22 + // EN title height
      8 +
      enLines.length * enLineHeight +
      16 + // divider space
      24 + // HI title height
      8 +
      hiLines.length * hiLineHeight +
      16; // bottom padding

    roundRectPath(ctx, warnX, warnY, warnW, warnH, 20);
    ctx.fillStyle = '#FFFBEB';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#F59E0B';
    ctx.stroke();

    // Amber accent bar along left edge
    roundRectPath(ctx, warnX, warnY, 8, warnH, 4);
    ctx.fillStyle = '#D97706';
    ctx.fill();

    let cursorY = warnY + 36;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#78350F';
    ctx.font = '800 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(EVENT_CONFIG.oneTimeEntryNotice.englishTitle, warnX + warnPadX, cursorY);

    cursorY += 28;
    ctx.fillStyle = '#1F2937';
    ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
    for (const line of enLines) {
      ctx.fillText(line, warnX + warnPadX, cursorY);
      cursorY += enLineHeight;
    }

    const divY = cursorY - 6;
    ctx.strokeStyle = '#FCD34D';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(warnX + warnPadX, divY);
    ctx.lineTo(warnX + warnW - warnPadX, divY);
    ctx.stroke();

    cursorY = divY + 28;
    ctx.fillStyle = '#78350F';
    ctx.font = '800 18px "Plus Jakarta Sans", "Noto Sans Devanagari", "Nirmala UI", system-ui, sans-serif';
    ctx.fillText(EVENT_CONFIG.oneTimeEntryNotice.hindiTitle, warnX + warnPadX, cursorY);

    cursorY += 28;
    ctx.fillStyle = '#1F2937';
    ctx.font = '600 19px "Noto Sans Devanagari", "Plus Jakarta Sans", "Nirmala UI", system-ui, sans-serif';
    for (const line of hiLines) {
      ctx.fillText(line, warnX + warnPadX, cursorY);
      cursorY += hiLineHeight;
    }

    // Exact Gate Entry Instruction
    const instrY = warnY + warnH + 38;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FAF8F4';
    ctx.font = '600 21px "Plus Jakarta Sans", system-ui, sans-serif';
    const lastLineY = wrapCenteredText(
      ctx,
      EVENT_CONFIG.gateInstruction,
      width / 2,
      instrY,
      cardW - 110,
      29
    );

    // Bottom Hotel CM Park Branding Footer
    const footerY = Math.max(lastLineY + 50, cardY + cardH - 52);
    ctx.strokeStyle = 'rgba(214, 181, 109, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cardX + 90, footerY - 30);
    ctx.lineTo(cardX + cardW - 90, footerY - 30);
    ctx.stroke();

    ctx.fillStyle = '#D6B56D';
    ctx.font = '700 21px "Playfair Display", Georgia, serif';
    ctx.fillText('HOTEL CM PARK', width / 2, footerY);

    ctx.fillStyle = 'rgba(254, 243, 199, 0.88)';
    ctx.font = '500 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(EVENT_CONFIG.hotelTagline, width / 2, footerY + 26);

    ctx.restore();

    return format === 'image/jpeg'
      ? canvas.toDataURL('image/jpeg', 0.95)
      : canvas.toDataURL('image/png');
  },

  async generateTicketPNGDataURL(
    booking: Booking,
    eventDetails?: Partial<
      Pick<HotelEvent, 'name' | 'event_date' | 'event_timing' | 'start_time' | 'end_time' | 'venue'>
    >
  ): Promise<string> {
    return this.renderTicketCanvasDataURL(booking, eventDetails, 'image/png');
  },

  async generateTicketJPGDataURL(
    booking: Booking,
    eventDetails?: Partial<
      Pick<HotelEvent, 'name' | 'event_date' | 'event_timing' | 'start_time' | 'end_time' | 'venue'>
    >
  ): Promise<string> {
    return this.renderTicketCanvasDataURL(booking, eventDetails, 'image/jpeg');
  },
};
