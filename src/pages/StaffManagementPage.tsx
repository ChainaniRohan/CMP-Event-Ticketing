import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Loader2,
  Shield,
  ShieldAlert,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { ResetEventDataPanel } from '../components/ResetEventDataPanel';
import { SharedAccessCodesPanel } from '../components/SharedAccessCodesPanel';
import { StaffAccessGate } from '../components/StaffAccessGate';
import { APP_CONFIG } from '../lib/config';
import { authService, ROLE_PERMISSIONS } from '../services/authService';
import type { AppUserRole, StaffActivityLog, StaffProfile } from '../types/booking';
import { formatDateTime } from '../utils/formatters';

export function StaffManagementPage() {
  const actor = authService.getCurrentActor();
  const isAdmin = Boolean(actor && ROLE_PERMISSIONS.canManageStaff(actor.role));

  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [activityLogs, setActivityLogs] = useState<StaffActivityLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AppUserRole>('gate_staff');
  const [isCreating, setIsCreating] = useState(false);
  const [formMsg, setFormMsg] = useState<string | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      if (!isAdmin) {
        setIsLoading(false);
        return;
      }
      if (!silent) {
        setIsLoading(true);
      }
      setError(null);
      try {
        const res = await authService.listStaffAndActivity();
        setStaff(res.staff);
        setActivityLogs(res.activity_logs);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load staff management data.');
      } finally {
        if (!silent) {
          setIsLoading(false);
        }
      }
    },
    [isAdmin]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateStaff = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFormMsg(null);
    setIsCreating(true);
    try {
      const created = await authService.createStaffMember({
        full_name: fullName,
        email,
        password,
        role,
      });
      setFullName('');
      setEmail('');
      setPassword('');
      setRole('gate_staff');
      setFormMsg(`Staff account created for ${created.full_name} (${created.role}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add staff member.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleToggleActive = async (member: StaffProfile) => {
    setError(null);
    try {
      await authService.updateStaffMember({
        user_id: member.user_id,
        is_active: !member.is_active,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update staff status.');
    }
  };

  const handleRoleChange = async (member: StaffProfile, nextRole: AppUserRole) => {
    setError(null);
    try {
      await authService.updateStaffMember({
        user_id: member.user_id,
        role: nextRole,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update role.');
    }
  };

  if (APP_CONFIG.isSupabaseConfigured && !actor) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <StaffAccessGate
          role="any"
          title="Admin Sign In Required"
          description="Sign in with an Admin / Owner account to manage Hotel CM Park staff accounts."
          onUnlocked={() => window.location.reload()}
        />
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="cmp-card space-y-4 p-8">
          <ShieldAlert className="mx-auto h-10 w-10 text-burgundy" />
          <h2 className="font-display text-2xl font-bold text-charcoal">Admin Only</h2>
          <p className="text-sm text-charcoal-muted">
            Staff account management and activity audits are restricted to the Admin / Owner role.
          </p>
          <Link to="/" className="cmp-btn-primary w-full">
            Return Home
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-charcoal sm:text-3xl">
          Staff Accounts &amp; Activity Audit
        </h2>
        <p className="text-sm text-charcoal-muted">
          Add staff members, assign Admin / Manager / Gate Staff roles, activate or deactivate accounts, and audit check-in activity.
        </p>
      </div>

      {/* Add Staff Form */}
      <div className="cmp-card overflow-hidden">
        <div className="border-b border-champagne/30 bg-champagne-muted/60 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-burgundy" />
            <h3 className="font-display text-xl font-bold text-charcoal">Add Staff Account</h3>
          </div>
        </div>

        <form onSubmit={handleCreateStaff} className="space-y-4 p-5 sm:p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full Name"
              className="cmp-input py-2.5 text-sm"
            />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email Address"
              className="cmp-input py-2.5 text-sm"
            />
            <input
              type="password"
              required={APP_CONFIG.isSupabaseConfigured}
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={APP_CONFIG.isSupabaseConfigured ? 'Password (min 6 chars)' : 'Demo Password (optional)'}
              className="cmp-input py-2.5 text-sm"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AppUserRole)}
              className="cmp-input py-2.5 text-sm"
            >
              <option value="gate_staff">Gate Staff (Scanner Only)</option>
              <option value="manager">Manager (Bookings, Leads, Reports, Scanner)</option>
            </select>
          </div>

          {formMsg && (
            <div className="rounded-xl bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800">
              {formMsg}
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-xl bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-800">
              {error}
            </div>
          )}

          <button type="submit" disabled={isCreating} className="cmp-btn-primary">
            {isCreating ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            <span>Create Staff Account</span>
          </button>
        </form>
      </div>

      {/* Staff Directory + Activity Log */}
      {isLoading ? (
        <div className="cmp-card flex items-center justify-center gap-3 py-12 text-sm text-charcoal-muted">
          <Loader2 className="h-5 w-5 animate-spin text-burgundy" />
          <span>Loading staff accounts...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="cmp-card overflow-hidden">
            <div className="flex items-center gap-2 border-b border-stone-200 bg-warmwhite px-5 py-4">
              <Shield className="h-4 w-4 text-burgundy" />
              <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal">
                Registered Staff ({staff.length})
              </h3>
            </div>
            <div className="divide-y divide-stone-100">
              {staff.map((m) => (
                <div
                  key={m.user_id}
                  className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <p className="font-bold text-charcoal">
                      {m.full_name}{' '}
                      <span
                        className={`ml-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          m.is_active
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {m.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </p>
                    <p className="text-xs text-charcoal-muted">{m.email}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    {m.role === 'admin' ? (
                      <span className="rounded-lg border border-champagne bg-champagne-muted px-2.5 py-1.5 text-xs font-bold text-burgundy">
                        Admin / Owner (Locked)
                      </span>
                    ) : (
                      <>
                        <select
                          aria-label={`Role for ${m.full_name}`}
                          value={m.role}
                          onChange={(e) => void handleRoleChange(m, e.target.value as AppUserRole)}
                          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-charcoal"
                        >
                          <option value="manager">Manager</option>
                          <option value="gate_staff">Gate Staff</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => void handleToggleActive(m)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                            m.is_active
                              ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                              : 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          {m.is_active ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                          <span>{m.is_active ? 'Deactivate' : 'Activate'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(`Permanently remove staff account ${m.email}?`)) return;
                            try {
                              await authService.deleteStaffMember(m.user_id);
                              await loadData(true);
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Failed to remove staff account.');
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="cmp-card overflow-hidden">
            <div className="flex items-center gap-2 border-b border-stone-200 bg-warmwhite px-5 py-4">
              <Activity className="h-4 w-4 text-burgundy" />
              <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal">
                Staff Activity Log ({activityLogs.length})
              </h3>
            </div>
            {activityLogs.length === 0 ? (
              <p className="p-8 text-center text-xs text-charcoal-muted">
                No staff activity recorded yet.
              </p>
            ) : (
              <ul className="max-h-[420px] divide-y divide-stone-100 overflow-y-auto">
                {activityLogs.map((log) => (
                  <li key={log.id} className="px-5 py-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-charcoal">{log.staff_name}</span>
                      <span className="rounded bg-champagne-muted px-2 py-0.5 font-mono text-[10px] font-bold text-burgundy">
                        {log.action}
                      </span>
                    </div>
                    <p className="mt-0.5 text-charcoal-soft">
                      Target: <strong>{log.target_id || log.target_type}</strong> • Role:{' '}
                      {log.staff_role}
                    </p>
                    <p className="mt-0.5 text-[10px] text-charcoal-muted">
                      {formatDateTime(log.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <SharedAccessCodesPanel />

      <ResetEventDataPanel onResetComplete={() => void loadData(true)} />
    </main>
  );
}
