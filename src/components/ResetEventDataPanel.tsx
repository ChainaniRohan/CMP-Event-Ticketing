import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { resetService } from '../services/resetService';
import type { ResetDataPreview, ResetExecutionResult } from '../types/reset';
import { AccessUnauthorizedError } from '../services/authService';
import { formatDateTime } from '../utils/formatters';

interface ResetEventDataPanelProps {
  onResetComplete?: () => void;
}

const CONFIRM_PHRASE = 'RESET EVENT DATA';

export function ResetEventDataPanel({ onResetComplete }: ResetEventDataPanelProps) {
  const [preview, setPreview] = useState<ResetDataPreview | null>(null);
  const [selectedQaIds, setSelectedQaIds] = useState<string[]>([]);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);

  const [phraseInput, setPhraseInput] = useState('');
  const [finalConfirmed, setFinalConfirmed] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [needsReauthPassword, setNeedsReauthPassword] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [result, setResult] = useState<ResetExecutionResult | null>(null);

  const handleLoadPreview = async () => {
    setError(null);
    setIsLoadingPreview(true);
    try {
      const data = await resetService.getResetPreview();
      setPreview(data);
      setSelectedQaIds(data.qa_events.map((e) => e.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load reset preview.');
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const toggleQaEvent = (id: string) => {
    setSelectedQaIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleDownloadBackup = async () => {
    setError(null);
    setBackupNotice(null);
    setIsExporting(true);
    try {
      const snapshot = await resetService.exportPreResetBackup();
      const jsonStr = JSON.stringify(snapshot, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hotel-cm-park-pre-reset-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupNotice('Pre-reset operational backup downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExecuteReset = async () => {
    if (phraseInput.trim() !== CONFIRM_PHRASE || !finalConfirmed) {
      setError(`Type "${CONFIRM_PHRASE}" and check final confirmation to proceed.`);
      return;
    }
    setError(null);
    setIsExecuting(true);
    try {
      const execResult = await resetService.executeReset({
        approved_qa_event_ids: selectedQaIds,
        confirmation_phrase: phraseInput.trim(),
        confirmed: finalConfirmed,
        reauth_password: reauthPassword || undefined,
      });
      setResult(execResult);
      setPhraseInput('');
      setFinalConfirmed(false);
      setReauthPassword('');
      setNeedsReauthPassword(false);
      await handleLoadPreview();
      onResetComplete?.();
    } catch (err) {
      if (
        err instanceof AccessUnauthorizedError &&
        (err.code === 'FRESH_AUTH_REQUIRED' || err.code === 'REAUTH_FAILED')
      ) {
        setNeedsReauthPassword(true);
      }
      setError(err instanceof Error ? err.message : 'Reset execution failed.');
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <section
      data-testid="reset-event-data-section"
      className="cmp-card overflow-hidden border-2 border-rose-200"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <Database className="h-5 w-5 text-rose-700" />
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-rose-950">
              Reset Event Data (Admin Only)
            </h3>
            <p className="text-xs text-rose-800">
              Inspect live record counts, download a backup, and safely clear QA test data while preserving staff accounts &amp; real events.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleLoadPreview()}
          disabled={isLoadingPreview}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-bold text-rose-900 hover:bg-rose-100"
        >
          {isLoadingPreview ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          <span>{preview ? 'Refresh Preview Counts' : 'Inspect Reset Preview'}</span>
        </button>
      </div>

      <div className="space-y-5 p-5">
        {!preview && !isLoadingPreview && (
          <div className="rounded-xl border border-stone-200 bg-warmwhite p-4 text-xs text-charcoal-muted">
            Click <strong>Inspect Reset Preview</strong> above to read exact live counts from Supabase. Nothing is modified until you complete the two-step confirmation below.
          </div>
        )}

        {preview && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="reset-preview-counts">
              {[
                ['Bookings', preview.counts.bookings],
                ['Payment Transactions', preview.counts.payment_transactions],
                ['Check-in Records', preview.counts.entry_logs],
                ['Check-in Reversals', preview.counts.entry_reversals],
                ['Guest Checkouts', preview.counts.guest_checkouts],
                ['Potential Customers', preview.counts.potential_customers],
                ['Lead Call History', preview.counts.lead_call_history],
                ['QA Events', preview.counts.qa_events],
              ].map(([label, count]) => (
                <div key={String(label)} className="rounded-xl border border-stone-200 bg-warmwhite p-3">
                  <p className="text-[11px] font-bold uppercase text-charcoal-muted">{label}</p>
                  <p className="mt-1 text-2xl font-extrabold text-charcoal">{count}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-rose-900">
                  QA Events Targeted for Removal ({selectedQaIds.length} / {preview.qa_events.length})
                </p>
                {preview.qa_events.length === 0 ? (
                  <p className="mt-2 text-xs text-charcoal-muted">No QA-prefixed events present.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {preview.qa_events.map((ev) => (
                      <label
                        key={ev.id}
                        className="flex cursor-pointer items-start gap-2 rounded-lg border border-rose-200 bg-white p-2.5 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={selectedQaIds.includes(ev.id)}
                          onChange={() => toggleQaEvent(ev.id)}
                          className="mt-0.5 h-4 w-4 rounded"
                        />
                        <div>
                          <p className="font-bold text-charcoal">{ev.name}</p>
                          <p className="text-charcoal-muted">
                            {ev.event_date} • {ev.booking_count} booking(s) • {ev.lead_count} lead(s)
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-900">
                  <ShieldCheck className="h-4 w-4" />
                  <span>Preserved Data (Untouched)</span>
                </p>
                <ul className="mt-2 space-y-1.5 text-xs text-emerald-950">
                  <li>
                    • <strong>{preview.staff_preserved} Staff Profile(s)</strong>, Owner Admin &amp; Supabase Auth logins preserved
                  </li>
                  {preview.preserved_events.map((ev) => (
                    <li key={ev.id}>
                      • Event: <strong>{ev.name}</strong> ({ev.event_date}, Cap: {ev.capacity ?? '—'}) preserved cleanly
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-champagne bg-champagne-muted/40 p-3.5">
              <div className="text-xs text-charcoal">
                <p className="font-bold">Recommended: Export JSON Backup Before Reset</p>
                <p className="text-charcoal-muted">
                  Preview generated at {formatDateTime(preview.previewed_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDownloadBackup()}
                disabled={isExporting}
                className="cmp-btn-secondary py-2 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isExporting ? 'Exporting...' : 'Download Backup (JSON)'}</span>
              </button>
            </div>

            {backupNotice && (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                {backupNotice}
              </p>
            )}

            {/* Irreversible Confirmation Gate */}
            <div className="space-y-3 rounded-2xl border-2 border-rose-300 bg-rose-50/70 p-4">
              <div className="flex items-start gap-2 text-xs text-rose-950">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                <p>
                  <strong>Irreversible Action Warning:</strong> Executing this reset permanently deletes all operational bookings, payments, entry logs, reversals, checkouts, leads, call history, and selected QA events inside a single transaction.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="reset-confirm-phrase" className="mb-1 block text-xs font-bold uppercase text-rose-950">
                    Type Exact Phrase: {CONFIRM_PHRASE}
                  </label>
                  <input
                    id="reset-confirm-phrase"
                    type="text"
                    value={phraseInput}
                    onChange={(e) => setPhraseInput(e.target.value)}
                    placeholder={CONFIRM_PHRASE}
                    className="cmp-input py-2 font-mono text-sm"
                  />
                </div>

                {needsReauthPassword && (
                  <div>
                    <label htmlFor="reset-reauth-pass" className="mb-1 flex items-center gap-1 text-xs font-bold uppercase text-rose-950">
                      <Lock className="h-3 w-3" />
                      <span>Verify Admin Password (Session &gt; 30m)</span>
                    </label>
                    <input
                      id="reset-reauth-pass"
                      type="password"
                      value={reauthPassword}
                      onChange={(e) => setReauthPassword(e.target.value)}
                      placeholder="Re-enter Admin password"
                      className="cmp-input py-2 text-sm"
                    />
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-rose-950">
                <input
                  type="checkbox"
                  checked={finalConfirmed}
                  onChange={(e) => setFinalConfirmed(e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                <span>I confirm permanent removal of the listed QA/operational records above.</span>
              </label>

              <button
                type="button"
                onClick={() => void handleExecuteReset()}
                disabled={
                  isExecuting || phraseInput.trim() !== CONFIRM_PHRASE || !finalConfirmed
                }
                className="inline-flex items-center gap-2 rounded-xl bg-rose-700 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isExecuting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                <span>{isExecuting ? 'Resetting Database...' : 'Execute Event Data Reset'}</span>
              </button>
            </div>
          </>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-900">
            {error}
          </div>
        )}

        {result && (
          <div
            data-testid="reset-execution-result"
            className="space-y-2 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950"
          >
            <p className="flex items-center gap-1.5 font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {result.already_clean
                  ? 'Database was already clean (0 records removed).'
                  : 'Operational reset completed cleanly.'}
              </span>
            </p>
            <p>
              Removed: Bookings={result.deleted.bookings}, Payments={result.deleted.payment_transactions}, Entry Logs={result.deleted.entry_logs}, Reversals={result.deleted.entry_reversals}, Checkouts={result.deleted.guest_checkouts}, Leads={result.deleted.potential_customers}, Call Logs={result.deleted.lead_call_history}, QA Events={result.deleted.qa_events}.
            </p>
            <p>
              Preserved Staff={result.staff_preserved} • Preserved Events={result.preserved_event_names.join(', ') || 'None'}.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
