import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { BulkPickedContact } from '../services/contactPickerService';
import { leadService } from '../services/leadService';
import type { HotelEvent } from '../types/booking';
import type {
  AssignableLeadStaff,
  LeadListResponse,
  LeadSource,
  PotentialCustomer,
} from '../types/leads';
import { isValidLeadPhone, normalizeLeadMobileKey } from '../utils/validation';

export type BulkRowReviewStatus =
  | 'ready'
  | 'invalid_name'
  | 'invalid_phone'
  | 'duplicate_lead'
  | 'duplicate_booking'
  | 'duplicate_batch';

export type BulkRowExecutionStatus =
  | 'pending'
  | 'imported'
  | 'skipped_duplicate'
  | 'invalid'
  | 'failed';

export interface EvaluatedBulkContact extends BulkPickedContact {
  normalizedPhone: string;
  reviewStatus: BulkRowReviewStatus;
  reviewReason: string | null;
}

const DEFAULT_IMPORT_SOURCES: LeadSource[] = [
  'Walk-in',
  'Phone Call',
  'WhatsApp',
  'Instagram',
  'Referral',
  'Previous Guest',
  'Other',
];

/**
 * Evaluates picked contacts against validation rules, existing CRM leads,
 * existing bookings, and earlier entries inside the same import batch.
 */
export function evaluateBulkContactRows(
  contacts: BulkPickedContact[],
  existingLeadMobiles: Set<string>,
  existingBookingMobiles: Set<string>
): EvaluatedBulkContact[] {
  const seenInBatch = new Set<string>();

  return contacts.map((contact) => {
    const trimmedName = contact.name.trim();
    const rawPhone = contact.selectedPhone.trim();
    const normalizedPhone = normalizeLeadMobileKey(rawPhone);

    if (trimmedName.length < 2) {
      return {
        ...contact,
        normalizedPhone,
        reviewStatus: 'invalid_name',
        reviewReason: 'Missing or short name (min 2 chars)',
      };
    }

    if (!rawPhone || !isValidLeadPhone(rawPhone) || !normalizedPhone) {
      return {
        ...contact,
        normalizedPhone,
        reviewStatus: 'invalid_phone',
        reviewReason: rawPhone
          ? 'Invalid phone number format'
          : 'No saved phone number',
      };
    }

    if (existingLeadMobiles.has(normalizedPhone)) {
      return {
        ...contact,
        normalizedPhone,
        reviewStatus: 'duplicate_lead',
        reviewReason: 'Already exists in Potential Customers',
      };
    }

    if (existingBookingMobiles.has(normalizedPhone)) {
      return {
        ...contact,
        normalizedPhone,
        reviewStatus: 'duplicate_booking',
        reviewReason: 'Existing booking mobile match',
      };
    }

    if (seenInBatch.has(normalizedPhone)) {
      return {
        ...contact,
        normalizedPhone,
        reviewStatus: 'duplicate_batch',
        reviewReason: 'Duplicate number inside selected batch',
      };
    }

    seenInBatch.add(normalizedPhone);
    return {
      ...contact,
      normalizedPhone,
      reviewStatus: 'ready',
      reviewReason: null,
    };
  });
}

interface BulkImportContactsModalProps {
  isOpen: boolean;
  initialContacts: BulkPickedContact[];
  existingLeads: PotentialCustomer[];
  bookingsByMobile: LeadListResponse['bookings_by_mobile'];
  events: HotelEvent[];
  assignableStaff: AssignableLeadStaff[];
  defaultEventId: string;
  defaultStaffId: string;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}

export function BulkImportContactsModal({
  isOpen,
  initialContacts,
  existingLeads,
  bookingsByMobile,
  events,
  assignableStaff,
  defaultEventId,
  defaultStaffId,
  onClose,
  onImported,
}: BulkImportContactsModalProps) {
  const [contacts, setContacts] = useState<BulkPickedContact[]>(initialContacts);
  const [importEventId, setImportEventId] = useState(defaultEventId);
  const [importSource, setImportSource] = useState<LeadSource>('Walk-in');
  const [importStaffId, setImportStaffId] = useState(defaultStaffId);
  const [isImporting, setIsImporting] = useState(false);
  const [hasCompletedRun, setHasCompletedRun] = useState(false);
  const [execStateById, setExecStateById] = useState<
    Record<string, { status: BulkRowExecutionStatus; message?: string }>
  >({});

  useEffect(() => {
    if (!isOpen) return;
    setContacts(initialContacts);
    setImportEventId(defaultEventId);
    setImportSource('Walk-in');
    setImportStaffId(defaultStaffId);
    setHasCompletedRun(false);
    setExecStateById({});
  }, [defaultEventId, defaultStaffId, initialContacts, isOpen]);

  const existingLeadMobiles = useMemo(() => {
    const set = new Set<string>();
    for (const lead of existingLeads) {
      if (lead.normalized_mobile) set.add(lead.normalized_mobile);
      const fromRaw = normalizeLeadMobileKey(lead.mobile_number);
      if (fromRaw) set.add(fromRaw);
    }
    return set;
  }, [existingLeads]);

  const existingBookingMobiles = useMemo(() => {
    const set = new Set<string>();
    for (const [key, list] of Object.entries(bookingsByMobile)) {
      if (!list || list.length === 0) continue;
      if (key) {
        set.add(key);
        const norm = normalizeLeadMobileKey(key);
        if (norm) set.add(norm);
      }
    }
    return set;
  }, [bookingsByMobile]);

  const evaluatedRows = useMemo(
    () => evaluateBulkContactRows(contacts, existingLeadMobiles, existingBookingMobiles),
    [contacts, existingBookingMobiles, existingLeadMobiles]
  );

  const reviewCounts = useMemo(() => {
    let ready = 0;
    let duplicates = 0;
    let invalid = 0;

    for (const row of evaluatedRows) {
      if (row.reviewStatus === 'ready') ready += 1;
      else if (row.reviewStatus === 'invalid_name' || row.reviewStatus === 'invalid_phone') {
        invalid += 1;
      } else {
        duplicates += 1;
      }
    }

    return { total: evaluatedRows.length, ready, duplicates, invalid };
  }, [evaluatedRows]);

  const summaryCounts = useMemo(() => {
    let imported = 0;
    let skipped = 0;
    let invalid = 0;
    let failed = 0;

    for (const row of evaluatedRows) {
      const state = execStateById[row.id];
      if (!state) continue;
      if (state.status === 'imported') imported += 1;
      else if (state.status === 'skipped_duplicate') skipped += 1;
      else if (state.status === 'invalid') invalid += 1;
      else if (state.status === 'failed') failed += 1;
    }

    return {
      totalSelected: evaluatedRows.length,
      imported,
      skipped,
      invalid,
      failed,
    };
  }, [evaluatedRows, execStateById]);

  if (!isOpen) return null;

  const updateRowField = (
    id: string,
    patch: Partial<Pick<BulkPickedContact, 'name' | 'selectedPhone'>>
  ) => {
    setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const removeRow = (id: string) => {
    setContacts((prev) => prev.filter((c) => c.id !== id));
    setExecStateById((prev) => {
      if (!prev[id]) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const runImport = async (retryFailedOnly: boolean) => {
    if (isImporting) return;
    setIsImporting(true);

    const nextExec: Record<string, { status: BulkRowExecutionStatus; message?: string }> =
      retryFailedOnly ? { ...execStateById } : {};

    const seenInRun = new Set<string>();
    if (retryFailedOnly) {
      for (const row of evaluatedRows) {
        if (nextExec[row.id]?.status === 'imported' && row.normalizedPhone) {
          seenInRun.add(row.normalizedPhone);
        }
      }
    }

    let importedInThisRun = 0;

    try {
      for (const row of evaluatedRows) {
        if (retryFailedOnly && execStateById[row.id]?.status !== 'failed') {
          continue;
        }

        if (row.reviewStatus === 'invalid_name' || row.reviewStatus === 'invalid_phone') {
          nextExec[row.id] = {
            status: 'invalid',
            message: row.reviewReason ?? 'Invalid contact details',
          };
          setExecStateById({ ...nextExec });
          continue;
        }

        if (
          row.reviewStatus === 'duplicate_lead' ||
          row.reviewStatus === 'duplicate_booking' ||
          row.reviewStatus === 'duplicate_batch'
        ) {
          nextExec[row.id] = {
            status: 'skipped_duplicate',
            message: row.reviewReason ?? 'Duplicate contact skipped',
          };
          setExecStateById({ ...nextExec });
          continue;
        }

        if (row.normalizedPhone && seenInRun.has(row.normalizedPhone)) {
          nextExec[row.id] = {
            status: 'skipped_duplicate',
            message: 'Already processed in this import batch',
          };
          setExecStateById({ ...nextExec });
          continue;
        }

        try {
          // Strict re-check right before creating so retries and concurrent edits stay duplicate-safe.
          const liveMatches = await leadService.checkDuplicates(row.selectedPhone, null, {
            throwOnError: true,
          });
          if (
            liveMatches.other_leads.length > 0 ||
            liveMatches.existing_bookings.length > 0
          ) {
            nextExec[row.id] = {
              status: 'skipped_duplicate',
              message:
                liveMatches.other_leads.length > 0
                  ? 'Already exists in Potential Customers'
                  : 'Existing booking mobile match',
            };
            setExecStateById({ ...nextExec });
            continue;
          }

          await leadService.createLead({
            customer_name: row.name.trim(),
            mobile_number: row.selectedPhone,
            source: importSource,
            event_id: importEventId || null,
            interested_guests: 1,
            lead_status: 'New Lead',
            assigned_staff_id: importStaffId || null,
          });

          if (row.normalizedPhone) {
            seenInRun.add(row.normalizedPhone);
          }
          importedInThisRun += 1;
          nextExec[row.id] = { status: 'imported' };
          setExecStateById({ ...nextExec });
        } catch (err) {
          nextExec[row.id] = {
            status: 'failed',
            message:
              err instanceof Error ? err.message : 'Network error during lead creation.',
          };
          setExecStateById({ ...nextExec });
        }
      }

      setHasCompletedRun(true);
      if (importedInThisRun > 0) {
        await onImported();
      }
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bulk Import Contacts Review"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="cmp-card flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-stone-200 bg-burgundy px-5 py-4 text-warmwhite">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-champagne" />
            <div>
              <h3 className="font-display text-lg font-bold">
                Review Selected Contacts ({reviewCounts.total})
              </h3>
              <p className="text-xs text-champagne-light">
                Duplicate leads, existing booking numbers, and invalid entries are skipped without overwriting existing records.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            aria-label="Close bulk import modal"
            className="rounded-lg p-1 text-champagne hover:bg-burgundy-dark disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Import Defaults */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-stone-200 bg-warmwhite p-3.5 sm:grid-cols-3">
            <div>
              <label
                htmlFor="bulk-import-event"
                className="mb-1 block text-[11px] font-bold uppercase text-charcoal-muted"
              >
                Interested Event
              </label>
              <select
                id="bulk-import-event"
                disabled={isImporting || hasCompletedRun}
                value={importEventId}
                onChange={(e) => setImportEventId(e.target.value)}
                className="cmp-input py-1.5 text-xs"
              >
                <option value="">Any Event</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="bulk-import-source"
                className="mb-1 block text-[11px] font-bold uppercase text-charcoal-muted"
              >
                Default Source
              </label>
              <select
                id="bulk-import-source"
                disabled={isImporting || hasCompletedRun}
                value={importSource}
                onChange={(e) => setImportSource(e.target.value as LeadSource)}
                className="cmp-input py-1.5 text-xs"
              >
                {DEFAULT_IMPORT_SOURCES.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="bulk-import-staff"
                className="mb-1 block text-[11px] font-bold uppercase text-charcoal-muted"
              >
                Assign To Staff
              </label>
              <select
                id="bulk-import-staff"
                disabled={isImporting || hasCompletedRun}
                value={importStaffId}
                onChange={(e) => setImportStaffId(e.target.value)}
                className="cmp-input py-1.5 text-xs"
              >
                <option value="">Unassigned</option>
                {assignableStaff.map((st) => (
                  <option key={st.user_id} value={st.user_id}>
                    {st.full_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Pre-import Review Metrics OR Post-import Summary */}
          {!hasCompletedRun ? (
            <div
              className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
              data-testid="bulk-review-summary"
            >
              <div className="rounded-xl border border-stone-200 bg-white px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-charcoal-muted">Total Selected</p>
                <p className="text-lg font-extrabold text-charcoal">{reviewCounts.total}</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-emerald-800">Ready to Import</p>
                <p className="text-lg font-extrabold text-emerald-700">{reviewCounts.ready}</p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-amber-900">Duplicates Skipped</p>
                <p className="text-lg font-extrabold text-amber-800">{reviewCounts.duplicates}</p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-rose-800">Invalid</p>
                <p className="text-lg font-extrabold text-rose-700">{reviewCounts.invalid}</p>
              </div>
            </div>
          ) : (
            <div
              role="status"
              data-testid="bulk-import-summary"
              className="space-y-3 rounded-2xl border border-stone-200 bg-warmwhite p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal">
                  Import Result Summary
                </h4>
                {summaryCounts.failed > 0 && (
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={() => void runImport(true)}
                    data-testid="bulk-retry-failed-btn"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-burgundy px-3 py-1.5 text-xs font-bold text-warmwhite hover:bg-burgundy-dark disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Retry Failed ({summaryCounts.failed})</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <div className="rounded-xl border border-stone-200 bg-white px-3 py-2">
                  <p className="text-[10px] font-bold uppercase text-charcoal-muted">Total Selected</p>
                  <p className="text-lg font-extrabold text-charcoal" data-testid="summary-total">
                    {summaryCounts.totalSelected}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
                  <p className="text-[10px] font-bold uppercase text-emerald-800">Successfully Imported</p>
                  <p className="text-lg font-extrabold text-emerald-700" data-testid="summary-imported">
                    {summaryCounts.imported}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
                  <p className="text-[10px] font-bold uppercase text-amber-900">Already Existing / Skipped</p>
                  <p className="text-lg font-extrabold text-amber-800" data-testid="summary-skipped">
                    {summaryCounts.skipped}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-300 bg-stone-100 px-3 py-2">
                  <p className="text-[10px] font-bold uppercase text-charcoal-muted">Invalid Contacts</p>
                  <p className="text-lg font-extrabold text-charcoal" data-testid="summary-invalid">
                    {summaryCounts.invalid}
                  </p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2">
                  <p className="text-[10px] font-bold uppercase text-rose-800">Failed Imports</p>
                  <p className="text-lg font-extrabold text-rose-700" data-testid="summary-failed">
                    {summaryCounts.failed}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Review Contact List */}
          {evaluatedRows.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-charcoal-muted">
              No contacts left in this selection. Close to return or pick contacts again.
            </div>
          ) : (
            <ul className="space-y-2.5" data-testid="bulk-review-list">
              {evaluatedRows.map((row, idx) => {
                const exec = execStateById[row.id];
                const isEditable = !isImporting && !hasCompletedRun;

                return (
                  <li
                    key={row.id}
                    data-testid={`bulk-contact-row-${idx}`}
                    className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Contact name for row ${idx + 1}`}
                          disabled={!isEditable}
                          value={row.name}
                          onChange={(e) => updateRowField(row.id, { name: e.target.value })}
                          placeholder="Enter customer name (min 2 chars)"
                          className="cmp-input max-w-xs py-1.5 text-xs font-semibold disabled:bg-stone-50"
                        />

                        {row.reviewStatus === 'invalid_name' && isEditable && (
                          <button
                            type="button"
                            onClick={() => updateRowField(row.id, { name: 'Guest Contact' })}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                          >
                            Use &apos;Guest Contact&apos;
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {row.phones.length > 1 ? (
                          <label className="flex items-center gap-1.5 font-semibold text-charcoal-muted">
                            <span>Number:</span>
                            <select
                              aria-label={`Select phone number for ${row.name || `contact ${idx + 1}`}`}
                              disabled={!isEditable}
                              value={row.selectedPhone}
                              onChange={(e) =>
                                updateRowField(row.id, { selectedPhone: e.target.value })
                              }
                              className="cmp-input w-auto py-1 font-mono text-xs font-bold text-charcoal"
                            >
                              {row.phones.map((ph) => (
                                <option key={ph} value={ph}>
                                  {ph}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          <span className="font-mono text-xs font-bold text-charcoal">
                            {row.selectedPhone || 'No phone number'}
                          </span>
                        )}

                        {row.rawPhones[0] &&
                          row.selectedPhone &&
                          row.rawPhones[0] !== row.selectedPhone && (
                            <span className="text-[11px] text-charcoal-muted">
                              (Raw: {row.rawPhones[0]})
                            </span>
                          )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!exec ? (
                        row.reviewStatus === 'ready' ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-900">
                            <CheckCircle2 className="h-3 w-3" />
                            New Lead Ready
                          </span>
                        ) : row.reviewStatus === 'invalid_name' ||
                          row.reviewStatus === 'invalid_phone' ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2 py-1 text-[11px] font-bold text-rose-900">
                            <AlertTriangle className="h-3 w-3" />
                            {row.reviewReason}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-900">
                            <AlertTriangle className="h-3 w-3" />
                            {row.reviewReason}
                          </span>
                        )
                      ) : exec.status === 'imported' ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-900">
                          <CheckCircle2 className="h-3 w-3" />
                          Imported
                        </span>
                      ) : exec.status === 'skipped_duplicate' ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-900">
                          Skipped ({exec.message || 'Duplicate'})
                        </span>
                      ) : exec.status === 'invalid' ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-stone-200 px-2 py-1 text-[11px] font-bold text-charcoal">
                          Invalid ({exec.message || 'Invalid'})
                        </span>
                      ) : exec.status === 'failed' ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2 py-1 text-[11px] font-bold text-rose-900">
                          Failed ({exec.message || 'Error'})
                        </span>
                      ) : null}

                      {isEditable && (
                        <button
                          type="button"
                          onClick={() => removeRow(row.id)}
                          aria-label={`Remove ${row.name || `contact ${idx + 1}`}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-charcoal-muted hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-warmwhite px-5 py-3.5">
          <p className="text-xs text-charcoal-muted">
            {hasCompletedRun
              ? `${summaryCounts.imported} new lead(s) added as New Lead.`
              : `${reviewCounts.ready} of ${reviewCounts.total} contact(s) ready to import.`}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isImporting}
              onClick={onClose}
              className="cmp-btn-secondary py-2 text-xs"
            >
              {hasCompletedRun ? 'Done' : 'Cancel'}
            </button>

            {!hasCompletedRun && (
              <button
                type="button"
                disabled={isImporting || reviewCounts.ready === 0}
                onClick={() => void runImport(false)}
                data-testid="confirm-bulk-import-btn"
                className="cmp-btn-primary py-2 text-xs disabled:opacity-45"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Importing...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Import Valid Contacts ({reviewCounts.ready})</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
