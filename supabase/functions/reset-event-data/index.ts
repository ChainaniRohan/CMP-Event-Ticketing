import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeStaffRequest } from '../_shared/accessControl.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

const REQUIRED_CONFIRMATION_PHRASE = 'RESET EVENT DATA';
const FRESH_SESSION_MAX_AGE_SEC = 30 * 60;

function extractJwtIssuedAtSeconds(req: Request): number | null {
  const customJwt = req.headers.get('x-user-jwt')?.trim();
  const authHeader = req.headers.get('Authorization')?.trim();
  const token =
    customJwt ||
    (authHeader && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '');
  if (!token || !token.includes('.')) return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64);
    const payload = JSON.parse(json) as { iat?: number };
    return typeof payload.iat === 'number' ? payload.iat : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // Strictly active Admin JWT ONLY — Managers and Gate Staff always receive 403
  const auth = await authorizeStaffRequest(req, ['admin'], {
    allowAccessCodeFallback: false,
  });
  if (!auth.ok) {
    return jsonResponse({ error: auth.message, code: auth.code }, auth.status);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action.trim() : 'preview';
    const supabase = getSupabaseAdmin();

    if (action === 'preview') {
      const { data, error } = await supabase.rpc('get_cmp_reset_preview');
      if (error) {
        return jsonResponse({ error: error.message || 'Failed to inspect reset preview.' }, 500);
      }
      return jsonResponse({ preview: data }, 200);
    }

    if (action === 'backup_export') {
      const [
        eventsRes,
        bookingsRes,
        paymentsRes,
        entryLogsRes,
        reversalsRes,
        checkoutsRes,
        leadsRes,
        leadCallsRes,
      ] = await Promise.all([
        supabase.from('events').select('*').order('created_at', { ascending: true }),
        supabase.from('bookings').select('*').order('created_at', { ascending: true }),
        supabase.from('payment_transactions').select('*').order('created_at', { ascending: true }),
        supabase.from('entry_logs').select('*').order('entry_time', { ascending: true }),
        supabase.from('entry_reversals').select('*').order('created_at', { ascending: true }),
        supabase.from('guest_checkouts').select('*').order('checkout_time', { ascending: true }),
        supabase.from('potential_customers').select('*').order('created_at', { ascending: true }),
        supabase.from('lead_call_history').select('*').order('created_at', { ascending: true }),
      ]);

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: auth.actor.userId,
        staff_name: auth.actor.fullName,
        staff_role: auth.actor.role,
        action: 'EXPORT_PRE_RESET_BACKUP',
        target_type: 'system',
        target_id: 'operational_backup',
      });

      return jsonResponse(
        {
          exported_at: new Date().toISOString(),
          exported_by: auth.actor.email,
          events: eventsRes.data ?? [],
          bookings: bookingsRes.data ?? [],
          payment_transactions: paymentsRes.data ?? [],
          entry_logs: entryLogsRes.data ?? [],
          entry_reversals: reversalsRes.data ?? [],
          guest_checkouts: checkoutsRes.data ?? [],
          potential_customers: leadsRes.data ?? [],
          lead_call_history: leadCallsRes.data ?? [],
        },
        200
      );
    }

    if (action === 'execute') {
      const confirmationPhrase =
        typeof body?.confirmation_phrase === 'string' ? body.confirmation_phrase.trim() : '';
      const confirmed = body?.confirmed === true;
      const reauthPassword =
        typeof body?.reauth_password === 'string' ? body.reauth_password : '';
      const approvedIds: string[] = Array.isArray(body?.approved_qa_event_ids)
        ? body.approved_qa_event_ids.filter((id: unknown): id is string => typeof id === 'string')
        : [];

      if (confirmationPhrase !== REQUIRED_CONFIRMATION_PHRASE) {
        return jsonResponse(
          {
            error: `Exact confirmation phrase "${REQUIRED_CONFIRMATION_PHRASE}" is required.`,
            code: 'INVALID_CONFIRMATION_PHRASE',
          },
          400
        );
      }

      if (!confirmed) {
        return jsonResponse(
          {
            error: 'Final explicit confirmation checkbox is required before reset execution.',
            code: 'CONFIRMATION_REQUIRED',
          },
          400
        );
      }

      // Enforce fresh authenticated Admin session (token issued <= 30m ago OR fresh password verification)
      const iat = extractJwtIssuedAtSeconds(req);
      const nowSec = Math.floor(Date.now() / 1000);
      const tokenIsFresh = iat !== null && nowSec - iat <= FRESH_SESSION_MAX_AGE_SEC;

      if (!tokenIsFresh) {
        if (!reauthPassword || !auth.actor.email) {
          return jsonResponse(
            {
              error: 'Your Admin session is older than 30 minutes. Please enter your Admin password to confirm this reset.',
              code: 'FRESH_AUTH_REQUIRED',
            },
            401
          );
        }
        const reauthClient = getSupabaseAdmin();
        const { error: reauthErr } = await reauthClient.auth.signInWithPassword({
          email: auth.actor.email,
          password: reauthPassword,
        });
        if (reauthErr) {
          return jsonResponse(
            {
              error: 'Admin password verification failed. Reset aborted.',
              code: 'REAUTH_FAILED',
            },
            401
          );
        }
      }

      const { data, error } = await supabase.rpc('reset_cmp_event_data', {
        p_approved_qa_event_ids: approvedIds,
        p_staff_user_id: auth.actor.userId,
        p_staff_name: auth.actor.fullName,
        p_staff_role: auth.actor.role,
      });

      if (error) {
        return jsonResponse({ error: error.message || 'Event data reset failed.' }, 400);
      }

      return jsonResponse({ result: data }, 200);
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    console.error('reset-event-data error:', err);
    return jsonResponse({ error: 'Unexpected error in reset-event-data.' }, 500);
  }
});
