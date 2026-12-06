import { EVENT_CONFIG } from '../lib/config';
import type {
  AppUserRole,
  Booking,
  CreateBookingInput,
  CreateEventInput,
  HotelEvent,
  PaymentStatus,
  PaymentTransaction,
  SettlePaymentInput,
  StaffActivityLog,
  StaffProfile,
  UpdateBookingInput,
  UpdateEventInput,
} from '../types/booking';
import type {
  DashboardEntryLog,
  DashboardOverview,
  EntryLog,
  EntryReversal,
  GuestCheckout,
  RedeemTicketResult,
  VerifyTicketResult,
} from '../types/entry';
import type { ResetDataPreview, ResetExecutionResult } from '../types/reset';
import type {
  CreateOrUpdateLeadInput,
  LeadCallHistory,
  LeadDuplicateMatches,
  LeadListResponse,
  LeadMetricsSummary,
  LogLeadCallInput,
  PotentialCustomer,
} from '../types/leads';
import { getPaymentFinancials } from '../utils/formatters';
import {
  getFollowUpBucket,
  normalizeIndianMobile,
  normalizeLeadMobileKey,
  validateAdmissionQuantity,
} from '../utils/validation';

const BOOKINGS_STORAGE_KEY = 'cmp_nyb_2027_demo_bookings';
const ENTRY_LOGS_STORAGE_KEY = 'cmp_nyb_2027_demo_entry_logs';
const EVENTS_STORAGE_KEY = 'cmp_nyb_2027_demo_events';
const STAFF_STORAGE_KEY = 'cmp_nyb_2027_demo_staff';
const ACTIVITY_STORAGE_KEY = 'cmp_nyb_2027_demo_activity';
const ACTIVE_DEMO_USER_KEY = 'cmp_nyb_2027_demo_active_user';
const PAYMENT_TX_STORAGE_KEY = 'cmp_nyb_2027_demo_payment_tx';
const REVERSALS_STORAGE_KEY = 'cmp_nyb_2027_demo_reversals';
const CHECKOUTS_STORAGE_KEY = 'cmp_nyb_2027_demo_checkouts';
const LEADS_STORAGE_KEY = 'cmp_nyb_2027_demo_leads';
const LEAD_CALLS_STORAGE_KEY = 'cmp_nyb_2027_demo_lead_calls';

export const CMP_DATA_UPDATED_EVENT = 'cmp:data-updated';

const RANDOM_ID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export const DEFAULT_DEMO_EVENT: HotelEvent = {
  id: 'cmp-nyb-2027',
  slug: 'new-year-bash-2027',
  name: EVENT_CONFIG.eventName,
  event_date: EVENT_CONFIG.eventDate,
  start_time: EVENT_CONFIG.startTime,
  end_time: EVENT_CONFIG.endTime,
  event_timing: EVENT_CONFIG.eventTiming,
  venue: EVENT_CONFIG.venue,
  description:
    'New Year Eve celebration at Hotel CM Park featuring dining, music, and curated hospitality.',
  capacity: 300,
  ticket_price: 2000,
  veg_nonveg_enabled: true,
  allow_unpaid_entry: false,
  status: 'Upcoming',
  is_active: true,
  created_at: '2026-12-06T00:00:00.000Z',
};

const DEFAULT_DEMO_STAFF: StaffProfile[] = [
  {
    user_id: 'demo-admin-1',
    email: 'owner@hotelcmpark.demo',
    full_name: 'Hotel Owner (Demo)',
    role: 'admin',
    is_active: true,
    created_at: '2026-12-06T00:00:00.000Z',
  },
  {
    user_id: 'demo-manager-1',
    email: 'manager@hotelcmpark.demo',
    full_name: 'Front Office Manager (Demo)',
    role: 'manager',
    is_active: true,
    created_at: '2026-12-06T00:00:00.000Z',
  },
  {
    user_id: 'demo-gate-1',
    email: 'gate1@hotelcmpark.demo',
    full_name: 'Gate Staff 1 (Demo)',
    role: 'gate_staff',
    is_active: true,
    created_at: '2026-12-06T00:00:00.000Z',
  },
];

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

export function emitDemoDataUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(CMP_DATA_UPDATED_EVENT));
  }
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

function generateRandomBookingId(existingBookings: Booking[]): string {
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('Cryptographically secure random generator is unavailable.');
  }
  const existingSet = new Set(existingBookings.map((b) => b.booking_id.toUpperCase()));

  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let p1 = '';
    let p2 = '';
    for (let i = 0; i < 4; i++) {
      p1 += RANDOM_ID_ALPHABET[bytes[i] % RANDOM_ID_ALPHABET.length];
      p2 += RANDOM_ID_ALPHABET[bytes[i + 4] % RANDOM_ID_ALPHABET.length];
    }
    const candidate = `CMP-${p1}-${p2}`;
    if (!existingSet.has(candidate)) {
      return candidate;
    }
  }
  throw new Error('Unable to generate unique random booking ID.');
}

function derivePaymentStatus(
  totalAmount: number | null | undefined,
  amountReceived: number,
  discountAmount: number,
  refundedAmount: number,
  bookingStatus: string,
  requestedStatus?: PaymentStatus
): PaymentStatus {
  if (bookingStatus === 'Cancelled') {
    if (refundedAmount > 0) {
      return 'Refunded';
    }
    if (amountReceived > 0) {
      if (totalAmount !== null && totalAmount !== undefined) {
        const finalPayable = Math.max(0, totalAmount - discountAmount);
        return amountReceived >= finalPayable ? 'Fully Paid' : 'Partially Paid';
      }
      return requestedStatus ?? 'Paid';
    }
    return totalAmount !== null && totalAmount !== undefined ? 'Unpaid' : 'Pending';
  }
  if (totalAmount === null || totalAmount === undefined) {
    return requestedStatus ?? (amountReceived > 0 ? 'Paid' : 'Pending');
  }
  const finalPayable = Math.max(0, totalAmount - discountAmount);
  if (finalPayable === 0 && discountAmount > 0 && amountReceived === 0) {
    return 'Discounted';
  }
  if (amountReceived >= finalPayable) {
    return 'Fully Paid';
  }
  if (amountReceived > 0) {
    return 'Partially Paid';
  }
  return 'Unpaid';
}

function readJsonArray<T>(key: string, fallback: T[] = []): T[] {
  const raw = getStorage().getItem(key);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : fallback.length > 0 ? fallback : [];
  } catch {
    return fallback;
  }
}

function writeJsonArray<T>(key: string, value: T[]): void {
  getStorage().setItem(key, JSON.stringify(value));
}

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

function recordDemoActivity(
  action: string,
  targetType: string,
  targetId: string | null,
  details?: Record<string, unknown>
): void {
  const actor = demoRepository.getActiveDemoStaff();
  const logs = readJsonArray<StaffActivityLog>(ACTIVITY_STORAGE_KEY);
  const entry: StaffActivityLog = {
    id: generateSecureUUID(),
    staff_user_id: actor.user_id,
    staff_name: actor.full_name,
    staff_role: actor.role,
    action,
    target_type: targetType,
    target_id: targetId,
    details,
    created_at: new Date().toISOString(),
  };
  writeJsonArray(ACTIVITY_STORAGE_KEY, [entry, ...logs].slice(0, 200));
}

export const demoRepository = {
  getStaffList(): StaffProfile[] {
    return readJsonArray<StaffProfile>(STAFF_STORAGE_KEY, DEFAULT_DEMO_STAFF);
  },

  getActiveDemoStaff(): StaffProfile {
    const staff = this.getStaffList();
    const activeId = getStorage().getItem(ACTIVE_DEMO_USER_KEY);
    return (
      staff.find((s) => s.user_id === activeId && s.is_active) ??
      staff.find((s) => s.is_active) ??
      DEFAULT_DEMO_STAFF[0]
    );
  },

  setActiveDemoStaff(userId: string): StaffProfile {
    const staff = this.getStaffList();
    const found = staff.find((s) => s.user_id === userId);
    if (!found) {
      throw new Error('Staff account not found.');
    }
    if (!found.is_active) {
      throw new Error('This staff account is deactivated.');
    }
    getStorage().setItem(ACTIVE_DEMO_USER_KEY, found.user_id);
    emitDemoDataUpdated();
    return found;
  },

  createDemoStaff(input: { email: string; full_name: string; role: AppUserRole }): StaffProfile {
    const staff = this.getStaffList();
    if (staff.some((s) => s.email.toLowerCase() === input.email.trim().toLowerCase())) {
      throw new Error('A staff account with this email already exists.');
    }
    const created: StaffProfile = {
      user_id: generateSecureUUID(),
      email: input.email.trim().toLowerCase(),
      full_name: input.full_name.trim(),
      role: input.role,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    writeJsonArray(STAFF_STORAGE_KEY, [...staff, created]);
    recordDemoActivity('CREATE_STAFF', 'staff', created.email, { role: created.role });
    emitDemoDataUpdated();
    return created;
  },

  updateDemoStaff(input: {
    user_id: string;
    full_name?: string;
    role?: AppUserRole;
    is_active?: boolean;
  }): StaffProfile {
    const staff = this.getStaffList();
    const idx = staff.findIndex((s) => s.user_id === input.user_id);
    if (idx === -1) throw new Error('Staff member not found.');

    const updated: StaffProfile = {
      ...staff[idx],
      ...(input.full_name ? { full_name: input.full_name.trim() } : {}),
      ...(input.role ? { role: input.role } : {}),
      ...(typeof input.is_active === 'boolean' ? { is_active: input.is_active } : {}),
      updated_at: new Date().toISOString(),
    };
    const next = [...staff];
    next[idx] = updated;
    writeJsonArray(STAFF_STORAGE_KEY, next);
    recordDemoActivity('UPDATE_STAFF', 'staff', updated.email, {
      role: updated.role,
      is_active: updated.is_active,
    });
    emitDemoDataUpdated();
    return updated;
  },

  getActivityLogs(): StaffActivityLog[] {
    return readJsonArray<StaffActivityLog>(ACTIVITY_STORAGE_KEY);
  },

  async listEvents(): Promise<HotelEvent[]> {
    return readJsonArray<HotelEvent>(EVENTS_STORAGE_KEY, [DEFAULT_DEMO_EVENT]);
  },

  async createEvent(input: CreateEventInput): Promise<HotelEvent> {
    return withDemoLock(() => {
      const events = readJsonArray<HotelEvent>(EVENTS_STORAGE_KEY, [DEFAULT_DEMO_EVENT]);
      const slugBase = input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const timing =
        input.event_timing?.trim() || `${input.start_time.trim()} – ${input.end_time.trim()}`;
      const newEvent: HotelEvent = {
        id: generateSecureUUID(),
        slug: `${slugBase || 'event'}-${Date.now().toString(36)}`,
        name: input.name.trim(),
        event_date: input.event_date.trim(),
        start_time: input.start_time.trim(),
        end_time: input.end_time.trim(),
        event_timing: timing,
        venue: input.venue.trim() || EVENT_CONFIG.venue,
        description: input.description?.trim() ? input.description.trim() : null,
        capacity: Math.max(1, Number(input.capacity) || 300),
        ticket_price: Math.max(0, Number(input.ticket_price) || 0),
        veg_nonveg_enabled: Boolean(input.veg_nonveg_enabled),
        allow_unpaid_entry: Boolean(input.allow_unpaid_entry),
        status: input.status || 'Upcoming',
        is_active: input.status !== 'Completed' && input.status !== 'Cancelled',
        created_at: new Date().toISOString(),
      };
      writeJsonArray(EVENTS_STORAGE_KEY, [...events, newEvent]);
      recordDemoActivity('CREATE_EVENT', 'event', newEvent.name);
      emitDemoDataUpdated();
      return newEvent;
    });
  },

  async updateEvent(input: UpdateEventInput): Promise<HotelEvent> {
    return withDemoLock(() => {
      const events = readJsonArray<HotelEvent>(EVENTS_STORAGE_KEY, [DEFAULT_DEMO_EVENT]);
      const idx = events.findIndex((e) => e.id === input.id);
      if (idx === -1) throw new Error('Event not found.');
      const existing = events[idx];
      const startTime = input.start_time?.trim() || existing.start_time || EVENT_CONFIG.startTime;
      const endTime = input.end_time?.trim() || existing.end_time || EVENT_CONFIG.endTime;
      const status = input.status ?? existing.status ?? 'Upcoming';

      const updated: HotelEvent = {
        ...existing,
        name: input.name?.trim() || existing.name,
        event_date: input.event_date?.trim() || existing.event_date,
        start_time: startTime,
        end_time: endTime,
        event_timing: input.event_timing?.trim() || `${startTime} – ${endTime}`,
        venue: input.venue?.trim() || existing.venue,
        description:
          input.description !== undefined
            ? input.description.trim() || null
            : existing.description,
        capacity: input.capacity !== undefined ? Math.max(1, input.capacity) : existing.capacity,
        ticket_price:
          input.ticket_price !== undefined
            ? Math.max(0, input.ticket_price)
            : existing.ticket_price,
        veg_nonveg_enabled:
          input.veg_nonveg_enabled !== undefined
            ? input.veg_nonveg_enabled
            : existing.veg_nonveg_enabled,
        allow_unpaid_entry:
          input.allow_unpaid_entry !== undefined
            ? input.allow_unpaid_entry
            : existing.allow_unpaid_entry ?? false,
        status,
        is_active: status !== 'Completed' && status !== 'Cancelled',
      };

      const next = [...events];
      next[idx] = updated;
      writeJsonArray(EVENTS_STORAGE_KEY, next);
      recordDemoActivity('UPDATE_EVENT', 'event', updated.name, { status: updated.status });
      emitDemoDataUpdated();
      return updated;
    });
  },

  async createBooking(input: CreateBookingInput): Promise<Booking> {
    return withDemoLock(() => {
      const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
      const events = readJsonArray<HotelEvent>(EVENTS_STORAGE_KEY, [DEFAULT_DEMO_EVENT]);
      const leads = readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY);

      if (input.source_lead_id) {
        const sourceLead = leads.find((l) => l.id === input.source_lead_id);
        if (!sourceLead) {
          throw new Error('Source lead not found.');
        }
        if (sourceLead.converted_booking_id) {
          throw new Error(`Lead is already converted to booking ${sourceLead.converted_booking_id}.`);
        }
      }
      const targetEventId = input.event_id ?? events[0]?.id ?? DEFAULT_DEMO_EVENT.id;
      const targetEvent = events.find((e) => e.id === targetEventId);

      if (targetEvent?.capacity) {
        const currentGuests = bookings
          .filter(
            (b) =>
              (b.event_id ?? DEFAULT_DEMO_EVENT.id) === targetEvent.id &&
              (b.booking_status ?? 'Confirmed') !== 'Cancelled'
          )
          .reduce((sum, b) => sum + b.total_tickets, 0);

        if (
          (input.booking_status ?? 'Confirmed') !== 'Cancelled' &&
          currentGuests + input.total_tickets > targetEvent.capacity
        ) {
          throw new Error(
            `Event capacity exceeded (${Math.max(0, targetEvent.capacity - currentGuests)} spots remaining).`
          );
        }
      }

      const discountAmount = Math.max(0, Number(input.discount_amount) || 0);
      if (discountAmount > 0 && !input.discount_reason?.trim()) {
        throw new Error('A discount reason is required when applying a discount.');
      }

      if (
        input.payment_status !== 'Paid' &&
        input.payment_status !== 'Partial' &&
        input.payment_status !== 'Pending'
      ) {
        throw new Error('Payment status must be Paid, Partial, or Pending.');
      }

      const bookingId = generateRandomBookingId(bookings);
      const totalAmount =
        input.total_amount !== undefined && input.total_amount !== null
          ? Number(input.total_amount)
          : targetEvent?.ticket_price
          ? targetEvent.ticket_price * input.total_tickets
          : null;
      const received = Number.isFinite(input.amount_received) ? input.amount_received : 0;
      const bStatus = input.booking_status ?? 'Confirmed';
      const derivedPaymentStatus = derivePaymentStatus(
        totalAmount,
        received,
        discountAmount,
        0,
        bStatus,
        input.payment_status
      );

      const actor = this.getActiveDemoStaff();
      const now = new Date().toISOString();

      const newBooking: Booking = {
        id: generateSecureUUID(),
        booking_id: bookingId,
        customer_name: input.customer_name.trim(),
        mobile: normalizeIndianMobile(input.mobile),
        total_tickets: input.total_tickets,
        admitted_tickets: 0,
        checked_out_tickets: 0,
        amount_received: received,
        total_amount: totalAmount,
        discount_amount: discountAmount,
        discount_reason: input.discount_reason?.trim() || null,
        refunded_amount: 0,
        payment_status: derivedPaymentStatus,
        booking_status: bStatus,
        qr_token: generateSecureUUID(),
        comments: input.comments?.trim() ? input.comments.trim() : null,
        meal_preference: input.meal_preference ?? null,
        event_id: targetEventId,
        created_at: now,
        updated_at: now,
      };

      writeJsonArray(BOOKINGS_STORAGE_KEY, [newBooking, ...bookings]);

      const txs = readJsonArray<PaymentTransaction>(PAYMENT_TX_STORAGE_KEY);
      const newTxs: PaymentTransaction[] = [];
      if (received > 0) {
        newTxs.push({
          id: generateSecureUUID(),
          booking_id: bookingId,
          transaction_type: 'payment',
          amount: received,
          payment_method: input.payment_method ?? 'Cash',
          transaction_ref: input.transaction_ref?.trim() || null,
          reason: 'Initial booking payment',
          staff_user_id: actor.user_id,
          staff_name: actor.full_name,
          staff_role: actor.role,
          created_at: now,
        });
      }
      if (discountAmount > 0) {
        newTxs.push({
          id: generateSecureUUID(),
          booking_id: bookingId,
          transaction_type: 'discount',
          amount: discountAmount,
          payment_method: 'Adjustment',
          transaction_ref: null,
          reason: input.discount_reason?.trim() || 'Booking discount',
          staff_user_id: actor.user_id,
          staff_name: actor.full_name,
          staff_role: actor.role,
          created_at: now,
        });
      }
      if (newTxs.length > 0) {
        writeJsonArray(PAYMENT_TX_STORAGE_KEY, [...newTxs, ...txs]);
      }

      recordDemoActivity('CREATE_BOOKING', 'booking', newBooking.booking_id, {
        customer_name: newBooking.customer_name,
        total_tickets: newBooking.total_tickets,
      });

      if (input.source_lead_id) {
        const targetIdx = leads.findIndex((l) => l.id === input.source_lead_id);
        if (targetIdx >= 0) {
          leads[targetIdx] = {
            ...leads[targetIdx],
            lead_status: 'Confirmed',
            converted_booking_id: newBooking.booking_id,
            converted_at: now,
            last_contacted_at: now,
            updated_at: now,
          };
          writeJsonArray(LEADS_STORAGE_KEY, leads);

          const callHistory = readJsonArray<LeadCallHistory>(LEAD_CALLS_STORAGE_KEY);
          const convCall: LeadCallHistory = {
            id: generateSecureUUID(),
            lead_id: input.source_lead_id,
            call_type: 'Follow-up Note',
            call_outcome: 'Confirmed Booking',
            discussion_notes: `Converted lead to booking ${newBooking.booking_id}.`,
            staff_user_id: actor.user_id,
            staff_name: actor.full_name,
            created_at: now,
          };
          writeJsonArray(LEAD_CALLS_STORAGE_KEY, [convCall, ...callHistory]);
          recordDemoActivity('CONVERT_LEAD_TO_BOOKING', 'lead', input.source_lead_id, {
            booking_id: newBooking.booking_id,
          });
        }
      }

      emitDemoDataUpdated();
      return newBooking;
    });
  },

  async updateBooking(input: UpdateBookingInput): Promise<Booking> {
    return withDemoLock(() => {
      const rawInput = input as UpdateBookingInput & {
        amount_received?: unknown;
        payment_status?: unknown;
        refunded_amount?: unknown;
        discount_amount?: unknown;
      };
      if (
        rawInput.amount_received !== undefined ||
        rawInput.payment_status !== undefined ||
        rawInput.refunded_amount !== undefined ||
        rawInput.discount_amount !== undefined
      ) {
        throw new Error(
          'Direct payment, discount, refund, or payment_status modifications are not permitted on updateBooking. Use settlePayment so all financial changes are recorded in payment_transactions.'
        );
      }

      const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
      const idx = bookings.findIndex((b) => b.booking_id === input.booking_id);
      if (idx === -1) throw new Error(`Booking ${input.booking_id} not found.`);

      const existing = bookings[idx];
      if (input.booking_status === 'Cancelled' && (existing.booking_status ?? 'Confirmed') === 'Cancelled') {
        throw new Error(`Booking ${existing.booking_id} is already cancelled.`);
      }
      const actor = this.getActiveDemoStaff();
      const nextTickets =
        input.total_tickets !== undefined ? input.total_tickets : existing.total_tickets;
      if (nextTickets < 1) throw new Error('Number of tickets must be at least 1.');
      if (nextTickets < existing.admitted_tickets) {
        throw new Error(
          `Cannot reduce tickets below already admitted count (${existing.admitted_tickets}). Use an authorized Check-in Reversal first.`
        );
      }

      const nextTotal =
        input.total_amount !== undefined ? input.total_amount : existing.total_amount;
      if (nextTotal !== null && nextTotal !== undefined && nextTotal < 0) {
        throw new Error('Total booking value cannot be negative.');
      }
      const nextBookingStatus = input.booking_status ?? existing.booking_status ?? 'Confirmed';
      const isCancellingNow =
        nextBookingStatus === 'Cancelled' && (existing.booking_status ?? 'Confirmed') !== 'Cancelled';
      const nowIso = new Date().toISOString();

      const updated: Booking = {
        ...existing,
        customer_name:
          input.customer_name !== undefined ? input.customer_name.trim() : existing.customer_name,
        mobile:
          input.mobile !== undefined ? normalizeIndianMobile(input.mobile) : existing.mobile,
        total_tickets: nextTickets,
        total_amount: nextTotal,
        payment_status: derivePaymentStatus(
          nextTotal,
          existing.amount_received,
          existing.discount_amount ?? 0,
          existing.refunded_amount ?? 0,
          nextBookingStatus,
          existing.payment_status
        ),
        booking_status: nextBookingStatus,
        meal_preference:
          input.meal_preference !== undefined ? input.meal_preference : existing.meal_preference,
        comments:
          input.comments !== undefined ? input.comments.trim() || null : existing.comments,
        cancelled_at: isCancellingNow ? nowIso : existing.cancelled_at ?? null,
        cancelled_by_user_id: isCancellingNow ? actor.user_id : existing.cancelled_by_user_id ?? null,
        cancelled_by_name: isCancellingNow ? actor.full_name : existing.cancelled_by_name ?? null,
        cancellation_reason: isCancellingNow
          ? input.cancellation_reason?.trim() || 'Cancelled by management'
          : existing.cancellation_reason ?? null,
        updated_at: nowIso,
      };

      const next = [...bookings];
      next[idx] = updated;
      writeJsonArray(BOOKINGS_STORAGE_KEY, next);
      recordDemoActivity(
        updated.booking_status === 'Cancelled' && existing.booking_status !== 'Cancelled'
          ? 'CANCEL_BOOKING'
          : 'UPDATE_BOOKING',
        'booking',
        updated.booking_id,
        { booking_status: updated.booking_status, total_tickets: updated.total_tickets }
      );
      emitDemoDataUpdated();
      return updated;
    });
  },

  async settlePayment(input: SettlePaymentInput): Promise<{
    success: boolean;
    duplicate_prevented?: boolean;
    booking: Booking;
    transaction: PaymentTransaction;
  }> {
    return withDemoLock(() => {
      const actor = this.getActiveDemoStaff();
      if (
        (input.transaction_type === 'discount' ||
          input.transaction_type === 'waiver' ||
          input.transaction_type === 'refund') &&
        actor.role !== 'admin' &&
        actor.role !== 'manager'
      ) {
        throw new Error('Only Admin or Manager can approve discounts, waivers, or refunds.');
      }

      if (
        (input.transaction_type === 'discount' ||
          input.transaction_type === 'waiver' ||
          input.transaction_type === 'refund') &&
        (!input.reason || input.reason.trim().length < 2)
      ) {
        throw new Error('A mandatory reason is required for discounts, waivers, or refunds.');
      }

      if (!Number.isFinite(input.amount) || input.amount <= 0) {
        throw new Error('Amount must be greater than 0.');
      }

      const txs = readJsonArray<PaymentTransaction>(PAYMENT_TX_STORAGE_KEY);
      if (input.idempotency_key) {
        const dup = txs.find((t) => t.idempotency_key === input.idempotency_key);
        if (dup) {
          const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
          const b = bookings.find((bk) => bk.booking_id === dup.booking_id)!;
          return { success: true, duplicate_prevented: true, booking: b, transaction: dup };
        }
      }

      const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
      const idx = bookings.findIndex(
        (b) => b.booking_id.toUpperCase() === input.booking_id.trim().toUpperCase()
      );
      if (idx === -1) throw new Error(`Booking ${input.booking_id} not found.`);

      const booking = bookings[idx];
      if ((booking.booking_status ?? 'Confirmed') === 'Cancelled' && input.transaction_type !== 'refund') {
        throw new Error(
          `Cannot record payments, discounts, or waivers on cancelled booking ${booking.booking_id}. Only refund transactions are permitted.`
        );
      }
      const fin = getPaymentFinancials(booking);
      let nextReceived = booking.amount_received;
      let nextDiscount = booking.discount_amount ?? 0;
      let nextRefunded = booking.refunded_amount ?? 0;

      if (input.transaction_type === 'payment') {
        if (fin.remainingBalance !== null && input.amount > fin.remainingBalance) {
          throw new Error(
            `Payment (${input.amount}) exceeds remaining balance (${fin.remainingBalance}).`
          );
        }
        nextReceived += input.amount;
      } else if (input.transaction_type === 'discount' || input.transaction_type === 'waiver') {
        if (fin.remainingBalance !== null && input.amount > fin.remainingBalance) {
          throw new Error(
            `Adjustment (${input.amount}) exceeds remaining balance (${fin.remainingBalance}).`
          );
        }
        nextDiscount += input.amount;
      } else if (input.transaction_type === 'refund') {
        if (input.amount > booking.amount_received - nextRefunded) {
          throw new Error('Refund cannot exceed net received amount.');
        }
        nextRefunded += input.amount;
      }

      const nextStatus = derivePaymentStatus(
        booking.total_amount,
        nextReceived,
        nextDiscount,
        nextRefunded,
        booking.booking_status ?? 'Confirmed',
        booking.payment_status
      );

      const updated: Booking = {
        ...booking,
        amount_received: nextReceived,
        discount_amount: nextDiscount,
        discount_reason:
          input.transaction_type === 'discount' || input.transaction_type === 'waiver'
            ? [booking.discount_reason, input.reason?.trim()].filter(Boolean).join(' | ')
            : booking.discount_reason ?? null,
        refunded_amount: nextRefunded,
        payment_status: nextStatus,
        updated_at: new Date().toISOString(),
      };

      const tx: PaymentTransaction = {
        id: generateSecureUUID(),
        booking_id: updated.booking_id,
        transaction_type: input.transaction_type,
        amount: input.amount,
        payment_method:
          input.transaction_type === 'discount' || input.transaction_type === 'waiver'
            ? 'Adjustment'
            : input.payment_method,
        transaction_ref: input.transaction_ref?.trim() || null,
        reason: input.reason?.trim() || null,
        idempotency_key: input.idempotency_key ?? null,
        staff_user_id: actor.user_id,
        staff_name: actor.full_name,
        staff_role: actor.role,
        created_at: new Date().toISOString(),
      };

      const nextBookings = [...bookings];
      nextBookings[idx] = updated;
      writeJsonArray(BOOKINGS_STORAGE_KEY, nextBookings);
      writeJsonArray(PAYMENT_TX_STORAGE_KEY, [tx, ...txs]);

      recordDemoActivity(`SETTLE_${input.transaction_type.toUpperCase()}`, 'booking', updated.booking_id, {
        amount: input.amount,
        method: tx.payment_method,
        reason: tx.reason,
      });
      emitDemoDataUpdated();
      return { success: true, duplicate_prevented: false, booking: updated, transaction: tx };
    });
  },

  async reverseCheckin(input: {
    booking_id: string;
    reverse_count: number;
    reason: string;
    entry_log_id?: string | null;
  }): Promise<{ success: boolean; booking: Booking; reversal: EntryReversal }> {
    return withDemoLock(() => {
      const actor = this.getActiveDemoStaff();
      if (actor.role !== 'admin' && actor.role !== 'manager') {
        throw new Error('Only Admin or Manager can reverse check-ins.');
      }
      if (!Number.isInteger(input.reverse_count) || input.reverse_count < 1) {
        throw new Error('Reversal count must be at least 1.');
      }
      if (!input.reason || input.reason.trim().length < 3) {
        throw new Error('A mandatory reason (at least 3 characters) is required.');
      }

      const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
      const idx = bookings.findIndex(
        (b) => b.booking_id.toUpperCase() === input.booking_id.trim().toUpperCase()
      );
      if (idx === -1) throw new Error(`Booking ${input.booking_id} not found.`);

      const booking = bookings[idx];
      if (input.reverse_count > booking.admitted_tickets) {
        throw new Error(
          `Cannot reverse ${input.reverse_count} guests; only ${booking.admitted_tickets} currently checked in.`
        );
      }

      const nextAdmitted = booking.admitted_tickets - input.reverse_count;
      const updated: Booking = {
        ...booking,
        admitted_tickets: nextAdmitted,
        checked_out_tickets: Math.min(booking.checked_out_tickets ?? 0, nextAdmitted),
        updated_at: new Date().toISOString(),
      };

      const reversal: EntryReversal = {
        id: generateSecureUUID(),
        booking_id: updated.booking_id,
        entry_log_id: input.entry_log_id ?? null,
        reversed_count: input.reverse_count,
        reason: input.reason.trim(),
        staff_user_id: actor.user_id,
        staff_name: actor.full_name,
        staff_role: actor.role,
        created_at: new Date().toISOString(),
      };

      const nextBookings = [...bookings];
      nextBookings[idx] = updated;
      writeJsonArray(BOOKINGS_STORAGE_KEY, nextBookings);

      const reversals = readJsonArray<EntryReversal>(REVERSALS_STORAGE_KEY);
      writeJsonArray(REVERSALS_STORAGE_KEY, [reversal, ...reversals]);

      recordDemoActivity('REVERSE_CHECK_IN', 'booking', updated.booking_id, {
        reversed_count: input.reverse_count,
        reason: reversal.reason,
      });
      emitDemoDataUpdated();
      return { success: true, booking: updated, reversal };
    });
  },

  async checkoutGuests(input: {
    booking_id: string;
    checkout_count: number;
    notes?: string;
  }): Promise<{ success: boolean; booking: Booking; checkout: GuestCheckout }> {
    return withDemoLock(() => {
      if (!Number.isInteger(input.checkout_count) || input.checkout_count < 1) {
        throw new Error('Checkout quantity must be at least 1.');
      }

      const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
      const idx = bookings.findIndex(
        (b) => b.booking_id.toUpperCase() === input.booking_id.trim().toUpperCase()
      );
      if (idx === -1) throw new Error(`Booking ${input.booking_id} not found.`);

      const booking = bookings[idx];
      const alreadyOut = booking.checked_out_tickets ?? 0;
      const inside = Math.max(0, booking.admitted_tickets - alreadyOut);
      if (inside <= 0) {
        throw new Error('No checked-in guests remaining inside venue to check out.');
      }
      if (input.checkout_count > inside) {
        throw new Error(
          `Cannot check out ${input.checkout_count} guests; only ${inside} currently inside.`
        );
      }

      const actor = this.getActiveDemoStaff();
      const updated: Booking = {
        ...booking,
        checked_out_tickets: alreadyOut + input.checkout_count,
        updated_at: new Date().toISOString(),
      };

      const checkout: GuestCheckout = {
        id: generateSecureUUID(),
        booking_id: updated.booking_id,
        checked_out_now: input.checkout_count,
        notes: input.notes?.trim() || null,
        staff_user_id: actor.user_id,
        staff_name: actor.full_name,
        staff_role: actor.role,
        checkout_time: new Date().toISOString(),
      };

      const nextBookings = [...bookings];
      nextBookings[idx] = updated;
      writeJsonArray(BOOKINGS_STORAGE_KEY, nextBookings);

      const checkouts = readJsonArray<GuestCheckout>(CHECKOUTS_STORAGE_KEY);
      writeJsonArray(CHECKOUTS_STORAGE_KEY, [checkout, ...checkouts]);

      recordDemoActivity('GUEST_CHECKOUT', 'booking', updated.booking_id, {
        checked_out_now: input.checkout_count,
      });
      emitDemoDataUpdated();
      return { success: true, booking: updated, checkout };
    });
  },

  async listBookings(): Promise<Booking[]> {
    return readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
  },

  async getDashboardOverview(
    eventId?: string | null,
    dateFrom?: string | null,
    dateTo?: string | null
  ): Promise<DashboardOverview> {
    const allBookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
    const events = readJsonArray<HotelEvent>(EVENTS_STORAGE_KEY, [DEFAULT_DEMO_EVENT]);
    const allTxs = readJsonArray<PaymentTransaction>(PAYMENT_TX_STORAGE_KEY);

    const fromMs = dateFrom ? new Date(dateFrom).getTime() : null;
    const toMs = dateTo ? new Date(dateTo).getTime() : null;

    const filteredBookings = allBookings.filter((b) => {
      if (eventId && (b.event_id ?? DEFAULT_DEMO_EVENT.id) !== eventId) {
        return false;
      }
      const createdMs = new Date(b.created_at).getTime();
      if (fromMs !== null && !Number.isNaN(fromMs) && createdMs < fromMs) return false;
      if (toMs !== null && !Number.isNaN(toMs) && createdMs > toMs) return false;
      return true;
    });

    const bookingIds = new Set(filteredBookings.map((b) => b.booking_id));
    const bookingNameById = new Map(filteredBookings.map((b) => [b.booking_id, b.customer_name]));

    let totalGuests = 0;
    let checkedInGuests = 0;
    let checkedOutGuests = 0;
    let notCheckedInBookings = 0;
    let inProcessBookings = 0;
    let fullyCheckedInBookings = 0;
    let confirmedBookings = 0;
    let pendingBookings = 0;
    let cancelledBookings = 0;
    let fullyPaidBookings = 0;
    let partiallyPaidBookings = 0;
    let pendingPaymentBookings = 0;
    let amountReceived = 0;
    let discountAmount = 0;
    let refundedAmount = 0;
    let totalBookingValue = 0;
    let outstandingBalance = 0;
    let bookingsWithTotalValue = 0;
    let cancelledBookingValue = 0;
    let cancelledCollected = 0;
    let refundDue = 0;

    for (const b of filteredBookings) {
      const bStatus = b.booking_status ?? 'Confirmed';
      const fin = getPaymentFinancials(b);
      refundedAmount += fin.refunded;

      if (bStatus === 'Confirmed') confirmedBookings += 1;
      else if (bStatus === 'Pending') pendingBookings += 1;
      else if (bStatus === 'Cancelled') {
        cancelledBookings += 1;
        if (fin.totalValue !== null) cancelledBookingValue += fin.totalValue;
        cancelledCollected += fin.received;
        refundDue += fin.refundDue;
      }

      if (bStatus !== 'Cancelled') {
        amountReceived += fin.received;
        discountAmount += fin.discount;
        if (fin.totalValue !== null) {
          totalBookingValue += fin.totalValue;
          outstandingBalance += fin.remainingBalance ?? 0;
          bookingsWithTotalValue += 1;
        }

        if (
          b.payment_status === 'Paid' ||
          b.payment_status === 'Fully Paid' ||
          b.payment_status === 'Discounted'
        ) {
          fullyPaidBookings += 1;
        } else if (
          b.payment_status === 'Partial' ||
          b.payment_status === 'Partially Paid'
        ) {
          partiallyPaidBookings += 1;
        } else {
          pendingPaymentBookings += 1;
        }

        totalGuests += b.total_tickets;
        checkedInGuests += b.admitted_tickets;
        checkedOutGuests += b.checked_out_tickets ?? 0;

        if (b.admitted_tickets <= 0) notCheckedInBookings += 1;
        else if (b.admitted_tickets < b.total_tickets) inProcessBookings += 1;
        else fullyCheckedInBookings += 1;
      }
    }

    const recentLogs: DashboardEntryLog[] = readJsonArray<EntryLog>(ENTRY_LOGS_STORAGE_KEY)
      .filter((l) => (!eventId && !fromMs && !toMs) || bookingIds.has(l.booking_id))
      .sort((a, b) => b.entry_time.localeCompare(a.entry_time))
      .slice(0, 100)
      .map((l) => ({
        ...l,
        customer_name: bookingNameById.get(l.booking_id) ?? 'Guest',
      }));

    return {
      stats: {
        total_events: events.length,
        upcoming_events: events.filter((e) => (e.status ?? 'Upcoming') === 'Upcoming').length,
        ongoing_events: events.filter((e) => e.status === 'Ongoing').length,
        completed_events: events.filter((e) => e.status === 'Completed').length,
        total_bookings: filteredBookings.length,
        confirmed_bookings: confirmedBookings,
        pending_bookings: pendingBookings,
        cancelled_bookings: cancelledBookings,
        total_guests: totalGuests,
        checked_in_guests: checkedInGuests,
        checked_out_guests: checkedOutGuests,
        pending_guests: Math.max(0, totalGuests - checkedInGuests),
        not_checked_in_bookings: notCheckedInBookings,
        in_process_bookings: inProcessBookings,
        fully_checked_in_bookings: fullyCheckedInBookings,
        fully_paid_bookings: fullyPaidBookings,
        partially_paid_bookings: partiallyPaidBookings,
        pending_payment_bookings: pendingPaymentBookings,
        amount_received: amountReceived,
        discount_amount: discountAmount,
        refunded_amount: refundedAmount,
        total_booking_value: totalBookingValue,
        outstanding_balance: outstandingBalance,
        bookings_with_total_value: bookingsWithTotalValue,
        cancelled_booking_value: cancelledBookingValue,
        cancelled_collected: cancelledCollected,
        refund_due: refundDue,
      },
      bookings: filteredBookings,
      recent_logs: recentLogs,
      payment_transactions: allTxs.filter((t) => bookingIds.has(t.booking_id)).slice(0, 100),
      events,
      lead_metrics: computeDemoLeadMetrics(),
      fetched_at: new Date().toISOString(),
    };
  },

  async verifyTicket(lookup: string, expectedEventId?: string | null): Promise<VerifyTicketResult> {
    const trimmed = lookup.trim();
    if (!trimmed) {
      return {
        found: false,
        code: 'INVALID_INPUT',
        message: 'Booking ID or QR token is required.',
      };
    }

    const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
    const events = readJsonArray<HotelEvent>(EVENTS_STORAGE_KEY, [DEFAULT_DEMO_EVENT]);
    const booking = findBookingByLookup(bookings, trimmed);
    if (!booking) {
      return {
        found: false,
        code: 'TICKET_NOT_FOUND',
        message: 'INVALID TICKET — No matching booking found for this QR pass.',
      };
    }

    const bookingEvent =
      events.find((e) => e.id === (booking.event_id ?? DEFAULT_DEMO_EVENT.id)) ?? null;

    if ((booking.booking_status ?? 'Confirmed') === 'Cancelled' || booking.payment_status === 'Refunded') {
      return {
        found: true,
        code: 'BOOKING_CANCELLED',
        message: 'TICKET CANCELLED — ENTRY DENIED. This booking has been cancelled or refunded and cannot be used for entry.',
        booking,
        event: bookingEvent,
        remaining_tickets: 0,
        last_entry_time: null,
        entry_logs: [],
      };
    }

    if (expectedEventId && (booking.event_id ?? DEFAULT_DEMO_EVENT.id) !== expectedEventId) {
      return {
        found: true,
        code: 'WRONG_EVENT',
        message: `This pass belongs to "${bookingEvent?.name ?? 'another event'}".`,
        booking,
        event: bookingEvent,
        remaining_tickets: Math.max(0, booking.total_tickets - booking.admitted_tickets),
        last_entry_time: null,
        entry_logs: [],
      };
    }

    const logs = readJsonArray<EntryLog>(ENTRY_LOGS_STORAGE_KEY)
      .filter((l) => l.booking_id === booking.booking_id)
      .sort((a, b) => b.entry_time.localeCompare(a.entry_time));

    const txs = readJsonArray<PaymentTransaction>(PAYMENT_TX_STORAGE_KEY)
      .filter((t) => t.booking_id === booking.booking_id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const reversals = readJsonArray<EntryReversal>(REVERSALS_STORAGE_KEY)
      .filter((r) => r.booking_id === booking.booking_id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const checkouts = readJsonArray<GuestCheckout>(CHECKOUTS_STORAGE_KEY)
      .filter((c) => c.booking_id === booking.booking_id)
      .sort((a, b) => b.checkout_time.localeCompare(a.checkout_time));

    const fin = getPaymentFinancials(booking);

    return {
      found: true,
      code: 'FOUND',
      booking,
      event: bookingEvent,
      remaining_tickets: Math.max(0, booking.total_tickets - booking.admitted_tickets),
      final_payable: fin.finalPayable,
      remaining_balance: fin.remainingBalance,
      last_entry_time: logs[0]?.entry_time ?? null,
      entry_logs: logs,
      payment_transactions: txs,
      entry_reversals: reversals,
      guest_checkouts: checkouts,
    };
  },

  async redeemTicket(
    lookup: string,
    admitCount: number,
    expectedEventId?: string | null,
    allowBalanceOverride = false
  ): Promise<RedeemTicketResult> {
    return withDemoLock(() => {
      const trimmed = lookup.trim();
      if (!trimmed) {
        return {
          success: false,
          code: 'INVALID_INPUT',
          message: 'Booking ID or QR token is required.',
        };
      }

      const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
      const events = readJsonArray<HotelEvent>(EVENTS_STORAGE_KEY, [DEFAULT_DEMO_EVENT]);
      const idx = bookings.findIndex(
        (b) =>
          b.qr_token.toLowerCase() === trimmed.toLowerCase() ||
          b.booking_id.toUpperCase() === trimmed.toUpperCase()
      );

      if (idx === -1) {
        return {
          success: false,
          code: 'TICKET_NOT_FOUND',
          message: 'INVALID TICKET — No matching booking found for this QR pass.',
        };
      }

      const booking = bookings[idx];
      const bookingEvent = events.find(
        (e) => e.id === (booking.event_id ?? DEFAULT_DEMO_EVENT.id)
      );

      if ((booking.booking_status ?? 'Confirmed') === 'Cancelled' || booking.payment_status === 'Refunded') {
        return {
          success: false,
          code: 'BOOKING_CANCELLED',
          message: 'TICKET CANCELLED — ENTRY DENIED. This booking has been cancelled or refunded and cannot be admitted.',
          booking,
          remaining_tickets: 0,
        };
      }

      if (expectedEventId && (booking.event_id ?? DEFAULT_DEMO_EVENT.id) !== expectedEventId) {
        return {
          success: false,
          code: 'WRONG_EVENT',
          message: 'Ticket does not belong to the currently selected event.',
          booking,
          remaining_tickets: Math.max(0, booking.total_tickets - booking.admitted_tickets),
        };
      }

      const remaining = Math.max(0, booking.total_tickets - booking.admitted_tickets);
      const logs = readJsonArray<EntryLog>(ENTRY_LOGS_STORAGE_KEY);
      const bookingLogs = logs
        .filter((l) => l.booking_id === booking.booking_id)
        .sort((a, b) => b.entry_time.localeCompare(a.entry_time));
      const lastEntryTime = bookingLogs[0]?.entry_time ?? null;

      if (remaining <= 0) {
        return {
          success: false,
          code: 'ALREADY_REDEEMED',
          message: 'ALREADY REDEEMED — ENTRY DENIED. GUEST LIMIT REACHED (0 passes remaining).',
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
          message:
            admitCount > remaining
              ? `GUEST LIMIT REACHED — Cannot admit ${admitCount} guests. Only ${remaining} ticket(s) remaining.`
              : qtyError,
          booking,
          remaining_tickets: remaining,
          last_entry_time: lastEntryTime,
          entry_logs: bookingLogs,
        };
      }

      const actor = this.getActiveDemoStaff();
      const fin = getPaymentFinancials(booking);
      const allowUnpaidPolicy = Boolean(bookingEvent?.allow_unpaid_entry);
      const canOverride =
        allowBalanceOverride && (actor.role === 'admin' || actor.role === 'manager');

      if (fin.hasOutstandingBalance && !allowUnpaidPolicy && !canOverride) {
        return {
          success: false,
          code: 'PAYMENT_REQUIRED',
          message:
            fin.remainingBalance !== null
              ? `Outstanding balance of ${fin.remainingBalance} INR must be settled or waived before entry.`
              : 'Outstanding balance must be settled or waived before entry.',
          booking,
          remaining_tickets: remaining,
          remaining_balance: fin.remainingBalance,
          last_entry_time: lastEntryTime,
          entry_logs: bookingLogs,
        };
      }

      const updatedBooking: Booking = {
        ...booking,
        admitted_tickets: booking.admitted_tickets + admitCount,
        updated_at: new Date().toISOString(),
      };

      const newLog: EntryLog = {
        id: generateSecureUUID(),
        booking_id: booking.booking_id,
        admitted_now: admitCount,
        entry_time: new Date().toISOString(),
        staff_user_id: actor.user_id,
        staff_name: actor.full_name,
        staff_role: actor.role,
      };

      const nextBookings = [...bookings];
      nextBookings[idx] = updatedBooking;

      const nextLogs = [newLog, ...logs];
      writeJsonArray(BOOKINGS_STORAGE_KEY, nextBookings);
      writeJsonArray(ENTRY_LOGS_STORAGE_KEY, nextLogs);

      recordDemoActivity(
        updatedBooking.admitted_tickets >= updatedBooking.total_tickets
          ? 'FULL_CHECK_IN'
          : 'PARTIAL_CHECK_IN',
        'booking',
        updatedBooking.booking_id,
        { admitted_now: admitCount, total_admitted: updatedBooking.admitted_tickets }
      );

      const updatedBookingLogs = [newLog, ...bookingLogs];
      emitDemoDataUpdated();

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

  async listLeads(): Promise<LeadListResponse> {
    const leads = readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY);
    const calls = readJsonArray<LeadCallHistory>(LEAD_CALLS_STORAGE_KEY);
    const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
    const staff = readJsonArray<StaffProfile>(STAFF_STORAGE_KEY, DEFAULT_DEMO_STAFF).filter(
      (s) => s.is_active && (s.role === 'admin' || s.role === 'manager')
    );

    const callCounts: Record<string, number> = {};
    for (const c of calls) {
      callCounts[c.lead_id] = (callCounts[c.lead_id] ?? 0) + 1;
    }

    const bookingsByMobile: Record<
      string,
      Array<{ booking_id: string; booking_status: string; customer_name: string }>
    > = {};
    const bookingStatusById: Record<string, { booking_id: string; booking_status: string }> = {};
    for (const b of bookings) {
      bookingStatusById[b.booking_id] = {
        booking_id: b.booking_id,
        booking_status: b.booking_status ?? 'Confirmed',
      };
      if (!bookingsByMobile[b.mobile]) bookingsByMobile[b.mobile] = [];
      bookingsByMobile[b.mobile].push({
        booking_id: b.booking_id,
        booking_status: b.booking_status ?? 'Confirmed',
        customer_name: b.customer_name,
      });
    }

    return {
      leads,
      assignable_staff: staff.map((s) => ({
        user_id: s.user_id,
        full_name: s.full_name,
        role: s.role,
        is_active: s.is_active,
      })),
      call_counts: callCounts,
      bookings_by_mobile: bookingsByMobile,
      booking_status_by_id: bookingStatusById,
      summary: computeDemoLeadMetrics(),
    };
  },

  async checkLeadDuplicates(
    mobileNumber: string,
    excludeLeadId?: string | null
  ): Promise<LeadDuplicateMatches> {
    const norm = normalizeLeadMobileKey(mobileNumber);
    if (!norm) return { other_leads: [], existing_bookings: [] };
    const leads = readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY);
    const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
    return {
      other_leads: leads
        .filter((l) => l.normalized_mobile === norm && l.id !== excludeLeadId)
        .map((l) => ({
          id: l.id,
          customer_name: l.customer_name,
          mobile_number: l.mobile_number,
          lead_status: l.lead_status,
          converted_booking_id: l.converted_booking_id,
          event_id: l.event_id,
          created_at: l.created_at,
        })),
      existing_bookings: bookings
        .filter((b) => b.mobile === norm)
        .map((b) => ({
          booking_id: b.booking_id,
          customer_name: b.customer_name,
          mobile: b.mobile,
          booking_status: b.booking_status,
          payment_status: b.payment_status,
          event_id: b.event_id,
          total_tickets: b.total_tickets,
          created_at: b.created_at,
        })),
    };
  },

  async getLeadDetails(leadId: string): Promise<{
    lead: PotentialCustomer;
    call_history: LeadCallHistory[];
    duplicate_matches: LeadDuplicateMatches;
  }> {
    const leads = readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY);
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) throw new Error('Lead not found.');
    const calls = readJsonArray<LeadCallHistory>(LEAD_CALLS_STORAGE_KEY).filter(
      (c) => c.lead_id === leadId
    );
    const duplicate_matches = await this.checkLeadDuplicates(lead.mobile_number, lead.id);
    return { lead, call_history: calls, duplicate_matches };
  },

  async createLead(
    input: CreateOrUpdateLeadInput
  ): Promise<{ lead: PotentialCustomer; duplicate_matches: LeadDuplicateMatches }> {
    return withDemoLock(() => {
      const leads = readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY);
      const staff = readJsonArray<StaffProfile>(STAFF_STORAGE_KEY, DEFAULT_DEMO_STAFF);
      const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
      const actor = this.getActiveDemoStaff();
      const now = new Date().toISOString();
      const norm = normalizeLeadMobileKey(input.mobile_number);
      const assignedStaff = input.assigned_staff_id
        ? staff.find((s) => s.user_id === input.assigned_staff_id)
        : null;

      const created: PotentialCustomer = {
        id: generateSecureUUID(),
        customer_name: input.customer_name.trim(),
        mobile_number: input.mobile_number.trim(),
        normalized_mobile: norm,
        alternate_mobile: input.alternate_mobile?.trim() || null,
        email: input.email?.trim() || null,
        source: input.source,
        event_id: input.event_id ?? null,
        interested_guests: Number(input.interested_guests) || 1,
        budget_quoted:
          input.budget_quoted !== undefined && input.budget_quoted !== null
            ? Number(input.budget_quoted)
            : null,
        lead_status: input.lead_status || 'New Lead',
        assigned_staff_id: input.assigned_staff_id || null,
        assigned_staff_name: assignedStaff?.full_name ?? null,
        next_follow_up_at: input.next_follow_up_at || null,
        last_contacted_at: null,
        notes: input.notes?.trim() || null,
        converted_booking_id: null,
        converted_at: null,
        created_by: actor.user_id,
        created_at: now,
        updated_at: now,
      };

      const duplicate_matches: LeadDuplicateMatches = {
        other_leads: leads.filter((l) => l.normalized_mobile === norm),
        existing_bookings: bookings
          .filter((b) => b.mobile === norm)
          .map((b) => ({
            booking_id: b.booking_id,
            customer_name: b.customer_name,
            mobile: b.mobile,
            booking_status: b.booking_status,
            payment_status: b.payment_status,
            event_id: b.event_id,
            total_tickets: b.total_tickets,
            created_at: b.created_at,
          })),
      };

      writeJsonArray(LEADS_STORAGE_KEY, [created, ...leads]);
      recordDemoActivity('CREATE_LEAD', 'lead', created.id, {
        customer_name: created.customer_name,
        lead_status: created.lead_status,
      });
      emitDemoDataUpdated();
      return { lead: created, duplicate_matches };
    });
  },

  async updateLead(
    input: CreateOrUpdateLeadInput & { id: string }
  ): Promise<{ lead: PotentialCustomer; duplicate_matches: LeadDuplicateMatches }> {
    return withDemoLock(() => {
      const leads = readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY);
      const idx = leads.findIndex((l) => l.id === input.id);
      if (idx < 0) throw new Error('Lead not found.');
      const staff = readJsonArray<StaffProfile>(STAFF_STORAGE_KEY, DEFAULT_DEMO_STAFF);
      const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
      const norm = normalizeLeadMobileKey(input.mobile_number);
      const assignedStaff = input.assigned_staff_id
        ? staff.find((s) => s.user_id === input.assigned_staff_id)
        : null;
      const updated: PotentialCustomer = {
        ...leads[idx],
        customer_name: input.customer_name.trim(),
        mobile_number: input.mobile_number.trim(),
        normalized_mobile: norm,
        alternate_mobile: input.alternate_mobile?.trim() || null,
        email: input.email?.trim() || null,
        source: input.source,
        event_id: input.event_id ?? null,
        interested_guests: Number(input.interested_guests) || 1,
        budget_quoted:
          input.budget_quoted !== undefined && input.budget_quoted !== null
            ? Number(input.budget_quoted)
            : null,
        lead_status: input.lead_status,
        assigned_staff_id: input.assigned_staff_id || null,
        assigned_staff_name: assignedStaff?.full_name ?? null,
        next_follow_up_at: input.next_follow_up_at || null,
        notes: input.notes?.trim() || null,
        updated_at: new Date().toISOString(),
      };
      leads[idx] = updated;
      writeJsonArray(LEADS_STORAGE_KEY, leads);
      recordDemoActivity('UPDATE_LEAD', 'lead', updated.id, {
        customer_name: updated.customer_name,
        lead_status: updated.lead_status,
      });
      emitDemoDataUpdated();
      return {
        lead: updated,
        duplicate_matches: {
          other_leads: leads.filter((l) => l.normalized_mobile === norm && l.id !== updated.id),
          existing_bookings: bookings
            .filter((b) => b.mobile === norm)
            .map((b) => ({
              booking_id: b.booking_id,
              customer_name: b.customer_name,
              mobile: b.mobile,
              booking_status: b.booking_status,
              payment_status: b.payment_status,
              event_id: b.event_id,
              total_tickets: b.total_tickets,
              created_at: b.created_at,
            })),
        },
      };
    });
  },

  async logLeadCall(
    input: LogLeadCallInput
  ): Promise<{ call_entry: LeadCallHistory; lead: PotentialCustomer }> {
    return withDemoLock(() => {
      const leads = readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY);
      const idx = leads.findIndex((l) => l.id === input.lead_id);
      if (idx < 0) throw new Error('Lead not found.');
      const actor = this.getActiveDemoStaff();
      const now = new Date().toISOString();
      const callEntry: LeadCallHistory = {
        id: generateSecureUUID(),
        lead_id: input.lead_id,
        call_type: input.call_type,
        call_outcome: input.call_outcome,
        discussion_notes: input.discussion_notes?.trim() || null,
        next_follow_up_at: input.next_follow_up_at || null,
        staff_user_id: actor.user_id,
        staff_name: actor.full_name,
        created_at: now,
      };
      const calls = readJsonArray<LeadCallHistory>(LEAD_CALLS_STORAGE_KEY);
      writeJsonArray(LEAD_CALLS_STORAGE_KEY, [callEntry, ...calls]);

      leads[idx] = {
        ...leads[idx],
        last_contacted_at: now,
        next_follow_up_at:
          input.next_follow_up_at !== undefined
            ? input.next_follow_up_at
            : leads[idx].next_follow_up_at,
        lead_status: input.next_lead_status ?? leads[idx].lead_status,
        updated_at: now,
      };
      writeJsonArray(LEADS_STORAGE_KEY, leads);
      recordDemoActivity('LOG_LEAD_CALL', 'lead', input.lead_id, {
        call_type: input.call_type,
        call_outcome: input.call_outcome,
      });
      emitDemoDataUpdated();
      return { call_entry: callEntry, lead: leads[idx] };
    });
  },

  async getResetPreview(): Promise<ResetDataPreview> {
    const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
    const payments = readJsonArray<PaymentTransaction>(PAYMENT_TX_STORAGE_KEY);
    const entryLogs = readJsonArray<EntryLog>(ENTRY_LOGS_STORAGE_KEY);
    const reversals = readJsonArray<EntryReversal>(REVERSALS_STORAGE_KEY);
    const checkouts = readJsonArray<GuestCheckout>(CHECKOUTS_STORAGE_KEY);
    const leads = readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY);
    const leadCalls = readJsonArray<LeadCallHistory>(LEAD_CALLS_STORAGE_KEY);
    const events = readJsonArray<HotelEvent>(EVENTS_STORAGE_KEY, [DEFAULT_DEMO_EVENT]);
    const staff = readJsonArray<StaffProfile>(STAFF_STORAGE_KEY, DEFAULT_DEMO_STAFF);
    const isQa = (name: string) => /^QA\s*-/i.test(name);

    return {
      counts: {
        bookings: bookings.length,
        payment_transactions: payments.length,
        entry_logs: entryLogs.length,
        entry_reversals: reversals.length,
        guest_checkouts: checkouts.length,
        potential_customers: leads.length,
        lead_call_history: leadCalls.length,
        qa_events: events.filter((e) => isQa(e.name)).length,
      },
      qa_events: events
        .filter((e) => isQa(e.name))
        .map((e) => ({
          id: e.id,
          name: e.name,
          event_date: e.event_date,
          status: e.status ?? 'Upcoming',
          capacity: e.capacity ?? null,
          ticket_price: e.ticket_price ?? null,
          booking_count: bookings.filter((b) => b.event_id === e.id).length,
          lead_count: leads.filter((l) => l.event_id === e.id).length,
        })),
      preserved_events: events
        .filter((e) => !isQa(e.name))
        .map((e) => ({
          id: e.id,
          name: e.name,
          event_date: e.event_date,
          status: e.status ?? 'Upcoming',
          capacity: e.capacity ?? null,
          ticket_price: e.ticket_price ?? null,
          booking_count: bookings.filter((b) => b.event_id === e.id).length,
          lead_count: leads.filter((l) => l.event_id === e.id).length,
        })),
      staff_preserved: staff.length,
      previewed_at: new Date().toISOString(),
    };
  },

  async exportPreResetBackup(): Promise<Record<string, unknown>> {
    return {
      exported_at: new Date().toISOString(),
      events: readJsonArray<HotelEvent>(EVENTS_STORAGE_KEY, [DEFAULT_DEMO_EVENT]),
      bookings: readJsonArray<Booking>(BOOKINGS_STORAGE_KEY),
      payment_transactions: readJsonArray<PaymentTransaction>(PAYMENT_TX_STORAGE_KEY),
      entry_logs: readJsonArray<EntryLog>(ENTRY_LOGS_STORAGE_KEY),
      entry_reversals: readJsonArray<EntryReversal>(REVERSALS_STORAGE_KEY),
      guest_checkouts: readJsonArray<GuestCheckout>(CHECKOUTS_STORAGE_KEY),
      potential_customers: readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY),
      lead_call_history: readJsonArray<LeadCallHistory>(LEAD_CALLS_STORAGE_KEY),
    };
  },

  async executeReset(input: {
    approved_qa_event_ids: string[];
    confirmation_phrase: string;
    confirmed: boolean;
  }): Promise<ResetExecutionResult> {
    return withDemoLock(() => {
      if (input.confirmation_phrase.trim() !== 'RESET EVENT DATA' || !input.confirmed) {
        throw new Error('Exact confirmation phrase "RESET EVENT DATA" and final confirmation are required.');
      }
      const bookings = readJsonArray<Booking>(BOOKINGS_STORAGE_KEY);
      const payments = readJsonArray<PaymentTransaction>(PAYMENT_TX_STORAGE_KEY);
      const entryLogs = readJsonArray<EntryLog>(ENTRY_LOGS_STORAGE_KEY);
      const reversals = readJsonArray<EntryReversal>(REVERSALS_STORAGE_KEY);
      const checkouts = readJsonArray<GuestCheckout>(CHECKOUTS_STORAGE_KEY);
      const leads = readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY);
      const leadCalls = readJsonArray<LeadCallHistory>(LEAD_CALLS_STORAGE_KEY);
      const events = readJsonArray<HotelEvent>(EVENTS_STORAGE_KEY, [DEFAULT_DEMO_EVENT]);
      const staff = readJsonArray<StaffProfile>(STAFF_STORAGE_KEY, DEFAULT_DEMO_STAFF);

      const approvedSet = new Set(input.approved_qa_event_ids);
      const invalidTargets = events.filter((e) => approvedSet.has(e.id) && !/^QA\s*-/i.test(e.name));
      if (invalidTargets.length > 0) {
        throw new Error('Refused to delete non-QA event(s).');
      }

      const deletedEvents = events.filter((e) => approvedSet.has(e.id) && /^QA\s*-/i.test(e.name));
      const preservedEvents = events.filter((e) => !deletedEvents.some((d) => d.id === e.id));

      const storage = getStorage();
      storage.removeItem(LEAD_CALLS_STORAGE_KEY);
      storage.removeItem(LEADS_STORAGE_KEY);
      storage.removeItem(REVERSALS_STORAGE_KEY);
      storage.removeItem(CHECKOUTS_STORAGE_KEY);
      storage.removeItem(PAYMENT_TX_STORAGE_KEY);
      storage.removeItem(ENTRY_LOGS_STORAGE_KEY);
      storage.removeItem(BOOKINGS_STORAGE_KEY);
      writeJsonArray(EVENTS_STORAGE_KEY, preservedEvents);

      const totalDeleted =
        leadCalls.length +
        leads.length +
        reversals.length +
        checkouts.length +
        payments.length +
        entryLogs.length +
        bookings.length +
        deletedEvents.length;

      recordDemoActivity('RESET_EVENT_DATA', 'system', 'operational_reset', {
        deleted_bookings: bookings.length,
        deleted_qa_events: deletedEvents.length,
      });
      emitDemoDataUpdated();

      return {
        success: true,
        already_clean: totalDeleted === 0,
        deleted: {
          lead_call_history: leadCalls.length,
          potential_customers: leads.length,
          entry_reversals: reversals.length,
          guest_checkouts: checkouts.length,
          payment_transactions: payments.length,
          entry_logs: entryLogs.length,
          bookings: bookings.length,
          qa_events: deletedEvents.length,
        },
        deleted_event_names: deletedEvents.map((e) => e.name),
        preserved_event_names: preservedEvents.map((e) => e.name),
        staff_preserved: staff.length,
        executed_at: new Date().toISOString(),
      };
    });
  },

  clearAll(): void {
    const storage = getStorage();
    storage.removeItem(BOOKINGS_STORAGE_KEY);
    storage.removeItem(ENTRY_LOGS_STORAGE_KEY);
    storage.removeItem(EVENTS_STORAGE_KEY);
    storage.removeItem(ACTIVITY_STORAGE_KEY);
    storage.removeItem(PAYMENT_TX_STORAGE_KEY);
    storage.removeItem(REVERSALS_STORAGE_KEY);
    storage.removeItem(CHECKOUTS_STORAGE_KEY);
    storage.removeItem(LEADS_STORAGE_KEY);
    storage.removeItem(LEAD_CALLS_STORAGE_KEY);
    emitDemoDataUpdated();
  },
};

function computeDemoLeadMetrics(): LeadMetricsSummary {
  const leads = readJsonArray<PotentialCustomer>(LEADS_STORAGE_KEY);
  let hotLeads = 0;
  let confirmedLeads = 0;
  let dueToday = 0;
  let overdue = 0;
  const byStaff = new Map<string, { staff_name: string; total: number; confirmed: number }>();

  for (const lead of leads) {
    if (lead.lead_status === 'Hot Lead') hotLeads += 1;
    if (lead.lead_status === 'Confirmed' || Boolean(lead.converted_booking_id)) {
      confirmedLeads += 1;
    }
    const bucket = getFollowUpBucket(lead.next_follow_up_at, lead.lead_status);
    if (bucket === 'overdue') overdue += 1;
    if (bucket === 'today') dueToday += 1;
    const sName = lead.assigned_staff_name || 'Unassigned';
    const sb = byStaff.get(sName) ?? { staff_name: sName, total: 0, confirmed: 0 };
    sb.total += 1;
    if (lead.lead_status === 'Confirmed' || Boolean(lead.converted_booking_id)) {
      sb.confirmed += 1;
    }
    byStaff.set(sName, sb);
  }

  return {
    total_leads: leads.length,
    hot_leads: hotLeads,
    confirmed_leads: confirmedLeads,
    due_today: dueToday,
    overdue,
    conversion_rate: leads.length > 0 ? Math.round((confirmedLeads / leads.length) * 1000) / 10 : 0,
    staff_stats: Array.from(byStaff.values()).sort(
      (a, b) => b.confirmed - a.confirmed || b.total - a.total
    ),
  };
}
