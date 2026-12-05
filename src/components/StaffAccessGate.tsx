import { useState, type FormEvent } from 'react';
import { KeyRound, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { authService, type StaffRole } from '../services/authService';

interface StaffAccessGateProps {
  role: StaffRole;
  title: string;
  description: string;
  onUnlocked: () => void;
}

export function StaffAccessGate({
  role,
  title,
  description,
  onUnlocked,
}: StaffAccessGateProps) {
  const [code, setCode] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsVerifying(true);
    try {
      await authService.verifyAndStoreAccessCode(role, code);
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
        <div className="border-b border-champagne/30 bg-champagne-muted px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-burgundy text-champagne">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-charcoal">{title}</h2>
              <p className="text-xs font-medium text-charcoal-muted">
                Production Staff Verification
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <p className="text-sm text-charcoal-soft">{description}</p>

          <div>
            <label
              htmlFor={`access-code-${role}`}
              className="mb-1.5 block text-sm font-semibold text-charcoal"
            >
              Staff Access Code
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                id={`access-code-${role}`}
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
                <span>Unlock Interface</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
