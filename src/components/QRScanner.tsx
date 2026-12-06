import { useState, type FormEvent } from 'react';
import {
  Camera,
  CameraOff,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useQRScanner } from '../hooks/useQRScanner';
import { EVENT_CONFIG } from '../lib/config';

interface QRScannerProps {
  isBusy: boolean;
  onTokenCaptured: (rawValue: string) => Promise<void>;
}

const SCANNER_ELEMENT_ID = 'cmp-qr-reader';

export function QRScanner({ isBusy, onTokenCaptured }: QRScannerProps) {
  const [manualInput, setManualInput] = useState('');
  const { status, cameraError, startScanner, stopScanner, scanAgain } = useQRScanner({
    elementId: SCANNER_ELEMENT_ID,
    onScan: onTokenCaptured,
  });

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = manualInput.trim();
    if (!trimmed) return;
    await onTokenCaptured(trimmed);
  };

  return (
    <div className="space-y-5">
      {/* Camera Scanner Card */}
      <div className="cmp-card overflow-hidden">
        <div className="border-b border-champagne/30 bg-gradient-to-r from-[#230B13] via-burgundy to-[#3A101E] px-5 py-4 text-warmwhite sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-warmwhite">
                Camera QR Scanner
              </h2>
              <p className="mt-0.5 text-xs text-champagne-light/90 sm:text-sm">
                {EVENT_CONFIG.gateInstruction}
              </p>
            </div>
            <span
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${
                status === 'scanning'
                  ? 'bg-emerald-500 text-white'
                  : status === 'starting'
                  ? 'bg-amber-400 text-charcoal'
                  : status === 'error'
                  ? 'bg-rose-500 text-white'
                  : 'bg-white/15 text-champagne-light'
              }`}
            >
              {status === 'scanning'
                ? 'Live'
                : status === 'starting'
                ? 'Starting...'
                : status === 'paused'
                ? 'Captured'
                : status === 'error'
                ? 'Blocked'
                : 'Ready'}
            </span>
          </div>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          {/* Viewfinder Area */}
          <div className="relative overflow-hidden rounded-2xl border-2 border-dashed border-champagne/70 bg-charcoal/5">
            <div
              id={SCANNER_ELEMENT_ID}
              className={status === 'scanning' || status === 'starting' ? 'min-h-[270px]' : 'hidden'}
            />

            {status !== 'scanning' && status !== 'starting' && (
              <div className="flex min-h-[220px] flex-col items-center justify-center px-6 py-8 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-burgundy/10 text-burgundy">
                  <Camera className="h-7 w-7" />
                </div>
                <p className="text-sm font-semibold text-charcoal">
                  {status === 'paused'
                    ? 'QR Code Captured'
                    : 'Camera scanner is ready'}
                </p>
                <p className="mt-1 max-w-xs text-xs text-charcoal-muted">
                  Tap &ldquo;Start Scanner&rdquo; below to request rear camera access at the Hotel CM Park gate.
                </p>
              </div>
            )}
          </div>

          {cameraError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{cameraError}</span>
            </div>
          )}

          {/* Camera Controls */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => void startScanner()}
              disabled={status === 'scanning' || status === 'starting' || isBusy}
              className="cmp-btn-primary"
            >
              {status === 'starting' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Starting...</span>
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4" />
                  <span>Start Scanner</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void stopScanner()}
              disabled={status !== 'scanning' && status !== 'starting'}
              className="cmp-btn-secondary"
            >
              <CameraOff className="h-4 w-4" />
              <span>Stop Scanner</span>
            </button>

            <button
              type="button"
              onClick={() => void scanAgain()}
              disabled={isBusy || status === 'starting'}
              className="cmp-btn-gold"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Scan Again</span>
            </button>
          </div>
        </div>
      </div>

      {/* Backup Manual Booking ID / Token Search */}
      <div className="cmp-card p-5 sm:p-6">
        <h3 className="text-base font-bold text-charcoal">
          Manual Booking ID / Token Lookup
        </h3>
        <p className="mt-0.5 text-xs text-charcoal-muted">
          Backup lookup if the guest&apos;s screen is dim, cracked, or camera is unavailable.
        </p>

        <form onSubmit={handleManualSubmit} className="mt-3 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="e.g., CMP-2027-0001 or QR token"
              aria-label="Booking ID or QR token"
              className="cmp-input pl-10"
            />
          </div>

          <button
            type="submit"
            disabled={isBusy || !manualInput.trim()}
            className="cmp-btn-primary sm:w-44"
          >
            {isBusy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Checking...</span>
              </>
            ) : (
              <span>Verify Ticket</span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
