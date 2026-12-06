import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeStaffRequest } from '../_shared/accessControl.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

const VALID_STATUSES = new Set(['Upcoming', 'Ongoing', 'Completed', 'Cancelled']);

function toSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'cmp-event'}-${suffix}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action : 'list';
    const supabase = getSupabaseAdmin();

    if (action === 'list') {
      const auth = await authorizeStaffRequest(req, ['admin', 'manager', 'gate_staff']);
      if (!auth.ok) {
        return jsonResponse({ error: auth.message, code: auth.code }, auth.status);
      }

      const { data, error } = await supabase
        .from('events')
        .select('*')
        .order('created_at', { ascending: true });

      if (error) {
        return jsonResponse({ error: error.message || 'Failed to fetch events.' }, 500);
      }

      return jsonResponse({ events: data ?? [] }, 200);
    }

    if (action === 'create' || action === 'update') {
      const auth = await authorizeStaffRequest(req, ['admin', 'manager']);
      if (!auth.ok) {
        return jsonResponse({ error: auth.message, code: auth.code }, auth.status);
      }

      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      const eventDate = typeof body?.event_date === 'string' ? body.event_date.trim() : '';
      const startTime =
        typeof body?.start_time === 'string' && body.start_time.trim()
          ? body.start_time.trim()
          : '8:00 PM';
      const endTime =
        typeof body?.end_time === 'string' && body.end_time.trim()
          ? body.end_time.trim()
          : '1:00 AM';
      const eventTiming =
        typeof body?.event_timing === 'string' && body.event_timing.trim()
          ? body.event_timing.trim()
          : `${startTime} – ${endTime}`;
      const venue =
        typeof body?.venue === 'string' && body.venue.trim()
          ? body.venue.trim()
          : 'Hotel CM Park';
      const description =
        typeof body?.description === 'string' ? body.description.trim() : '';
      const capacity = body?.capacity !== undefined ? Number(body.capacity) : 300;
      const ticketPrice = body?.ticket_price !== undefined ? Number(body.ticket_price) : 0;
      const vegNonvegEnabled =
        typeof body?.veg_nonveg_enabled === 'boolean' ? body.veg_nonveg_enabled : true;
      const allowUnpaidEntry =
        typeof body?.allow_unpaid_entry === 'boolean' ? body.allow_unpaid_entry : false;
      const status = typeof body?.status === 'string' ? body.status.trim() : 'Upcoming';

      if (action === 'create') {
        if (!name || name.length < 3) {
          return jsonResponse({ error: 'Event name must be at least 3 characters.' }, 400);
        }
        if (!eventDate) {
          return jsonResponse({ error: 'Event date is required.' }, 400);
        }
      }
      if (!Number.isInteger(capacity) || capacity < 1) {
        return jsonResponse({ error: 'Capacity must be a positive whole number.' }, 400);
      }
      if (!Number.isFinite(ticketPrice) || ticketPrice < 0) {
        return jsonResponse({ error: 'Ticket price cannot be negative.' }, 400);
      }
      if (!VALID_STATUSES.has(status)) {
        return jsonResponse({ error: 'Invalid event status.' }, 400);
      }

      if (action === 'create') {
        const { data, error } = await supabase
          .from('events')
          .insert({
            slug: toSlug(name),
            name,
            event_date: eventDate,
            event_timing: eventTiming,
            start_time: startTime,
            end_time: endTime,
            venue,
            description: description || null,
            capacity,
            ticket_price: ticketPrice,
            veg_nonveg_enabled: vegNonvegEnabled,
            allow_unpaid_entry: allowUnpaidEntry,
            status,
            is_active: status !== 'Completed' && status !== 'Cancelled',
          })
          .select('*')
          .single();

        if (error) {
          return jsonResponse({ error: error.message || 'Failed to create event.' }, 400);
        }

        return jsonResponse({ event: data }, 201);
      }

      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      if (!id) {
        return jsonResponse({ error: 'Event id is required for update.' }, 400);
      }

      const { data, error } = await supabase
        .from('events')
        .update({
          ...(name ? { name } : {}),
          ...(eventDate ? { event_date: eventDate } : {}),
          event_timing: eventTiming,
          start_time: startTime,
          end_time: endTime,
          venue,
          description: description || null,
          capacity,
          ticket_price: ticketPrice,
          veg_nonveg_enabled: vegNonvegEnabled,
          allow_unpaid_entry: allowUnpaidEntry,
          status,
          is_active: status !== 'Completed' && status !== 'Cancelled',
        })
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        return jsonResponse({ error: error.message || 'Failed to update event.' }, 400);
      }

      return jsonResponse({ event: data }, 200);
    }

    if (action === 'delete') {
      const adminAuth = await authorizeStaffRequest(req, ['admin'], {
        allowAccessCodeFallback: false,
      });
      if (!adminAuth.ok) {
        return jsonResponse({ error: adminAuth.message, code: adminAuth.code }, adminAuth.status);
      }
      return jsonResponse(
        {
          error: 'Deleting events directly is restricted to Owner Admin database operations.',
          code: 'EVENT_DELETE_RESTRICTED',
        },
        403
      );
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    console.error('manage-events error:', err);
    return jsonResponse({ error: 'Unexpected error while managing events.' }, 500);
  }
});
