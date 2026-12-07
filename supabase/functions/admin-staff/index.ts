import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  authorizeStaffRequest,
  type AppUserRole,
} from '../_shared/accessControl.ts';
import {
  ensureAccessCodeRecord,
  hashAccessCode,
  type SharedAccessRole,
} from '../_shared/accessCodeCrypto.ts';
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

    // 2. First-time Admin Bootstrap is permanently disabled after owner Admin provisioning
    if (action === 'bootstrap_admin') {
      return jsonResponse(
        {
          error: 'First-time Admin setup is disabled. Admin accounts are owner-managed.',
          code: 'ADMIN_BOOTSTRAP_DISABLED',
        },
        403
      );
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
      if (role === ('admin' as AppUserRole)) {
        return jsonResponse(
          {
            error: 'Creating additional Admin accounts is disabled. Only Manager and Gate Staff roles are permitted.',
            code: 'ADMIN_CREATION_DISABLED',
          },
          403
        );
      }
      if (!VALID_ROLES.has(role)) {
        return jsonResponse({ error: 'Role must be manager or gate_staff.' }, 400);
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

      const { data: existingTarget } = await supabase
        .from('staff_profiles')
        .select('role')
        .eq('user_id', userId)
        .maybeSingle();

      if (existingTarget?.role === 'admin' || body?.role === 'admin') {
        return jsonResponse(
          {
            error: 'Admin accounts are owner-managed and cannot be created or role-modified from Staff Management.',
            code: 'ADMIN_ROLE_LOCKED',
          },
          403
        );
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

    if (action === 'delete') {
      const userId = typeof body?.user_id === 'string' ? body.user_id.trim() : '';
      if (!userId) {
        return jsonResponse({ error: 'user_id is required.' }, 400);
      }

      if (userId === adminAuth.actor.userId) {
        return jsonResponse({ error: 'Owner Admin cannot delete their own active account.' }, 403);
      }

      const { data: targetProfile, error: targetErr } = await supabase
        .from('staff_profiles')
        .select('user_id, email, full_name, role')
        .eq('user_id', userId)
        .maybeSingle();

      if (targetErr) {
        return jsonResponse({ error: targetErr.message }, 500);
      }

      if (targetProfile?.role === 'admin') {
        return jsonResponse(
          { error: 'Admin accounts are protected and cannot be deleted from Staff Management.', code: 'ADMIN_ROLE_LOCKED' },
          403
        );
      }

      const { error: deleteAuthErr } = await supabase.auth.admin.deleteUser(userId);
      if (deleteAuthErr && !/not found|User not found/i.test(deleteAuthErr.message ?? '')) {
        return jsonResponse({ error: deleteAuthErr.message || 'Failed to delete Auth user.' }, 400);
      }

      // Ensure profile is removed cleanly even if Auth user was already orphaned
      await supabase.from('staff_profiles').delete().eq('user_id', userId);

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: adminAuth.actor.userId,
        staff_name: adminAuth.actor.fullName,
        staff_role: adminAuth.actor.role,
        action: 'DELETE_STAFF',
        target_type: 'staff',
        target_id: targetProfile?.email || userId,
        details: { deleted_user_id: userId, deleted_role: targetProfile?.role ?? null },
      });

      return jsonResponse({ deleted: true, user_id: userId }, 200);
    }

    if (action === 'access_codes_status') {
      const roles: SharedAccessRole[] = ['front_office', 'gate_scanner'];
      const nowIso = new Date().toISOString();
      const statuses = await Promise.all(
        roles.map(async (role) => {
          const rec = await ensureAccessCodeRecord(supabase, role);
          const { count } = await supabase
            .from('shared_access_sessions')
            .select('id', { count: 'exact', head: true })
            .eq('role', role)
            .is('revoked_at', null)
            .or(`expires_at.is.null,expires_at.gt.${nowIso}`);

          return {
            role,
            label: role === 'front_office' ? 'Front Office Access Code' : 'Gate Scanner Access Code',
            app_role: role === 'front_office' ? 'manager' : 'gate_staff',
            is_configured: Boolean(rec),
            is_enabled: rec?.is_enabled ?? false,
            code_version: rec?.code_version ?? 0,
            expires_at: rec?.code_expires_at ?? null,
            updated_at: rec?.updated_at ?? null,
            updated_by_name: rec?.updated_by_name ?? null,
            active_sessions: count ?? 0,
          };
        })
      );

      return jsonResponse({ access_codes: statuses }, 200);
    }

    if (action === 'rotate_access_code') {
      const role = body?.role as SharedAccessRole;
      const newCode = typeof body?.new_code === 'string' ? body.new_code.trim() : '';
      const rawExpiresAt = typeof body?.expires_at === 'string' ? body.expires_at.trim() : '';
      let parsedExpiresAt: string | null = null;
      if (rawExpiresAt) {
        const dt = new Date(rawExpiresAt);
        if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
          return jsonResponse({ error: 'Optional expiry time must be a valid future date and time.' }, 400);
        }
        parsedExpiresAt = dt.toISOString();
      }
      if (role !== 'front_office' && role !== 'gate_scanner') {
        return jsonResponse({ error: 'Invalid shared access role.' }, 400);
      }
      if (newCode.length < 6) {
        return jsonResponse({ error: 'Access code must be at least 6 characters long.' }, 400);
      }

      const existing = await ensureAccessCodeRecord(supabase, role);
      const nextVersion = (existing?.code_version ?? 0) + 1;
      const { salt, hash } = await hashAccessCode(newCode);
      const nowIso = new Date().toISOString();

      const { error: upsertErr } = await supabase.from('shared_access_codes').upsert(
        {
          role,
          code_salt: salt,
          code_hash: hash,
          code_version: nextVersion,
          is_enabled: true,
          code_expires_at: parsedExpiresAt,
          updated_at: nowIso,
          updated_by: adminAuth.actor.userId,
          updated_by_name: adminAuth.actor.fullName,
        },
        { onConflict: 'role' }
      );

      if (upsertErr) {
        return jsonResponse({ error: upsertErr.message || 'Failed to update access code.' }, 500);
      }

      const { data: revokedRows } = await supabase
        .from('shared_access_sessions')
        .update({ revoked_at: nowIso })
        .eq('role', role)
        .is('revoked_at', null)
        .select('id');

      await supabase.from('shared_access_attempts').delete().eq('role', role);

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: adminAuth.actor.userId,
        staff_name: adminAuth.actor.fullName,
        staff_role: adminAuth.actor.role,
        action: 'ROTATE_ACCESS_CODE',
        target_type: 'shared_access_code',
        target_id: role,
        details: {
          code_version: nextVersion,
          expires_at: parsedExpiresAt,
          revoked_sessions: revokedRows?.length ?? 0,
        },
      });

      return jsonResponse(
        {
          rotated: true,
          role,
          code_version: nextVersion,
          expires_at: parsedExpiresAt,
          revoked_sessions: revokedRows?.length ?? 0,
        },
        200
      );
    }

    if (action === 'set_access_code_expiry') {
      const role = body?.role as SharedAccessRole;
      if (role !== 'front_office' && role !== 'gate_scanner') {
        return jsonResponse({ error: 'Invalid shared access role.' }, 400);
      }

      const existing = await ensureAccessCodeRecord(supabase, role);
      if (!existing) {
        return jsonResponse(
          { error: 'Access code must be configured before updating expiry.' },
          400
        );
      }

      const rawExpiresAt = typeof body?.expires_at === 'string' ? body.expires_at.trim() : '';
      let nextExpiresAt: string | null = null;
      if (rawExpiresAt) {
        const dt = new Date(rawExpiresAt);
        if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
          return jsonResponse(
            { error: 'Expiry date & time must be in the future (or clear for Infinite validity).' },
            400
          );
        }
        nextExpiresAt = dt.toISOString();
      }

      const nowIso = new Date().toISOString();
      const { error: expErr } = await supabase
        .from('shared_access_codes')
        .update({
          code_expires_at: nextExpiresAt,
          updated_at: nowIso,
          updated_by: adminAuth.actor.userId,
          updated_by_name: adminAuth.actor.fullName,
        })
        .eq('role', role);

      if (expErr) {
        return jsonResponse({ error: expErr.message || 'Failed to update expiry.' }, 500);
      }

      await supabase
        .from('shared_access_sessions')
        .update({ expires_at: nextExpiresAt })
        .eq('role', role)
        .eq('code_version', existing.code_version)
        .is('revoked_at', null);

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: adminAuth.actor.userId,
        staff_name: adminAuth.actor.fullName,
        staff_role: adminAuth.actor.role,
        action: 'SET_ACCESS_CODE_EXPIRY',
        target_type: 'shared_access_code',
        target_id: role,
        details: { expires_at: nextExpiresAt },
      });

      return jsonResponse({ updated: true, role, expires_at: nextExpiresAt }, 200);
    }

    if (action === 'toggle_access_code') {
      const role = body?.role as SharedAccessRole;
      const isEnabled = Boolean(body?.is_enabled);
      if (role !== 'front_office' && role !== 'gate_scanner') {
        return jsonResponse({ error: 'Invalid shared access role.' }, 400);
      }

      const existing = await ensureAccessCodeRecord(supabase, role);
      if (!existing) {
        return jsonResponse(
          { error: 'Access code must be configured before toggling.' },
          400
        );
      }

      const nowIso = new Date().toISOString();
      const { error: toggleErr } = await supabase
        .from('shared_access_codes')
        .update({
          is_enabled: isEnabled,
          updated_at: nowIso,
          updated_by: adminAuth.actor.userId,
          updated_by_name: adminAuth.actor.fullName,
        })
        .eq('role', role);

      if (toggleErr) {
        return jsonResponse({ error: toggleErr.message || 'Failed to update status.' }, 500);
      }

      if (!isEnabled) {
        await supabase
          .from('shared_access_sessions')
          .update({ revoked_at: nowIso })
          .eq('role', role)
          .is('revoked_at', null);
      }

      await supabase.from('staff_activity_logs').insert({
        staff_user_id: adminAuth.actor.userId,
        staff_name: adminAuth.actor.fullName,
        staff_role: adminAuth.actor.role,
        action: 'TOGGLE_ACCESS_CODE',
        target_type: 'shared_access_code',
        target_id: role,
        details: { is_enabled: isEnabled },
      });

      return jsonResponse({ updated: true, role, is_enabled: isEnabled }, 200);
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    console.error('admin-staff error:', err);
    return jsonResponse({ error: 'Unexpected error in staff management.' }, 500);
  }
});
