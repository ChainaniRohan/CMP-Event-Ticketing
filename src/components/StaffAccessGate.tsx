import { useState, type FormEvent } from 'react';
import {
  Briefcase,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import { authService, type StaffRole } from '../services/authService';

interface StaffAccessGateProps {
  role: StaffRole | 'any';
  title: string;
  description: string;
  onUnlocked: () => void;
}

type AccessMode = 'owner_admin' | 'front_office' | 'gate_scanner';

function resolveInitialMode(role: StaffRole | 'any', title: string): AccessMode {
  if (title.toLowerCase().includes('admin')) {
    return 'owner_admin';
  }
  if (role === 'gate_scanner') {
    return 'gate_scanner';
  }
  return 'front_office';
}

export function StaffAccessGate({
  role,
  title,
  description,
  onUnlocked,
}: StaffAccessGateProps) {
  const [mode, setMode] = useState<AccessMode>(() => resolveInitialMode(role, title));

  // Owner Admin Email/Password state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Shared Access Code state (Front Office / Gate Scanner)
  const [accessCode, setAccessCode] = useState('');
  const [showAccessCode, setShowAccessCode] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleModeChange = (nextMode: AccessMode) => {
    setMode(nextMode);
    setError(null);
    setAccessCode('');
  };

  const handleAdminSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Please enter your Owner Admin email and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      await authService.signInWithEmail(email, password);
      setPassword('');
      onUnlocked();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Sign in failed. Verify your email and password.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAccessCodeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const targetRole: StaffRole = mode === 'gate_scanner' ? 'gate_scanner' : 'front_office';
    if (!accessCode.trim()) {
      setError(
        targetRole === 'front_office'
          ? 'Please enter the Front Office access code.'
          : 'Please enter the Gate Scanner access code.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await authService.verifyAndStoreAccessCode(targetRole, accessCode);
      setAccessCode('');
      onUnlocked();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Invalid access code. Please verify with Hotel Admin.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg py-6 sm:py-10">
      <div className="cmp-card overflow-hidden">
        <div className="border-b border-champagne/40 bg-gradient-to-br from-burgundy-dark to-burgundy px-6 py-6 text-warmwhite">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-champagne/45 bg-black/25 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-champagne">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Hotel CM Park • Staff Access</span>
          </div>
          <h2 className="font-display text-2xl font-bold">{title}</h2>
          <p className="mt-1 text-sm text-champagne-light/90">{description}</p>
        </div>

        <div className="space-y-5 p-6">
          {/* Clean 3-Mode Role Selector */}
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-charcoal-muted">
              Select Access Mode
            </p>
            <div
              role="tablist"
              aria-label="Staff access mode"
              className="grid grid-cols-3 gap-1.5 rounded-xl bg-stone-100 p-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'front_office'}
                onClick={() => handleModeChange('front_office')}
                className={`flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-2.5 text-center text-xs font-bold transition sm:flex-row sm:gap-1.5 ${
                  mode === 'front_office'
                    ? 'bg-white text-burgundy shadow-sm ring-1 ring-burgundy/20'
                    : 'text-charcoal-muted hover:text-charcoal'
                }`}
              >
                <Briefcase className="h-3.5 w-3.5 shrink-0" />
                <span>Front Office</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'gate_scanner'}
                onClick={() => handleModeChange('gate_scanner')}
                className={`flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-2.5 text-center text-xs font-bold transition sm:flex-row sm:gap-1.5 ${
                  mode === 'gate_scanner'
                    ? 'bg-white text-burgundy shadow-sm ring-1 ring-burgundy/20'
                    : 'text-charcoal-muted hover:text-charcoal'
                }`}
              >
                <QrCode className="h-3.5 w-3.5 shrink-0" />
                <span>Gate Scanner</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'owner_admin'}
                onClick={() => handleModeChange('owner_admin')}
                className={`flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-2.5 text-center text-xs font-bold transition sm:flex-row sm:gap-1.5 ${
                  mode === 'owner_admin'
                    ? 'bg-white text-burgundy shadow-sm ring-1 ring-burgundy/20'
                    : 'text-charcoal-muted hover:text-charcoal'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>Owner Admin</span>
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700"
            >
              {error}
            </div>
          )}

          {mode === 'owner_admin' ? (
            <form onSubmit={handleAdminSubmit} className="space-y-4">
              <div className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-charcoal-muted">
                Full administrative access: Staff Settings, Access Code rotation, Event management,
                Bookings, Leads, Reports, and Protected Reset controls.
              </div>

              <div>
                <label htmlFor="staff-login-email" className="cmp-label">
                  Admin Email
                </label>
                <input
                  id="staff-login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@hotelcmpark.com"
                  className="cmp-input"
                  disabled={isSubmitting}
                />
              </div>

              <div>
                <label htmlFor="staff-login-password" className="cmp-label">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="staff-login-password"
                    type={showAdminPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter Owner Admin password"
                    className="cmp-input pr-11"
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((p) => !p)}
                    aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-charcoal-muted hover:text-charcoal"
                  >
                    {showAdminPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="cmp-btn-primary w-full py-3.5 text-base"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Signing In...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    <span>Sign In as Owner Admin</span>
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleAccessCodeSubmit} className="space-y-4">
              <div className="rounded-xl border border-champagne/60 bg-champagne-muted/60 px-3.5 py-2.5 text-xs text-charcoal">
                {mode === 'front_office' ? (
                  <span>
                    <strong>Front Office Desk:</strong> Access bookings, payments, Potential
                    Customers, event schedules, and operational reports.
                  </span>
                ) : (
                  <span>
                    <strong>Gate Scanner Desk:</strong> Camera and pass verification only. Front
                    office financials, bookings, leads, and admin controls remain locked.
                  </span>
                )}
              </div>

              <div>
                <label htmlFor="shared-access-code" className="cmp-label">
                  {mode === 'front_office' ? 'Front Office Access Code' : 'Gate Scanner Access Code'}
                </label>
                <div className="relative">
                  <input
                    id="shared-access-code"
                    type={showAccessCode ? 'text' : 'password'}
                    autoComplete="off"
                    value={accessCode}
                    onChange={(e) => setAccessCode(e.target.value)}
                    placeholder={
                      mode === 'front_office'
                        ? 'Enter Front Office access code'
                        : 'Enter Gate Scanner access code'
                    }
                    className="cmp-input pr-11"
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAccessCode((p) => !p)}
                    aria-label={showAccessCode ? 'Hide access code' : 'Show access code'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-charcoal-muted hover:text-charcoal"
                  >
                    {showAccessCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="cmp-btn-primary w-full py-3.5 text-base"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Verifying Access Code...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="h-4 w-4" />
                    <span>
                      {mode === 'front_office'
                        ? 'Unlock Front Office Desk'
                        : 'Unlock Gate Scanner'}
                    </span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
