import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  authorizeStaffRequest,
  verifyRoleAccessCode,
  type AppUserRole,
} from '../_shared/accessControl.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

const VALID_ROLES = new Set<AppUserRole>(['admin', 'manager', 'gate_staff']);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action : 'me';
    const supabase = getSupabaseAdmin();

    // 1. Public check: does the project already have at least one active Admin?
    if (action === 'bootstrap_status') {
      const { count, error } = await supabase
        .from('staff_profiles')
        .select('user_id', { count: 'exact', head: true })
        .eq('role', 'admin')
        .eq('is_active', true);

      if (error) {
        console.error('admin-staff bootstrap_status error:', {
          code: error.code ?? null,
          message: error.message ?? 'Unknown database error',
        });

        const isMissingTable =
          error.code === 'PGRST205' ||
          error.code === '42P01' ||
          /Could not find the table/i.test(error.message ?? '');

        if (isMissingTable) {
          return jsonResponse({ needs_bootstrap: true, table_ready: false }, 200);
        }

        return jsonResponse(
          {
            error: 'Staff authorization service error. Please verify database permissions.',
            code: error.code ?? 'STAFF_PROFILE_ERROR',
          },
          500
        );
      }

      return jsonResponse({ needs_bootstrap: (count ?? 0) === 0, table_ready: true }, 200);
    }

    // 2. First-time Admin Bootstrap (only allowed when 0 active admins exist + verified by FRONT_OFFICE_ACCESS_CODE)
    if (action === 'bootstrap_admin') {
      const setupCode = typeof body?.setup_code === 'string' ? body.setup_code : '';
      const codeCheck = verifyRoleAccessCode('front_office', setupCode);
      if (!codeCheck.ok) {
        return jsonResponse({ error: codeCheck.message, code: codeCheck.code }, codeCheck.status);
      }

      const { count, error: countErr } = await supabase
        .from('staff_profiles')
        .select('user_id', { count: 'exact', head: true })
        .eq('role', 'admin')
        .eq('is_active', true);

      if (countErr) {
        return jsonResponse(
          { error: 'Please apply the V2.1 database migration (202612060003) before creating staff accounts.' },
          400
        );
      }

      if ((count ?? 0) > 0) {
        return jsonResponse(
          { error: 'An Admin account already exists. Please sign in with your Admin credentials.' },
          409
        );
      }

      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      const fullName = typeof body?.full_name === 'string' ? body.full_name.trim() : '';

      if (!email || !email.includes('@')) {
        return jsonResponse({ error: 'Valid admin email address is required.' }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ error: 'Password must be at least 6 characters.' }, 400);
      }
      if (fullName.length < 2) {
        return jsonResponse({ error: 'Full name is required.' }, 400);
      }

      const { data: createdAuth, error: authErr } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, role: 'admin' },
      });

      if (authErr || !createdAuth?.user) {
        return jsonResponse({ error: authErr?.message || 'Failed to create admin user.' }, 400);
      }

      const { data: profile, error: profErr } = await supabase
        .from('staff_profiles')
        .insert({
          user_id: createdAuth.user.id,
          email,
          full_name: fullName,
          role: 'admin',
          is_active: true,
        })
        .select('*')
        .single();

      if (profErr) {
        return jsonResponse({ error: profErr.message }, 400);
      }

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: createdAuth.user.id,
        staff_name: fullName,
        staff_role: 'admin',
        action: 'BOOTSTRAP_ADMIN',
        target_type: 'staff',
        target_id: email,
      });

      return jsonResponse({ profile }, 201);
    }

    // 3. Get current authenticated staff profile
    if (action === 'me') {
      const auth = await authorizeStaffRequest(req, ['admin', 'manager', 'gate_staff'], {
        allowAccessCodeFallback: false,
      });
      if (!auth.ok) {
        return jsonResponse({ error: auth.message, code: auth.code }, auth.status);
      }
      return jsonResponse({ actor: auth.actor }, 200);
    }

    // 4. All Admin-only Staff Management operations
    const adminAuth = await authorizeStaffRequest(req, ['admin'], {
      allowAccessCodeFallback: false,
    });
    if (!adminAuth.ok) {
      return jsonResponse({ error: adminAuth.message, code: adminAuth.code }, adminAuth.status);
    }

    if (action === 'list') {
      const { data: staff, error: staffErr } = await supabase
        .from('staff_profiles')
        .select('*')
        .order('created_at', { ascending: true });

      if (staffErr) {
        return jsonResponse({ error: staffErr.message }, 500);
      }

      const { data: logs, error: logsErr } = await supabase
        .from('staff_activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (logsErr) {
        return jsonResponse({ error: logsErr.message }, 500);
      }

      return jsonResponse({ staff: staff ?? [], activity_logs: logs ?? [] }, 200);
    }

    if (action === 'create') {
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      const fullName = typeof body?.full_name === 'string' ? body.full_name.trim() : '';
      const role = body?.role as AppUserRole;

      if (!email || !email.includes('@')) {
        return jsonResponse({ error: 'Valid email address is required.' }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ error: 'Password must be at least 6 characters.' }, 400);
      }
      if (fullName.length < 2) {
        return jsonResponse({ error: 'Full name is required.' }, 400);
      }
      if (!VALID_ROLES.has(role)) {
        return jsonResponse({ error: 'Role must be admin, manager, or gate_staff.' }, 400);
      }

      const { data: createdAuth, error: authErr } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, role },
      });

      if (authErr || !createdAuth?.user) {
        return jsonResponse({ error: authErr?.message || 'Failed to create staff user.' }, 400);
      }

      const { data: profile, error: profErr } = await supabase
        .from('staff_profiles')
        .insert({
          user_id: createdAuth.user.id,
          email,
          full_name: fullName,
          role,
          is_active: true,
        })
        .select('*')
        .single();

      if (profErr) {
        return jsonResponse({ error: profErr.message }, 400);
      }

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: adminAuth.actor.userId,
        staff_name: adminAuth.actor.fullName,
        staff_role: adminAuth.actor.role,
        action: 'CREATE_STAFF',
        target_type: 'staff',
        target_id: email,
        details: { created_role: role, created_name: fullName },
      });

      return jsonResponse({ staff_member: profile }, 201);
    }

    if (action === 'update') {
      const userId = typeof body?.user_id === 'string' ? body.user_id.trim() : '';
      if (!userId) {
        return jsonResponse({ error: 'user_id is required.' }, 400);
      }

      if (userId === adminAuth.actor.userId && body?.is_active === false) {
        return jsonResponse({ error: 'You cannot deactivate your own active Admin account.' }, 400);
      }

      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body?.full_name === 'string' && body.full_name.trim().length >= 2) {
        updates.full_name = body.full_name.trim();
      }
      if (body?.role !== undefined) {
        if (!VALID_ROLES.has(body.role)) {
          return jsonResponse({ error: 'Invalid role.' }, 400);
        }
        updates.role = body.role;
      }
      if (typeof body?.is_active === 'boolean') {
        updates.is_active = body.is_active;
      }

      const { data: updated, error: updateErr } = await supabase
        .from('staff_profiles')
        .update(updates)
        .eq('user_id', userId)
        .select('*')
        .single();

      if (updateErr) {
        return jsonResponse({ error: updateErr.message }, 400);
      }

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: adminAuth.actor.userId,
        staff_name: adminAuth.actor.fullName,
        staff_role: adminAuth.actor.role,
        action: 'UPDATE_STAFF',
        target_type: 'staff',
        target_id: updated.email,
        details: updates,
      });

      return jsonResponse({ staff_member: updated }, 200);
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    console.error('admin-staff error:', err);
    return jsonResponse({ error: 'Unexpected error in staff management.' }, 500);
  }
});
