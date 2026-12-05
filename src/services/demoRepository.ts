import { EVENT_CONFIG } from '../lib/config';
import type { Booking, CreateBookingInput } from '../types/booking';
import type { EntryLog, RedeemTicketResult, VerifyTicketResult } from '../types/entry';
import { normalizeIndianMobile, validateAdmissionQuantity } from '../utils/validation';

const BOOKINGS_STORAGE_KEY = 'cmp_nyb_2027_demo_bookings';
const ENTRY_LOGS_STORAGE_KEY = 'cmp_nyb_2027_demo_entry_logs';
const SEQUENCE_STORAGE_KEY = 'cmp_nyb_2027_demo_seq';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memoryFallback = new Map<string, string>();

function getStorage(): StorageLike {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return {
    getItem: (k) => memoryFallback.get(k) ?? null,
    setItem: (k, v) => {
      memoryFallback.set(k, v);
    },
    removeItem: (k) => {
      memoryFallback.delete(k);
    },
  };
}

function generateSecureUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error('Cryptographically secure random generator is unavailable in this environment.');
}

function readBookings(): Booking[] {
  const raw = getStorage().getItem(BOOKINGS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeBookings(bookings: Booking[]): void {
  getStorage().setItem(BOOKINGS_STORAGE_KEY, JSON.stringify(bookings));
}

function readEntryLogs(): EntryLog[] {
  const raw = getStorage().getItem(ENTRY_LOGS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeEntryLogs(logs: EntryLog[]): void {
  getStorage().setItem(ENTRY_LOGS_STORAGE_KEY, JSON.stringify(logs));
}

function getNextBookingSequence(existingBookings: Booking[]): number {
  const storage = getStorage();
  const storedSeq = Number(storage.getItem(SEQUENCE_STORAGE_KEY) ?? '0');

  let maxFromBookings = 0;
  for (const b of existingBookings) {
    const match = /^CMP-2027-(\d+)$/.exec(b.booking_id);
    if (match) {
      const n = Number(match[1]);
      if (n > maxFromBookings) maxFromBookings = n;
    }
  }

  const next = Math.max(storedSeq, maxFromBookings) + 1;
  storage.setItem(SEQUENCE_STORAGE_KEY, String(next));
  return next;
}

// Simple in-process async mutex queue to ensure concurrent demo calls serialize safely
let lockQueue: Promise<void> = Promise.resolve();

function withDemoLock<T>(fn: () => Promise<T> | T): Promise<T> {
  const run = lockQueue.then(() => fn());
  lockQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function findBookingByLookup(bookings: Booking[], lookup: string): Booking | undefined {
  const trimmed = lookup.trim();
  if (!trimmed) return undefined;
  const upper = trimmed.toUpperCase();
  return bookings.find(
    (b) => b.qr_token.toLowerCase() === trimmed.toLowerCase() || b.booking_id.toUpperCase() === upper
  );
}

export const demoRepository = {
  async createBooking(input: CreateBookingInput): Promise<Booking> {
    return withDemoLock(() => {
      const bookings = readBookings();
      const seq = getNextBookingSequence(bookings);
      const bookingId = `${EVENT_CONFIG.bookingPrefix}${String(seq).padStart(4, '0')}`;

      const newBooking: Booking = {
        id: generateSecureUUID(),
        booking_id: bookingId,
        customer_name: input.customer_name.trim(),
        mobile: normalizeIndianMobile(input.mobile),
        total_tickets: input.total_tickets,
        admitted_tickets: 0,
        amount_received: Number.isFinite(input.amount_received) ? input.amount_received : 0,
        payment_status: input.payment_status,
        qr_token: generateSecureUUID(),
        comments: input.comments?.trim() ? input.comments.trim() : null,
        created_at: new Date().toISOString(),
      };

      writeBookings([newBooking, ...bookings]);
      return newBooking;
    });
  },

  async listBookings(): Promise<Booking[]> {
    return readBookings();
  },

  async verifyTicket(lookup: string): Promise<VerifyTicketResult> {
    const trimmed = lookup.trim();
    if (!trimmed) {
      return {
        found: false,
        code: 'INVALID_INPUT',
        message: 'Booking ID or QR token is required.',
      };
    }

    const bookings = readBookings();
    const booking = findBookingByLookup(bookings, trimmed);
    if (!booking) {
      return {
        found: false,
        code: 'TICKET_NOT_FOUND',
        message: 'Invalid or unknown ticket. No matching booking found.',
      };
    }

    const logs = readEntryLogs()
      .filter((l) => l.booking_id === booking.booking_id)
      .sort((a, b) => b.entry_time.localeCompare(a.entry_time));

    return {
      found: true,
      code: 'FOUND',
      booking,
      remaining_tickets: Math.max(0, booking.total_tickets - booking.admitted_tickets),
      last_entry_time: logs[0]?.entry_time ?? null,
      entry_logs: logs,
    };
  },

  async redeemTicket(lookup: string, admitCount: number): Promise<RedeemTicketResult> {
    return withDemoLock(() => {
      const trimmed = lookup.trim();
      if (!trimmed) {
        return {
          success: false,
          code: 'INVALID_INPUT',
          message: 'Booking ID or QR token is required.',
        };
      }

      const bookings = readBookings();
      const idx = bookings.findIndex(
        (b) =>
          b.qr_token.toLowerCase() === trimmed.toLowerCase() ||
          b.booking_id.toUpperCase() === trimmed.toUpperCase()
      );

      if (idx === -1) {
        return {
          success: false,
          code: 'TICKET_NOT_FOUND',
          message: 'Invalid or unknown QR ticket.',
        };
      }

      const booking = bookings[idx];
      const remaining = Math.max(0, booking.total_tickets - booking.admitted_tickets);
      const logs = readEntryLogs();
      const bookingLogs = logs
        .filter((l) => l.booking_id === booking.booking_id)
        .sort((a, b) => b.entry_time.localeCompare(a.entry_time));
      const lastEntryTime = bookingLogs[0]?.entry_time ?? null;

      if (remaining <= 0) {
        return {
          success: false,
          code: 'ALREADY_REDEEMED',
          message: 'ALL TICKETS ALREADY REDEEMED',
          booking,
          remaining_tickets: 0,
          last_entry_time: lastEntryTime,
          entry_logs: bookingLogs,
        };
      }

      const qtyError = validateAdmissionQuantity(admitCount, remaining);
      if (qtyError) {
        return {
          success: false,
          code: admitCount > remaining ? 'EXCEEDS_REMAINING' : 'INVALID_QUANTITY',
          message: qtyError,
          booking,
          remaining_tickets: remaining,
          last_entry_time: lastEntryTime,
          entry_logs: bookingLogs,
        };
      }

      const updatedBooking: Booking = {
        ...booking,
        admitted_tickets: booking.admitted_tickets + admitCount,
      };

      const newLog: EntryLog = {
        id: generateSecureUUID(),
        booking_id: booking.booking_id,
        admitted_now: admitCount,
        entry_time: new Date().toISOString(),
      };

      const nextBookings = [...bookings];
      nextBookings[idx] = updatedBooking;

      const nextLogs = [newLog, ...logs];
      writeBookings(nextBookings);
      writeEntryLogs(nextLogs);

      const updatedBookingLogs = [newLog, ...bookingLogs];

      return {
        success: true,
        code: 'ENTRY_SUCCESSFUL',
        message: 'ENTRY SUCCESSFUL',
        admitted_now: admitCount,
        remaining_tickets: updatedBooking.total_tickets - updatedBooking.admitted_tickets,
        booking: updatedBooking,
        entry_log: newLog,
        last_entry_time: newLog.entry_time,
        entry_logs: updatedBookingLogs,
      };
    });
  },

  clearAll(): void {
    const storage = getStorage();
    storage.removeItem(BOOKINGS_STORAGE_KEY);
    storage.removeItem(ENTRY_LOGS_STORAGE_KEY);
    storage.removeItem(SEQUENCE_STORAGE_KEY);
  },
};
