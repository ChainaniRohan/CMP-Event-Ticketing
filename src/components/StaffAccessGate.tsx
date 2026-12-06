import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Loader2, Mail, ShieldCheck, UserPlus } from 'lucide-react';
import hotelLogoUrl from '../assets/hotel-cm-park-logo.jpg';
import { APP_CONFIG } from '../lib/config';
import { authService, type StaffRole } from '../services/authService';

interface StaffAccessGateProps {
  role: StaffRole | 'any';
  title: string;
  description: string;
  onUnlocked: () => void;
}

type AuthTab = 'login' | 'access_code' | 'bootstrap';

export function StaffAccessGate({
  role,
  title,
  description,
  onUnlocked,
}: StaffAccessGateProps) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [needsBootstrap, setNeedsBootstrap] = useState(false);

  // Email/password login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // First-time admin bootstrap state
  const [fullName, setFullName] = useState('');
  const [setupCode, setSetupCode] = useState('');

  // Legacy access code fallback state
  const [selectedRole, setSelectedRole] = useState<StaffRole>(
    role === 'any' ? 'front_office' : role
  );
  const [code, setCode] = useState('');

  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!APP_CONFIG.isSupabaseConfigured) return;
    authService
      .getBootstrapStatus()
      .then((res) => {
        if (res.table_ready && res.needs_bootstrap) {
          setNeedsBootstrap(true);
        }
      })
      .catch(() => {});
  }, []);

  const effectiveRole: StaffRole = role === 'any' ? selectedRole : role;

  const handleEmailLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsVerifying(true);
    try {
      await authService.signInWithEmail(email, password);
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsVerifying(true);
    try {
      await authService.bootstrapFirstAdmin({
        email,
        password,
        full_name: fullName,
        setup_code: setupCode,
      });
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete Admin setup.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCodeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsVerifying(true);
    try {
      await authService.verifyAndStoreAccessCode(effectiveRole, code);
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify access code.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="cmp-card overflow-hidden">
        <div className="border-b border-champagne/40 bg-gradient-to-r from-[#12070B] via-burgundy to-[#2C0B17] px-6 py-5 text-warmwhite">
          <div className="flex items-center gap-3.5">
            <div className="flex h-16 shrink-0 items-center justify-center rounded-xl border border-champagne/70 bg-[#030303] p-1">
              <img
                src={hotelLogoUrl}
                alt="Hotel CM Park official logo"
                className="h-full w-auto object-contain"
              />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-warmwhite">{title}</h2>
              <p className="text-xs font-medium text-champagne-light">
                Hotel CM Park • Staff Authentication
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-6">
          <p className="text-sm text-charcoal-soft">{description}</p>

          {/* Auth Mode Tabs */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-warmwhite p-1">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                tab === 'login'
                  ? 'bg-burgundy text-warmwhite'
                  : 'text-charcoal-soft hover:bg-white'
              }`}
            >
              Staff Account
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('access_code');
                setError(null);
              }}
              className={`rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                tab === 'access_code'
                  ? 'bg-burgundy text-warmwhite'
                  : 'text-charcoal-soft hover:bg-white'
              }`}
            >
              Access Code
            </button>
          </div>

          {needsBootstrap && tab !== 'bootstrap' && (
            <button
              type="button"
              onClick={() => {
                setTab('bootstrap');
                setError(null);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-champagne bg-champagne-muted px-3 py-2 text-xs font-bold text-burgundy hover:bg-champagne-light/50"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>First-Time Admin Account Setup</span>
            </button>
          )}

          {tab === 'login' && (
            <form onSubmit={handleEmailLogin} className="space-y-4">
              <div>
                <label htmlFor="staff-email" className="mb-1.5 block text-sm font-semibold text-charcoal">
                  Staff Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    id="staff-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@hotelcmpark.com"
                    className="cmp-input pl-10"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="staff-password" className="mb-1.5 block text-sm font-semibold text-charcoal">
                  Password
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    id="staff-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="cmp-input pl-10"
                    required
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
                >
                  {error}
                </div>
              )}

              <button type="submit" disabled={isVerifying} className="cmp-btn-primary w-full">
                {isVerifying ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>Signing In...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-5 w-5" />
                    <span>Sign In</span>
                  </>
                )}
              </button>
            </form>
          )}

          {tab === 'bootstrap' && (
            <form onSubmit={handleBootstrap} className="space-y-3.5">
              <p className="rounded-xl bg-champagne-muted px-3 py-2 text-xs text-charcoal-soft">
                Create the first Admin / Owner account using your Front Office setup code.
              </p>

              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Admin Full Name"
                className="cmp-input"
                required
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Admin Email"
                className="cmp-input"
                required
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Choose Password (min 6 chars)"
                className="cmp-input"
                minLength={6}
                required
              />
              <input
                type="password"
                value={setupCode}
                onChange={(e) => setSetupCode(e.target.value)}
                placeholder="Front Office Setup Code"
                className="cmp-input"
                required
              />

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
                >
                  {error}
                </div>
              )}

              <div className="flex gap-2">
                <button type="submit" disabled={isVerifying} className="cmp-btn-primary flex-1">
                  {isVerifying ? 'Creating...' : 'Create Admin Account'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('login')}
                  className="cmp-btn-secondary"
                >
                  Back
                </button>
              </div>
            </form>
          )}

          {tab === 'access_code' && (
            <form onSubmit={handleCodeSubmit} className="space-y-4">
              {role === 'any' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRole('front_office')}
                    className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors ${
                      selectedRole === 'front_office'
                        ? 'border-burgundy bg-burgundy text-warmwhite'
                        : 'border-stone-300 bg-white text-charcoal hover:bg-lightgrey'
                    }`}
                  >
                    Front Office Code
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedRole('gate_scanner')}
                    className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors ${
                      selectedRole === 'gate_scanner'
                        ? 'border-burgundy bg-burgundy text-warmwhite'
                        : 'border-stone-300 bg-white text-charcoal hover:bg-lightgrey'
                    }`}
                  >
                    Gate Scanner Code
                  </button>
                </div>
              )}

              <div>
                <label
                  htmlFor={`access-code-${effectiveRole}`}
                  className="mb-1.5 block text-sm font-semibold text-charcoal"
                >
                  Staff Access Code
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    id={`access-code-${effectiveRole}`}
                    type="password"
                    autoComplete="off"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Enter staff access code"
                    className="cmp-input pl-10"
                    required
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
                >
                  {error}
                </div>
              )}

              <button type="submit" disabled={isVerifying} className="cmp-btn-primary w-full">
                {isVerifying ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-5 w-5" />
                    <span>Unlock with Code</span>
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
