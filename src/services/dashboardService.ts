import { APP_CONFIG } from '../lib/config';
import { invokeEdgeFunction } from '../lib/supabaseClient';
import type { CreateEventInput, HotelEvent, UpdateEventInput } from '../types/booking';
import type { DashboardOverview } from '../types/entry';
import { AccessUnauthorizedError, authService, ROLE_PERMISSIONS } from './authService';
import { demoRepository, emitDemoDataUpdated } from './demoRepository';

interface EdgeErrorPayload {
  error?: string;
  code?: string;
  message?: string;
}

interface ManageEventsResponse extends EdgeErrorPayload {
  events?: HotelEvent[];
  event?: HotelEvent;
}

export const dashboardService = {
  async getDashboardOverview(
    eventId?: string | null,
    dateFrom?: string | null,
    dateTo?: string | null
  ): Promise<DashboardOverview> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.getDashboardOverview(eventId, dateFrom, dateTo);
    }

    const actor = authService.getCurrentActor();
    const accessCode = authService.getAnyStoredAccessCode();
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError(
        'Staff sign-in required to view dashboard data.',
        'ACCESS_CODE_REQUIRED'
      );
    }

    const res = await invokeEdgeFunction<DashboardOverview & EdgeErrorPayload>(
      'get-dashboard',
      {
        ...(eventId ? { event_id: eventId } : {}),
        ...(dateFrom ? { date_from: dateFrom } : {}),
        ...(dateTo ? { date_to: dateTo } : {}),
      },
      accessCode
    );

    if (res.status === 401 || res.status === 403) {
      if (res.status === 401) authService.clearAllAccessCodes();
      throw new AccessUnauthorizedError(
        res.data?.error || res.data?.message || 'Unauthorized to load dashboard.',
        res.data?.code || 'INVALID_ACCESS_CODE'
      );
    }

    if (!res.ok || !res.data?.stats) {
      throw new Error(
        res.data?.error || res.data?.message || `Failed to load dashboard (HTTP ${res.status}).`
      );
    }

    return res.data;
  },

  async listEvents(): Promise<HotelEvent[]> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.listEvents();
    }

    const actor = authService.getCurrentActor();
    const accessCode = authService.getAnyStoredAccessCode();
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError(
        'Staff sign-in required to view events.',
        'ACCESS_CODE_REQUIRED'
      );
    }

    const res = await invokeEdgeFunction<ManageEventsResponse>(
      'manage-events',
      { action: 'list' },
      accessCode
    );

    if (res.status === 401 || res.status === 403) {
      if (res.status === 401) authService.clearAllAccessCodes();
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unauthorized to fetch events.',
        res.data?.code || 'INVALID_ACCESS_CODE'
      );
    }

    if (!res.ok || !res.data?.events) {
      throw new Error(res.data?.error || `Failed to fetch events (HTTP ${res.status}).`);
    }

    return res.data.events;
  },

  async createEvent(input: CreateEventInput): Promise<HotelEvent> {
    if (!input.name.trim() || input.name.trim().length < 3) {
      throw new Error('Event name must be at least 3 characters.');
    }
    if (!input.event_date.trim()) {
      throw new Error('Event date is required.');
    }
    if (!input.start_time.trim() || !input.end_time.trim()) {
      throw new Error('Start time and end time are required.');
    }
    if (!Number.isInteger(input.capacity) || input.capacity < 1) {
      throw new Error('Event capacity must be a positive whole number.');
    }

    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.createEvent(input);
    }

    const actor = authService.getCurrentActor();
    const accessCode = authService.getStoredAccessCode('front_office');
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError('Staff sign-in required to create events.', 'AUTH_REQUIRED');
    }
    if (actor && !ROLE_PERMISSIONS.canManageEvents(actor.role)) {
      throw new AccessUnauthorizedError(
        'Only Admin or Manager can create events.',
        'FORBIDDEN_ROLE'
      );
    }

    const res = await invokeEdgeFunction<ManageEventsResponse>(
      'manage-events',
      {
        action: 'create',
        name: input.name.trim(),
        event_date: input.event_date.trim(),
        start_time: input.start_time.trim(),
        end_time: input.end_time.trim(),
        event_timing:
          input.event_timing?.trim() || `${input.start_time.trim()} – ${input.end_time.trim()}`,
        venue: input.venue.trim(),
        description: input.description?.trim() || null,
        capacity: input.capacity,
        ticket_price: input.ticket_price,
        veg_nonveg_enabled: input.veg_nonveg_enabled,
        allow_unpaid_entry: Boolean(input.allow_unpaid_entry),
        status: input.status,
      },
      accessCode
    );

    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unauthorized to create event.',
        res.data?.code || 'INVALID_ACCESS_CODE'
      );
    }

    if (!res.ok || !res.data?.event) {
      throw new Error(res.data?.error || `Failed to create event (HTTP ${res.status}).`);
    }

    emitDemoDataUpdated();
    return res.data.event;
  },

  async updateEvent(input: UpdateEventInput): Promise<HotelEvent> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.updateEvent(input);
    }

    const actor = authService.getCurrentActor();
    const accessCode = authService.getStoredAccessCode('front_office');
    if (!actor && !accessCode) {
      throw new AccessUnauthorizedError('Staff sign-in required to update events.', 'AUTH_REQUIRED');
    }
    if (actor && !ROLE_PERMISSIONS.canManageEvents(actor.role)) {
      throw new AccessUnauthorizedError(
        'Only Admin or Manager can edit events.',
        'FORBIDDEN_ROLE'
      );
    }

    const res = await invokeEdgeFunction<ManageEventsResponse>(
      'manage-events',
      {
        action: 'update',
        ...input,
      },
      accessCode
    );

    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unauthorized to edit event.',
        res.data?.code || 'UNAUTHORIZED'
      );
    }

    if (!res.ok || !res.data?.event) {
      throw new Error(res.data?.error || `Failed to update event (HTTP ${res.status}).`);
    }

    emitDemoDataUpdated();
    return res.data.event;
  },
};
