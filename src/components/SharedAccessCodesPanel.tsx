import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Power,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import { authService, type StaffRole } from '../services/authService';
import type { AppUserRole } from '../types/booking';
import { formatDateTime } from '../utils/formatters';

interface AccessCodeStatusItem {
  role: StaffRole;
  label: string;
  app_role: AppUserRole;
  is_configured: boolean;
  is_enabled: boolean;
  code_version: number;
  updated_at: string | null;
  updated_by_name: string | null;
  active_sessions: number;
}

export function SharedAccessCodesPanel() {
  const [items, setItems] = useState<AccessCodeStatusItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [draftCodes, setDraftCodes] = useState<Record<StaffRole, string>>({
    front_office: '',
    gate_scanner: '',
  });
  const [showCode, setShowCode] = useState<Record<StaffRole, boolean>>({
    front_office: false,
    gate_scanner: false,
  });
  const [busyRole, setBusyRole] = useState<StaffRole | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadStatuses = useCallback(async () => {
    setIsLoading(true);
    try {
      const list = await authService.listSharedAccessCodes();
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load shared access code settings.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatuses();
  }, [loadStatuses]);

  const handleRotate = async (e: FormEvent, role: StaffRole) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const nextCode = (draftCodes[role] ?? '').trim();
    if (nextCode.length < 6) {
      setError('Shared access code must be at least 6 characters long.');
      return;
    }

    setBusyRole(role);
    try {
      const res = await authService.rotateSharedAccessCode(role, nextCode);
      setDraftCodes((prev) => ({ ...prev, [role]: '' }));
      setSuccess(
        `${role === 'front_office' ? 'Front Office' : 'Gate Scanner'} access code rotated to v${res.code_version}. ${res.revoked_sessions} previous desk session(s) signed out.`
      );
      await loadStatuses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rotate shared access code.');
    } finally {
      setBusyRole(null);
    }
  };

  const handleToggle = async (item: AccessCodeStatusItem) => {
    setError(null);
    setSuccess(null);
    setBusyRole(item.role);
    try {
      await authService.toggleSharedAccessCode(item.role, !item.is_enabled);
      setSuccess(
        `${item.label} ${!item.is_enabled ? 'enabled' : 'disabled and active sessions revoked'}.`
      );
      await loadStatuses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update access code status.');
    } finally {
      setBusyRole(null);
    }
  };

  return (
    <section className="cmp-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-warmwhite px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-burgundy text-champagne">
            <KeyRound className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-display text-lg font-bold text-charcoal">
              Shared Desk Access Codes
            </h3>
            <p className="text-xs text-charcoal-muted">
              Rotate or disable Front Office &amp; Gate Scanner shared codes. Rotating immediately revokes older active desk sessions.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadStatuses()}
          disabled={isLoading}
          className="cmp-btn-secondary py-1.5 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="space-y-4 p-5 sm:p-6">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700"
          >
            {error}
          </div>
        )}

        {success && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {items.map((item) => {
            const isFrontOffice = item.role === 'front_office';
            const isBusy = busyRole === item.role;
            return (
              <div
                key={item.role}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-stone-200 bg-stone-50/70 p-4"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isFrontOffice ? (
                        <Briefcase className="h-4 w-4 text-burgundy" />
                      ) : (
                        <QrCode className="h-4 w-4 text-burgundy" />
                      )}
                      <h4 className="font-display text-base font-bold text-charcoal">
                        {item.label}
                      </h4>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          item.is_configured && item.is_enabled
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {!item.is_configured
                          ? 'Not Configured'
                          : item.is_enabled
                          ? 'Enabled'
                          : 'Disabled'}
                      </span>
                      {item.is_configured && (
                        <span className="rounded-full bg-champagne-muted px-2 py-0.5 text-[11px] font-bold text-burgundy-dark">
                          v{item.code_version}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-charcoal-muted">
                    {isFrontOffice
                      ? 'Grants Front Office Desk access: Bookings, Payments, Potential Customers, Reports & Events (cannot reset DB or manage staff).'
                      : 'Grants Gate Scanner Desk access: QR Verification & Check-in Scanner only (all Front Office & Admin pages locked).'}
                  </p>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-charcoal-muted">
                    <span>
                      Active Sessions: <strong className="text-charcoal">{item.active_sessions}</strong>
                    </span>
                    {item.updated_at && (
                      <span>
                        Updated: <strong className="text-charcoal">{formatDateTime(item.updated_at)}</strong>
                        {item.updated_by_name ? ` by ${item.updated_by_name}` : ''}
                      </span>
                    )}
                  </div>
                </div>

                <form onSubmit={(e) => void handleRotate(e, item.role)} className="space-y-2.5">
                  <label
                    htmlFor={`rotate-code-${item.role}`}
                    className="block text-xs font-bold text-charcoal"
                  >
                    Set / Rotate {isFrontOffice ? 'Front Office' : 'Gate Scanner'} Code
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <input
                        id={`rotate-code-${item.role}`}
                        type={showCode[item.role] ? 'text' : 'password'}
                        value={draftCodes[item.role]}
                        onChange={(e) =>
                          setDraftCodes((prev) => ({ ...prev, [item.role]: e.target.value }))
                        }
                        placeholder="Enter new access code (min 6 chars)"
                        className="cmp-input pr-10 text-xs"
                        disabled={isBusy}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setShowCode((prev) => ({ ...prev, [item.role]: !prev[item.role] }))
                        }
                        aria-label={showCode[item.role] ? 'Hide code' : 'Show code'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-charcoal-muted hover:text-charcoal"
                      >
                        {showCode[item.role] ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="cmp-btn-primary whitespace-nowrap px-3.5 py-2 text-xs"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <KeyRound className="h-3.5 w-3.5" />
                      )}
                      <span>Rotate Code</span>
                    </button>
                  </div>
                </form>

                {item.is_configured && (
                  <div className="flex items-center justify-between border-t border-stone-200 pt-2.5 text-[11px] text-charcoal-muted">
                    <span>Stored strictly as one-way salted PBKDF2 hash.</span>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggle(item)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                        item.is_enabled
                          ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                          : 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="h-3 w-3" />
                      <span>{item.is_enabled ? 'Disable Code' : 'Enable Code'}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
