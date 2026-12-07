import QRCode from 'qrcode';
import hotelLogoUrl from '../assets/hotel-cm-park-logo.jpg';
import rooftopPartyHeroUrl from '../assets/rooftop-party-hero.jpg';
import { EVENT_CONFIG } from '../lib/config';
import type { Booking, HotelEvent } from '../types/booking';
import {
  formatINR,
  getPaymentFinancials,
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
   * Renders a standalone high-resolution 2x pass matching the exact `max-w-xl` (576px)
   * TicketCard preview proportions (1152px wide, zero outer page margin, dynamic exact
   * content height) with sharp white QR sanctuary, full guest/pricing details, and
   * bilingual English + Hindi one-time-entry warning. Exports PNG or JPG cleanly.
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

    const width = 1152; // Exact 2x Retina scale of TicketCard preview (max-w-xl = 576px)
    const cardX = 0;
    const cardY = 0;
    const cardW = width;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = 2400; // temporary measurement height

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
    const financials = getPaymentFinancials(booking);
    const commentsText = booking.comments?.trim() || '';

    // Load rooftop hero photograph + official Hotel CM Park logo in parallel
    const [rooftopHeroImg, logoImg] = await Promise.all([
      loadImageSafe(rooftopPartyHeroUrl),
      loadImageSafe(hotelLogoUrl),
    ]);

    // Pre-calculate vertical layout identically scaled 2x to TicketCard preview
    const logoMaxH = 256; // 2x of sm:h-32 (128px)
    const hasLogo = Boolean(logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0);
    const afterLogoY = hasLogo ? 72 + logoMaxH + 40 : 120;

    ctx.font = '700 68px "Playfair Display", Georgia, serif';
    const titleLines = wrapLeftTextLines(ctx, eventName, cardW - 120);
    const heroTitleY = afterLogoY + 84;
    const heroTitleBottom = heroTitleY + Math.max(0, titleLines.length - 1) * 74;
    const metaY = heroTitleBottom + 44;

    // Guest & Booking Details Inset Card geometry (mx-7 = 56px, p-6 = 48px)
    const insetX = 56;
    const insetW = cardW - 112;
    const metaPillH = 96;
    const insetY = metaY + metaPillH + 38;

    const commentMaxW = insetW - 96;
    ctx.font = '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
    const commentLines = commentsText
      ? wrapLeftTextLines(ctx, `Notes: ${commentsText}`, commentMaxW)
      : [];
    const commentBoxH = commentLines.length > 0 ? commentLines.length * 32 + 34 : 0;

    let insetH = 420; // Header + 2x2 grid (Customer Name / Guests / Mobile / Amount Received)
    if (mealPreference) insetH += 88;
    if (commentBoxH > 0) insetH += commentBoxH + 22;

    const perfY = insetY + insetH + 60;
    const qrSize = 460; // 2x sharp QR display matching TicketCard proportions
    const qrPad = 36;
    const qrBoxSize = qrSize + qrPad * 2;
    const qrBoxY = perfY + 54;

    // Bilingual English + Hindi Warning Card geometry (max-w-md = 448px -> 896px)
    const warnW = 896;
    const warnX = Math.round((width - warnW) / 2);
    const warnPadX = 34;
    const warnTextMaxW = warnW - warnPadX * 2 - 14;
    const enLineHeight = 32;
    const hiLineHeight = 34;

    ctx.font = '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
    const enLines = wrapLeftTextLines(
      ctx,
      EVENT_CONFIG.oneTimeEntryNotice.englishBody,
      warnTextMaxW
    );
    ctx.font = '500 25px "Noto Sans Devanagari", "Plus Jakarta Sans", "Nirmala UI", system-ui, sans-serif';
    const hiLines = wrapLeftTextLines(
      ctx,
      EVENT_CONFIG.oneTimeEntryNotice.hindiBody,
      warnTextMaxW
    );

    const warnY = qrBoxY + qrBoxSize + 38;
    const warnH =
      28 + // top pad
      28 + // EN heading
      8 +
      enLines.length * enLineHeight +
      20 + // divider
      30 + // HI heading
      8 +
      hiLines.length * hiLineHeight +
      24; // bottom pad

    // Gate instruction pill
    ctx.font = '600 25px "Plus Jakarta Sans", system-ui, sans-serif';
    const instrLines = wrapLeftTextLines(ctx, EVENT_CONFIG.gateInstruction, warnW - 64);
    const instrBoxY = warnY + warnH + 34;
    const instrBoxH = instrLines.length * 36 + 38;

    // Footer right beneath QR sanctuary matching TicketCard preview proportions
    const footerTopY = instrBoxY + instrBoxH + 52;
    const footerH = 124;
    const totalHeight = footerTopY + footerH;
    const cardH = totalHeight;

    // Resize canvas cleanly to exact standalone ticket aspect ratio
    canvas.height = totalHeight;

    // Fill outer background (transparent outside rounded corner on PNG; dark corner bleed on JPG)
    if (format === 'image/jpeg') {
      ctx.fillStyle = '#070914';
      ctx.fillRect(0, 0, width, totalHeight);
    } else {
      ctx.clearRect(0, 0, width, totalHeight);
    }

    ctx.save();
    roundRectPath(ctx, cardX, cardY, cardW, cardH, 60);
    const cardBg = ctx.createLinearGradient(0, 0, 0, cardH);
    cardBg.addColorStop(0, '#070B1A');
    cardBg.addColorStop(0.45, '#59172D');
    cardBg.addColorStop(1, '#070914');
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.clip();

    // Rooftop photo backdrop + blue beams + string lights matching preview
    drawRooftopPartyPhotoBackdrop(ctx, rooftopHeroImg, cardX, cardY, cardW, cardH);
    drawRooftopPartyAtmosphere(ctx, cardX, cardY, cardW, cardH);

    // Outer champagne border + inner filigree border
    roundRectPath(ctx, 2, 2, cardW - 4, cardH - 4, 58);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#D6B56D';
    ctx.stroke();

    roundRectPath(ctx, 24, 24, cardW - 48, cardH - 48, 44);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = 'rgba(214, 181, 109, 0.45)';
    ctx.stroke();

    // Official Hotel CM Park Logo (2x natural proportions)
    if (hasLogo && logoImg) {
      const ratio = logoImg.naturalWidth / logoImg.naturalHeight;
      const drawH = logoMaxH;
      const drawW = Math.round(drawH * ratio);
      const drawX = Math.round(width / 2 - drawW / 2);
      const drawY = 72;

      roundRectPath(ctx, drawX - 24, drawY - 14, drawW + 48, drawH + 28, 32);
      ctx.fillStyle = '#030303';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(214, 181, 109, 0.8)';
      ctx.stroke();

      ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
    }

    // Headline pill + Hero Event Title
    ctx.textAlign = 'center';
    roundRectPath(ctx, width / 2 - 245, afterLogoY - 14, 490, 44, 22);
    ctx.fillStyle = 'rgba(7, 11, 26, 0.78)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(214, 181, 109, 0.8)';
    ctx.stroke();

    ctx.fillStyle = '#FEF3C7';
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('YOUR EXCLUSIVE PARTY PASS', width / 2, afterLogoY + 15);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#FAF8F4';
    ctx.font = '700 68px "Playfair Display", Georgia, serif';
    wrapCenteredText(ctx, eventName, width / 2, heroTitleY, cardW - 120, 74);
    ctx.restore();

    ctx.strokeStyle = 'rgba(214, 181, 109, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width / 2 - 190, metaY - 14);
    ctx.lineTo(width / 2 + 190, metaY - 14);
    ctx.stroke();

    // Event Date / Time / Venue pill (2 lines matching TicketCard preview)
    const metaPillW = cardW - 144;
    roundRectPath(ctx, (width - metaPillW) / 2, metaY + 4, metaPillW, metaPillH, 28);
    ctx.fillStyle = 'rgba(7, 11, 26, 0.62)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(214, 181, 109, 0.35)';
    ctx.stroke();

    ctx.fillStyle = '#FEF3C7';
    ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(`${eventDate}  •  ${eventTime}`, width / 2, metaY + 42);
    ctx.fillStyle = 'rgba(254, 243, 199, 0.92)';
    ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(venue, width / 2, metaY + 78);

    // Guest & Booking Inset Card
    roundRectPath(ctx, insetX, insetY, insetW, insetH, 32);
    ctx.fillStyle = '#FAF8F4';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(214, 181, 109, 0.78)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#5C5C5C';
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('BOOKING ID / TICKET ID', insetX + 48, insetY + 52);

    ctx.fillStyle = '#641C32';
    ctx.font = '800 42px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(booking.booking_id, insetX + 48, insetY + 102);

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

    const badgeW = 240;
    const badgeH = 48;
    const badgeX = insetX + insetW - 48 - badgeW;
    const badgeY = insetY + 48;

    roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 24);
    ctx.fillStyle = badge.bg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = badge.border;
    ctx.stroke();

    ctx.fillStyle = badge.text;
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(statusLabel, badgeX + badgeW / 2, badgeY + 31);

    ctx.strokeStyle = '#E7E5E4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(insetX + 48, insetY + 132);
    ctx.lineTo(insetX + insetW - 48, insetY + 132);
    ctx.stroke();

    ctx.textAlign = 'left';
    const colRightX = insetX + insetW * 0.54;

    ctx.fillStyle = '#5C5C5C';
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('GUEST NAME', insetX + 48, insetY + 174);
    ctx.fillText('NUMBER OF GUESTS', colRightX, insetY + 174);

    ctx.fillStyle = '#202020';
    ctx.font = '700 34px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(booking.customer_name.slice(0, 22), insetX + 48, insetY + 216);

    ctx.fillStyle = '#641C32';
    ctx.font = '800 36px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      `${booking.total_tickets} ${booking.total_tickets === 1 ? 'Guest' : 'Guests'}`,
      colRightX,
      insetY + 216
    );

    ctx.fillStyle = '#5C5C5C';
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('MOBILE NUMBER', insetX + 48, insetY + 272);
    ctx.fillText('AMOUNT RECEIVED', colRightX, insetY + 272);

    ctx.fillStyle = '#202020';
    ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(maskMobileNumber(booking.mobile), insetX + 48, insetY + 312);

    const amountText =
      financials.remainingBalance !== null && financials.remainingBalance > 0
        ? `${formatINR(booking.amount_received)} (Bal: ${formatINR(financials.remainingBalance)})`
        : formatINR(booking.amount_received);
    ctx.fillText(amountText.slice(0, 26), colRightX, insetY + 312);

    let extraInsetY = insetY + 344;
    if (mealPreference) {
      roundRectPath(ctx, insetX + 48, extraInsetY, insetW - 96, 68, 20);
      ctx.fillStyle = '#FBF6EA';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = 'rgba(214, 181, 109, 0.65)';
      ctx.stroke();

      ctx.fillStyle = '#404040';
      ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText('VEG / NON-VEG PREFERENCE', insetX + 72, extraInsetY + 42);

      const mealColor =
        mealPreference === 'Veg'
          ? { bg: '#D1FAE5', text: '#065F46' }
          : mealPreference === 'Non-Veg'
          ? { bg: '#FFE4E6', text: '#9F1239' }
          : { bg: '#641C32', text: '#D6B56D' };

      const mealBadgeW = 210;
      const mealBadgeX = insetX + insetW - 72 - mealBadgeW;
      roundRectPath(ctx, mealBadgeX, extraInsetY + 14, mealBadgeW, 40, 20);
      ctx.fillStyle = mealColor.bg;
      ctx.fill();
      ctx.fillStyle = mealColor.text;
      ctx.textAlign = 'center';
      ctx.font = '700 19px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(mealPreference.toUpperCase(), mealBadgeX + mealBadgeW / 2, extraInsetY + 41);
      ctx.textAlign = 'left';

      extraInsetY += 88;
    }

    if (commentLines.length > 0) {
      roundRectPath(ctx, insetX + 48, extraInsetY, insetW - 96, commentBoxH, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#E7E5E4';
      ctx.stroke();

      ctx.fillStyle = '#404040';
      ctx.font = '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
      let cy = extraInsetY + 38;
      for (const cLine of commentLines) {
        ctx.fillText(cLine, insetX + 72, cy);
        cy += 32;
      }
    }

    // Perforated Tear Line
    ctx.save();
    ctx.setLineDash([16, 12]);
    ctx.strokeStyle = 'rgba(214, 181, 109, 0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(28, perfY);
    ctx.lineTo(cardW - 28, perfY);
    ctx.stroke();
    ctx.restore();

    // Pure White QR Sanctuary
    const qrBoxX = Math.round(width / 2 - qrBoxSize / 2);
    roundRectPath(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 32);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#D6B56D';
    ctx.stroke();

    const qrDataUrl = await this.generateQRDataURL(this.buildQRPayload(booking), 520);
    const qrImg = await loadImageSafe(qrDataUrl);
    if (qrImg) {
      ctx.drawImage(qrImg, qrBoxX + qrPad, qrBoxY + qrPad, qrSize, qrSize);
    }

    // Bilingual English + Hindi One-Time-Entry Warning Box (immediately below QR code)
    roundRectPath(ctx, warnX, warnY, warnW, warnH, 28);
    ctx.fillStyle = '#FFFBEB';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#F59E0B';
    ctx.stroke();

    roundRectPath(ctx, warnX, warnY, 10, warnH, 5);
    ctx.fillStyle = '#D97706';
    ctx.fill();

    let cursorY = warnY + 46;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#78350F';
    ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(EVENT_CONFIG.oneTimeEntryNotice.englishTitle, warnX + warnPadX + 6, cursorY);

    cursorY += 34;
    ctx.fillStyle = '#1F2937';
    ctx.font = '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
    for (const line of enLines) {
      ctx.fillText(line, warnX + warnPadX + 6, cursorY);
      cursorY += enLineHeight;
    }

    const divY = cursorY - 6;
    ctx.strokeStyle = '#FCD34D';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(warnX + warnPadX + 6, divY);
    ctx.lineTo(warnX + warnW - warnPadX, divY);
    ctx.stroke();

    cursorY = divY + 38;
    ctx.fillStyle = '#78350F';
    ctx.font = '800 24px "Plus Jakarta Sans", "Noto Sans Devanagari", "Nirmala UI", system-ui, sans-serif';
    ctx.fillText(EVENT_CONFIG.oneTimeEntryNotice.hindiTitle, warnX + warnPadX + 6, cursorY);

    cursorY += 34;
    ctx.fillStyle = '#1F2937';
    ctx.font = '500 25px "Noto Sans Devanagari", "Plus Jakarta Sans", "Nirmala UI", system-ui, sans-serif';
    for (const line of hiLines) {
      ctx.fillText(line, warnX + warnPadX + 6, cursorY);
      cursorY += hiLineHeight;
    }

    // Gate Instruction Pill
    roundRectPath(ctx, warnX, instrBoxY, warnW, instrBoxH, 24);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = 'rgba(214, 181, 109, 0.45)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FAF8F4';
    ctx.font = '600 25px "Plus Jakarta Sans", system-ui, sans-serif';
    wrapCenteredText(ctx, EVENT_CONFIG.gateInstruction, width / 2, instrBoxY + 42, warnW - 64, 36);

    // Bottom Hotel CM Park Branding Footer
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(0, footerTopY, cardW, footerH);

    ctx.strokeStyle = 'rgba(214, 181, 109, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, footerTopY);
    ctx.lineTo(cardW, footerTopY);
    ctx.stroke();

    ctx.fillStyle = '#D6B56D';
    ctx.font = '700 28px "Playfair Display", Georgia, serif';
    ctx.fillText(EVENT_CONFIG.hotelName.toUpperCase(), width / 2, footerTopY + 50);

    ctx.fillStyle = 'rgba(254, 243, 199, 0.88)';
    ctx.font = '500 21px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(EVENT_CONFIG.hotelTagline, width / 2, footerTopY + 84);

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
