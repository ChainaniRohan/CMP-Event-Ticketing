import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookUser,
  CalendarClock,
  Check,
  Copy,
  Edit3,
  Eye,
  Flame,
  Loader2,
  MessageCircle,
  Phone,
  PhoneCall,
  Plus,
  Search,
  ShieldAlert,
  Ticket,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { LeadStatusBadge } from '../components/LeadStatusBadge';
import { BulkImportContactsModal } from '../components/BulkImportContactsModal';
import { ContactPickerButton } from '../components/ContactPickerButton';
import { StaffAccessGate } from '../components/StaffAccessGate';
import { useDashboardData } from '../hooks/useDashboardData';
import { APP_CONFIG } from '../lib/config';
import { AccessUnauthorizedError, authService, ROLE_PERMISSIONS } from '../services/authService';
import {
  pickMultipleDeviceContacts,
  type BulkPickedContact,
} from '../services/contactPickerService';
import { leadService } from '../services/leadService';
import type {
  CreateOrUpdateLeadInput,
  LeadCallHistory,
  LeadCallOutcome,
  LeadCallType,
  LeadDuplicateMatches,
  LeadListResponse,
  LeadSource,
  LeadStatus,
  PotentialCustomer,
} from '../types/leads';
import { formatDateTime, formatINR } from '../utils/formatters';
import {
  buildTelHref,
  buildWhatsAppHref,
  getFollowUpBucket,
  normalizeLeadMobileKey,
} from '../utils/validation';
import {
  createAutoActivityPayload,
  externalNavigation,
  parseLeadCallActivity,
} from '../utils/leadActivity';

const LEAD_SOURCES: LeadSource[] = [
  'Walk-in',
  'Phone Call',
  'WhatsApp',
  'Instagram',
  'Referral',
  'Previous Guest',
  'Other',
];

const LEAD_STATUSES: LeadStatus[] = [
  'New Lead',
  'Contacted',
  'Interested',
  'Follow-up Required',
  'Hot Lead',
  'Confirmed',
  'Not Interested',
  'Lost',
];

const CALL_TYPES: LeadCallType[] = [
  'Outbound Call',
  'Inbound Call',
  'WhatsApp Message',
  'Follow-up Note',
];

const CALL_OUTCOMES: LeadCallOutcome[] = [
  'Answered - Interested',
  'Answered - Call Back Later',
  'No Answer / Ringing',
  'Busy / Unavailable',
  'Wrong / Invalid Number',
  'Confirmed Booking',
  'Not Interested',
];

type FollowUpFilter = 'all' | 'today' | 'overdue' | 'upcoming' | 'mine';
type SortOption = 'created_desc' | 'follow_up_asc' | 'last_contact_desc';

const PAGE_SIZE = 20;

function toLocalDateTimeInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function LeadsPage() {
  const navigate = useNavigate();
  const [isUnlocked, setIsUnlocked] = useState(() => authService.isRoleUnlocked('front_office'));
  const actor = authService.getCurrentActor();
  const canManageLeads = !actor || ROLE_PERMISSIONS.canManageLeads(actor.role);

  const { data: dashData } = useDashboardData({ pollIntervalMs: 25000 });
  const events = dashData?.events ?? [];

  const [leadData, setLeadData] = useState<LeadListResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filter / search / sort / pagination state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | LeadStatus>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | LeadSource>('ALL');
  const [eventFilter, setEventFilter] = useState('');
  const [staffFilter, setStaffFilter] = useState('');
  const [followUpFilter, setFollowUpFilter] = useState<FollowUpFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('created_desc');
  const [currentPage, setCurrentPage] = useState(1);

  // Copy feedback
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Bulk Contact Import modal & notices
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkContacts, setBulkContacts] = useState<BulkPickedContact[]>([]);
  const [isPickingBulk, setIsPickingBulk] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<{ tone: 'info' | 'warning'; message: string } | null>(null);

  // Non-blocking warning and rapid-click protection for automatic Call/WhatsApp logs
  const [activityWarning, setActivityWarning] = useState<string | null>(null);
  const autoActivityInFlightRef = useRef<Set<string>>(new Set());
  const autoActivityCooldownRef = useRef<Map<string, number>>(new Map());
  const selectedLeadIdRef = useRef<string | null>(null);

  // Create / Edit Modal state
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingLead, setEditingLead] = useState<PotentialCustomer | null>(null);
  const [formName, setFormName] = useState('');
  const [formMobile, setFormMobile] = useState('');
  const [formAltMobile, setFormAltMobile] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formSource, setFormSource] = useState<LeadSource>('Walk-in');
  const [formEventId, setFormEventId] = useState('');
  const [formGuests, setFormGuests] = useState(2);
  const [formBudget, setFormBudget] = useState('');
  const [formStatus, setFormStatus] = useState<LeadStatus>('New Lead');
  const [formAssignedStaffId, setFormAssignedStaffId] = useState('');
  const [formFollowUp, setFormFollowUp] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formDuplicateWarning, setFormDuplicateWarning] = useState<LeadDuplicateMatches | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);

  // Detail & Call History Modal state
  const [selectedLead, setSelectedLead] = useState<PotentialCustomer | null>(null);
  const [callHistory, setCallHistory] = useState<LeadCallHistory[]>([]);
  const [leadDuplicates, setLeadDuplicates] = useState<LeadDuplicateMatches | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  // Log Call form inside detail modal
  const [callType, setCallType] = useState<LeadCallType>('Outbound Call');
  const [callOutcome, setCallOutcome] = useState<LeadCallOutcome>('Answered - Interested');
  const [callNotes, setCallNotes] = useState('');
  const [callNextFollowUp, setCallNextFollowUp] = useState('');
  const [callNextStatus, setCallNextStatus] = useState<LeadStatus>('Contacted');
  const [callError, setCallError] = useState<string | null>(null);
  const [isLoggingCall, setIsLoggingCall] = useState(false);

  const loadLeads = useCallback(async () => {
    if (APP_CONFIG.isSupabaseConfigured && !authService.isRoleUnlocked('front_office')) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const res = await leadService.listLeads();
      setLeadData(res);
    } catch (err) {
      if (err instanceof AccessUnauthorizedError) {
        setIsUnlocked(false);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load potential customers.');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  const refreshLeadsSilently = useCallback(async () => {
    try {
      const res = await leadService.listLeads();
      setLeadData(res);
    } catch {
      // Keep current list visible if background refresh fails
    }
  }, []);

  useEffect(() => {
    if (canManageLeads && isUnlocked) {
      void loadLeads();
    } else {
      setIsLoading(false);
    }
  }, [canManageLeads, isUnlocked, loadLeads]);

  const eventNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of events) map.set(ev.id, ev.name);
    return map;
  }, [events]);

  const filteredLeads = useMemo(() => {
    const rawLeads = leadData?.leads ?? [];
    const q = searchQuery.trim().toLowerCase();
    const normQ = q ? normalizeLeadMobileKey(q) : '';

    const list = rawLeads.filter((l) => {
      if (statusFilter !== 'ALL' && l.lead_status !== statusFilter) return false;
      if (sourceFilter !== 'ALL' && l.source !== sourceFilter) return false;
      if (eventFilter && l.event_id !== eventFilter) return false;
      if (staffFilter && l.assigned_staff_id !== staffFilter) return false;

      if (followUpFilter === 'mine') {
        if (!actor?.userId || l.assigned_staff_id !== actor.userId) return false;
      } else if (followUpFilter !== 'all') {
        const bucket = getFollowUpBucket(l.next_follow_up_at, l.lead_status);
        if (followUpFilter === 'today' && bucket !== 'today') return false;
        if (followUpFilter === 'overdue' && bucket !== 'overdue') return false;
        if (followUpFilter === 'upcoming' && bucket !== 'upcoming') return false;
      }

      if (q) {
        const nameMatch = l.customer_name.toLowerCase().includes(q);
        const phoneMatch =
          l.mobile_number.toLowerCase().includes(q) ||
          (normQ.length >= 4 && l.normalized_mobile.includes(normQ));
        const notesMatch = (l.notes ?? '').toLowerCase().includes(q);
        if (!nameMatch && !phoneMatch && !notesMatch) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'follow_up_asc') {
        const ta = a.next_follow_up_at ? new Date(a.next_follow_up_at).getTime() : Number.MAX_SAFE_INTEGER;
        const tb = b.next_follow_up_at ? new Date(b.next_follow_up_at).getTime() : Number.MAX_SAFE_INTEGER;
        return ta - tb;
      }
      if (sortBy === 'last_contact_desc') {
        const ta = a.last_contacted_at ? new Date(a.last_contacted_at).getTime() : 0;
        const tb = b.last_contacted_at ? new Date(b.last_contacted_at).getTime() : 0;
        return tb - ta;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    return list;
  }, [
    actor?.userId,
    eventFilter,
    followUpFilter,
    leadData?.leads,
    searchQuery,
    sortBy,
    sourceFilter,
    staffFilter,
    statusFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredLeads.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedLeads = useMemo(
    () => filteredLeads.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredLeads, safePage]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, sourceFilter, eventFilter, staffFilter, followUpFilter, sortBy]);

  const openCreateModal = () => {
    setEditingLead(null);
    setFormName('');
    setFormMobile('');
    setFormAltMobile('');
    setFormEmail('');
    setFormSource('Walk-in');
    setFormEventId(events[0]?.id ?? '');
    setFormGuests(2);
    setFormBudget('');
    setFormStatus('New Lead');
    setFormAssignedStaffId(actor?.userId ?? '');
    setFormFollowUp('');
    setFormNotes('');
    setFormDuplicateWarning(null);
    setFormError(null);
    setShowFormModal(true);
  };

  const openEditModal = (lead: PotentialCustomer) => {
    setEditingLead(lead);
    setFormName(lead.customer_name);
    setFormMobile(lead.mobile_number);
    setFormAltMobile(lead.alternate_mobile ?? '');
    setFormEmail(lead.email ?? '');
    setFormSource(lead.source);
    setFormEventId(lead.event_id ?? '');
    setFormGuests(lead.interested_guests);
    setFormBudget(
      lead.budget_quoted !== null && lead.budget_quoted !== undefined
        ? String(lead.budget_quoted)
        : ''
    );
    setFormStatus(lead.lead_status);
    setFormAssignedStaffId(lead.assigned_staff_id ?? '');
    setFormFollowUp(toLocalDateTimeInputValue(lead.next_follow_up_at));
    setFormNotes(lead.notes ?? '');
    setFormDuplicateWarning(null);
    setFormError(null);
    setShowFormModal(true);
  };

  const handleCheckPhoneDuplicates = async (phone: string) => {
    if (phone.trim().length < 8) {
      setFormDuplicateWarning(null);
      return;
    }
    const matches = await leadService.checkDuplicates(phone, editingLead?.id ?? null);
    if (matches.other_leads.length > 0 || matches.existing_bookings.length > 0) {
      setFormDuplicateWarning(matches);
    } else {
      setFormDuplicateWarning(null);
    }
  };

  const handleSaveLead = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setIsSavingForm(true);
    try {
      const payload: CreateOrUpdateLeadInput = {
        customer_name: formName,
        mobile_number: formMobile,
        alternate_mobile: formAltMobile || undefined,
        email: formEmail || undefined,
        source: formSource,
        event_id: formEventId || null,
        interested_guests: formGuests,
        budget_quoted: formBudget.trim() !== '' ? Number(formBudget) : null,
        lead_status: formStatus,
        assigned_staff_id: formAssignedStaffId || null,
        next_follow_up_at: formFollowUp ? new Date(formFollowUp).toISOString() : null,
        notes: formNotes || undefined,
      };
      if (editingLead) {
        await leadService.updateLead({ ...payload, id: editingLead.id });
      } else {
        await leadService.createLead(payload);
      }
      setShowFormModal(false);
      await loadLeads();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save lead.');
    } finally {
      setIsSavingForm(false);
    }
  };

  const openLeadDetail = async (lead: PotentialCustomer) => {
    setSelectedLead(lead);
    setCallHistory([]);
    setLeadDuplicates(null);
    setCallType('Outbound Call');
    setCallOutcome('Answered - Interested');
    setCallNotes('');
    setCallNextFollowUp(toLocalDateTimeInputValue(lead.next_follow_up_at));
    setCallNextStatus(lead.lead_status === 'New Lead' ? 'Contacted' : lead.lead_status);
    setCallError(null);
    setIsLoadingDetail(true);
    try {
      const res = await leadService.getLeadDetails(lead.id);
      setSelectedLead(res.lead);
      setCallHistory(res.call_history);
      setLeadDuplicates(res.duplicate_matches);
    } catch (err) {
      setCallError(err instanceof Error ? err.message : 'Unable to load lead history.');
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleLogCallSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedLead) return;
    setCallError(null);
    setIsLoggingCall(true);
    try {
      const res = await leadService.logCallInteraction({
        lead_id: selectedLead.id,
        call_type: callType,
        call_outcome: callOutcome,
        discussion_notes: callNotes || undefined,
        next_follow_up_at: callNextFollowUp ? new Date(callNextFollowUp).toISOString() : null,
        next_lead_status: callNextStatus,
      });
      setSelectedLead(res.lead);
      setCallHistory((prev) => [res.call_entry, ...prev]);
      setCallNotes('');
      await loadLeads();
    } catch (err) {
      setCallError(err instanceof Error ? err.message : 'Unable to log interaction.');
    } finally {
      setIsLoggingCall(false);
    }
  };

  const handleCopyPhone = async (leadId: string, phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedId(leadId);
      setTimeout(() => setCopiedId((prev) => (prev === leadId ? null : prev)), 1800);
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  };

  const handleConvertToBooking = (lead: PotentialCustomer) => {
    if (lead.converted_booking_id) return;
    navigate(`/booking?leadId=${encodeURIComponent(lead.id)}`, {
      state: { convertLead: lead },
    });
  };

  useEffect(() => {
    selectedLeadIdRef.current = selectedLead?.id ?? null;
  }, [selectedLead?.id]);

  const handleBulkImportClick = async () => {
    setBulkNotice(null);
    setIsPickingBulk(true);
    try {
      const outcome = await pickMultipleDeviceContacts();
      switch (outcome.status) {
        case 'selected':
          setBulkContacts(outcome.contacts);
          setShowBulkModal(true);
          break;
        case 'cancelled':
          setBulkNotice({
            tone: 'info',
            message: 'Bulk contact selection was cancelled.',
          });
          break;
        case 'denied':
        case 'error':
          setBulkNotice({
            tone: 'warning',
            message: outcome.message,
          });
          break;
        case 'unsupported':
          setBulkNotice({
            tone: 'info',
            message: outcome.message,
          });
          break;
      }
    } finally {
      setIsPickingBulk(false);
    }
  };

  const handleInitiateCall = async (lead: PotentialCustomer) => {
    const lockKey = `${lead.id}:call`;
    const now = Date.now();
    const lastLoggedAt = autoActivityCooldownRef.current.get(lockKey) ?? 0;

    if (autoActivityInFlightRef.current.has(lockKey) || now - lastLoggedAt < 3000) {
      return;
    }

    autoActivityInFlightRef.current.add(lockKey);
    setActivityWarning(null);
    const telHref = buildTelHref(lead.mobile_number);

    try {
      const res = await leadService.logCallInteraction(
        createAutoActivityPayload({
          leadId: lead.id,
          rawPhone: lead.mobile_number,
          channel: 'call',
          staffRole: actor?.role ?? null,
        })
      );
      autoActivityCooldownRef.current.set(lockKey, Date.now());
      setSelectedLead((prev) => (prev?.id === lead.id ? res.lead : prev));
      setCallHistory((prev) =>
        selectedLeadIdRef.current === lead.id ? [res.call_entry, ...prev] : prev
      );
      void refreshLeadsSilently();
    } catch {
      setActivityWarning(
        'Phone dialer opened, but automatic Call Initiated logging could not be saved.'
      );
    } finally {
      autoActivityInFlightRef.current.delete(lockKey);
      externalNavigation.openTel(telHref);
    }
  };

  const handleOpenWhatsApp = async (lead: PotentialCustomer, includeGreeting = true) => {
    const lockKey = `${lead.id}:whatsapp`;
    const now = Date.now();
    const lastLoggedAt = autoActivityCooldownRef.current.get(lockKey) ?? 0;

    if (autoActivityInFlightRef.current.has(lockKey) || now - lastLoggedAt < 3000) {
      return;
    }

    autoActivityInFlightRef.current.add(lockKey);
    setActivityWarning(null);

    const greeting = includeGreeting
      ? `Hello ${lead.customer_name}, greetings from Hotel CM Park regarding ${
          (lead.event_id ? eventNameMap.get(lead.event_id) : '') || 'our upcoming event'
        }!`
      : undefined;
    const waHref = buildWhatsAppHref(lead.mobile_number, greeting);

    const logPromise = leadService.logCallInteraction(
      createAutoActivityPayload({
        leadId: lead.id,
        rawPhone: lead.mobile_number,
        channel: 'whatsapp',
        staffRole: actor?.role ?? null,
      })
    );

    // Trigger external navigation synchronously inside user gesture to avoid popup blockers.
    externalNavigation.openWhatsApp(waHref);

    try {
      const res = await logPromise;
      autoActivityCooldownRef.current.set(lockKey, Date.now());
      setSelectedLead((prev) => (prev?.id === lead.id ? res.lead : prev));
      setCallHistory((prev) =>
        selectedLeadIdRef.current === lead.id ? [res.call_entry, ...prev] : prev
      );
      void refreshLeadsSilently();
    } catch {
      setActivityWarning(
        'WhatsApp opened, but automatic WhatsApp Opened logging could not be saved.'
      );
    } finally {
      autoActivityInFlightRef.current.delete(lockKey);
    }
  };

  if (actor && !canManageLeads) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="cmp-card space-y-4 p-8">
          <ShieldAlert className="mx-auto h-10 w-10 text-burgundy" />
          <h2 className="font-display text-2xl font-bold text-charcoal">
            Potential Customers Restricted
          </h2>
          <p className="text-sm text-charcoal-muted">
            Potential Customer inquiry records and follow-ups are restricted to Admin and Manager roles.
          </p>
          <Link to="/scanner" className="cmp-btn-primary w-full">
            Go to Gate Scanner
          </Link>
        </div>
      </main>
    );
  }

  if (APP_CONFIG.isSupabaseConfigured && !isUnlocked) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <StaffAccessGate
          role="front_office"
          title="Potential Customers Sign In"
          description="Sign in with an Admin or Manager account to manage event inquiries, call logs, and lead conversions."
          onUnlocked={() => setIsUnlocked(true)}
        />
      </main>
    );
  }

  const summary = leadData?.summary ?? {
    total_leads: 0,
    hot_leads: 0,
    confirmed_leads: 0,
    due_today: 0,
    overdue: 0,
    conversion_rate: 0,
    staff_stats: [],
  };

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-charcoal sm:text-3xl">
            Potential Customers &amp; Lead CRM
          </h2>
          <p className="text-sm text-charcoal-muted">
            Track inquiries, log outbound calls &amp; WhatsApp follow-ups, and convert leads into verified QR bookings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isPickingBulk}
            onClick={() => void handleBulkImportClick()}
            data-testid="bulk-import-contacts-btn"
            className="cmp-btn-secondary text-sm disabled:opacity-50"
          >
            {isPickingBulk ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <BookUser className="h-4 w-4" />
            )}
            <span>Bulk Import Contacts</span>
          </button>
          <button type="button" onClick={openCreateModal} className="cmp-btn-primary text-sm">
            <Plus className="h-4 w-4" />
            <span>Add Potential Customer</span>
          </button>
        </div>
      </div>

      {bulkNotice && (
        <div
          role={bulkNotice.tone === 'warning' ? 'alert' : 'status'}
          data-testid="bulk-import-notice"
          className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium ${
            bulkNotice.tone === 'warning'
              ? 'border-amber-200 bg-amber-50 text-amber-950'
              : 'border-stone-200 bg-warmwhite text-charcoal'
          }`}
        >
          <span>{bulkNotice.message}</span>
          <button
            type="button"
            aria-label="Dismiss bulk import notice"
            onClick={() => setBulkNotice(null)}
            className="rounded p-0.5 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {activityWarning && (
        <div
          role="alert"
          data-testid="activity-log-warning"
          className="flex items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-950"
        >
          <span>{activityWarning}</span>
          <button
            type="button"
            aria-label="Dismiss activity logging warning"
            onClick={() => setActivityWarning(null)}
            className="rounded p-0.5 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="cmp-card p-4" data-testid="lead-stat-total">
          <p className="text-[11px] font-bold uppercase text-charcoal-muted">Total Leads</p>
          <p className="mt-1 text-2xl font-extrabold text-charcoal">{summary.total_leads}</p>
        </div>
        <div className="cmp-card border-rose-200 bg-rose-50/40 p-4" data-testid="lead-stat-hot">
          <p className="flex items-center gap-1 text-[11px] font-bold uppercase text-rose-800">
            <Flame className="h-3.5 w-3.5" />
            Hot Leads
          </p>
          <p className="mt-1 text-2xl font-extrabold text-rose-700">{summary.hot_leads}</p>
        </div>
        <div className="cmp-card border-amber-200 bg-amber-50/40 p-4" data-testid="lead-stat-due-today">
          <p className="text-[11px] font-bold uppercase text-amber-800">Due Today</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-700">{summary.due_today}</p>
        </div>
        <div className="cmp-card border-rose-300 bg-rose-50 p-4" data-testid="lead-stat-overdue">
          <p className="text-[11px] font-bold uppercase text-rose-900">Overdue</p>
          <p className="mt-1 text-2xl font-extrabold text-rose-800">{summary.overdue}</p>
        </div>
        <div className="cmp-card border-emerald-200 bg-emerald-50/40 p-4" data-testid="lead-stat-converted">
          <p className="text-[11px] font-bold uppercase text-emerald-800">Converted</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700">{summary.confirmed_leads}</p>
        </div>
        <div className="cmp-card border-champagne bg-champagne-muted/50 p-4" data-testid="lead-stat-rate">
          <p className="text-[11px] font-bold uppercase text-burgundy">Conversion Rate</p>
          <p className="mt-1 text-2xl font-extrabold text-burgundy">{summary.conversion_rate}%</p>
        </div>
      </div>

      {/* Follow-up Bucket Pills */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['all', 'All Leads'],
            ['today', `Due Today (${summary.due_today})`],
            ['overdue', `Overdue (${summary.overdue})`],
            ['upcoming', 'Upcoming Follow-ups'],
            ['mine', 'My Assigned Leads'],
          ] as Array<[FollowUpFilter, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFollowUpFilter(key)}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
              followUpFilter === key
                ? 'border-burgundy bg-burgundy text-warmwhite'
                : 'border-stone-300 bg-white text-charcoal hover:bg-lightgrey'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Filters & Search */}
      <div className="cmp-card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, mobile, or notes..."
            className="cmp-input py-2 pl-9 text-sm"
          />
        </div>

        <select
          aria-label="Filter by lead status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | LeadStatus)}
          className="cmp-input py-2 text-sm"
        >
          <option value="ALL">All Statuses</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by source"
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as 'ALL' | LeadSource)}
          className="cmp-input py-2 text-sm"
        >
          <option value="ALL">All Sources</option>
          {LEAD_SOURCES.map((src) => (
            <option key={src} value={src}>
              {src}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by event"
          value={eventFilter}
          onChange={(e) => setEventFilter(e.target.value)}
          className="cmp-input py-2 text-sm"
        >
          <option value="">All Events</option>
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort leads"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortOption)}
          className="cmp-input py-2 text-sm"
        >
          <option value="created_desc">Newest First</option>
          <option value="follow_up_asc">Next Follow-up Earliest</option>
          <option value="last_contact_desc">Recently Contacted</option>
        </select>
      </div>

      {leadData && leadData.assignable_staff.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold uppercase text-charcoal-muted">Assigned Staff Filter:</span>
          <button
            type="button"
            onClick={() => setStaffFilter('')}
            className={`rounded-lg px-2.5 py-1 font-semibold ${
              staffFilter === '' ? 'bg-charcoal text-white' : 'bg-stone-200 text-charcoal'
            }`}
          >
            All Staff
          </button>
          {leadData.assignable_staff.map((st) => (
            <button
              key={st.user_id}
              type="button"
              onClick={() => setStaffFilter(st.user_id)}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                staffFilter === st.user_id ? 'bg-burgundy text-white' : 'bg-stone-200 text-charcoal'
              }`}
            >
              {st.full_name}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="cmp-card flex items-center justify-center gap-3 py-14 text-sm text-charcoal-muted">
          <Loader2 className="h-5 w-5 animate-spin text-burgundy" />
          <span>Loading potential customers...</span>
        </div>
      ) : paginatedLeads.length === 0 ? (
        <div className="cmp-card p-10 text-center">
          <Users className="mx-auto h-10 w-10 text-stone-300" />
          <p className="mt-3 text-base font-bold text-charcoal">No matching leads found</p>
          <p className="mt-1 text-xs text-charcoal-muted">
            Add a new inquiry or adjust filters to view potential customers.
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="cmp-card hidden overflow-x-auto md:block">
            <table className="w-full min-w-[1020px] text-left text-sm">
              <thead className="border-b border-stone-200 bg-warmwhite text-xs font-bold uppercase text-charcoal-muted">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Phone &amp; Connect</th>
                  <th className="px-4 py-3">Event / Group</th>
                  <th className="px-4 py-3">Status &amp; Source</th>
                  <th className="px-4 py-3">Follow-up / Calls</th>
                  <th className="px-4 py-3">Assigned</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {paginatedLeads.map((lead) => {
                  const fBucket = getFollowUpBucket(lead.next_follow_up_at, lead.lead_status);
                  const callCount = leadData?.call_counts[lead.id] ?? 0;
                  const dupBookings = leadData?.bookings_by_mobile[lead.normalized_mobile] ?? [];
                  const isConverted = Boolean(lead.converted_booking_id);
                  const convertedBookingInfo = lead.converted_booking_id
                    ? leadData?.booking_status_by_id?.[lead.converted_booking_id]
                    : null;

                  return (
                    <tr key={lead.id} className="hover:bg-warmwhite/60">
                      <td className="px-4 py-3">
                        <p className="font-bold text-charcoal">{lead.customer_name}</p>
                        {lead.email && (
                          <p className="text-[11px] text-charcoal-muted">{lead.email}</p>
                        )}
                        {dupBookings.length > 0 && !isConverted && (
                          <p className="mt-1 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            <AlertTriangle className="h-3 w-3" />
                            Existing Booking ({dupBookings[0].booking_id})
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-charcoal">
                          {lead.mobile_number}
                        </p>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleInitiateCall(lead)}
                            aria-label={`Call ${lead.customer_name}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Phone className="h-3 w-3" />
                            <span>Call</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenWhatsApp(lead, true)}
                            aria-label={`WhatsApp ${lead.customer_name}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-green-200 bg-green-50 px-2 py-1 text-[11px] font-bold text-green-800 hover:bg-green-100"
                          >
                            <MessageCircle className="h-3 w-3" />
                            <span>WhatsApp</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyPhone(lead.id, lead.mobile_number)}
                            aria-label={`Copy phone for ${lead.customer_name}`}
                            className="inline-flex items-center rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-charcoal-muted hover:bg-lightgrey"
                          >
                            {copiedId === lead.id ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="px-4 py-3 text-xs">
                        <p className="font-semibold text-charcoal">
                          {(lead.event_id ? eventNameMap.get(lead.event_id) : null) ?? 'Any Event'}
                        </p>
                        <p className="text-charcoal-muted">
                          {lead.interested_guests} guest(s)
                          {lead.budget_quoted ? ` • Quote ${formatINR(lead.budget_quoted)}` : ''}
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <LeadStatusBadge status={lead.lead_status} />
                          <span className="text-[11px] font-semibold text-charcoal-muted">
                            {lead.source}
                          </span>
                          {isConverted && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-900">
                              {lead.converted_booking_id}
                              {convertedBookingInfo?.booking_status === 'Cancelled'
                                ? ' (Cancelled)'
                                : ''}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-xs">
                        {lead.next_follow_up_at ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-semibold ${
                              fBucket === 'overdue'
                                ? 'bg-rose-100 text-rose-800'
                                : fBucket === 'today'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-stone-100 text-charcoal'
                            }`}
                          >
                            <CalendarClock className="h-3 w-3" />
                            {formatDateTime(lead.next_follow_up_at)}
                          </span>
                        ) : (
                          <span className="text-stone-400">No follow-up set</span>
                        )}
                        <p className="mt-1 text-[11px] text-charcoal-muted">
                          {callCount} call/note(s)
                        </p>
                      </td>

                      <td className="px-4 py-3 text-xs font-semibold text-charcoal">
                        {lead.assigned_staff_name || 'Unassigned'}
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openLeadDetail(lead)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-charcoal hover:bg-lightgrey"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>History</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(lead)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-charcoal hover:bg-lightgrey"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            disabled={isConverted}
                            onClick={() => handleConvertToBooking(lead)}
                            className="inline-flex items-center gap-1 rounded-lg bg-burgundy px-2.5 py-1.5 text-xs font-bold text-warmwhite hover:bg-burgundy-dark disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Ticket className="h-3.5 w-3.5" />
                            <span>{isConverted ? 'Converted' : 'Convert to Booking'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card Layout */}
          <div className="space-y-3 md:hidden">
            {paginatedLeads.map((lead) => {
              const isConverted = Boolean(lead.converted_booking_id);
              const callCount = leadData?.call_counts[lead.id] ?? 0;
              return (
                <div key={lead.id} className="cmp-card space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-charcoal">{lead.customer_name}</p>
                      <p className="font-mono text-xs text-charcoal-muted">{lead.mobile_number}</p>
                    </div>
                    <LeadStatusBadge status={lead.lead_status} />
                  </div>
                  <p className="text-xs text-charcoal-muted">
                    {lead.source} • {lead.interested_guests} guests •{' '}
                    {(lead.event_id ? eventNameMap.get(lead.event_id) : null) ?? 'Any Event'} •{' '}
                    {callCount} call(s)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleInitiateCall(lead)}
                      aria-label={`Call ${lead.customer_name}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      Call
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOpenWhatsApp(lead, false)}
                      aria-label={`WhatsApp ${lead.customer_name}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-green-200 bg-green-50 px-3 py-1.5 text-xs font-bold text-green-800"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={() => void openLeadDetail(lead)}
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-charcoal"
                    >
                      History
                    </button>
                    <button
                      type="button"
                      disabled={isConverted}
                      onClick={() => handleConvertToBooking(lead)}
                      className="inline-flex items-center gap-1 rounded-lg bg-burgundy px-3 py-1.5 text-xs font-bold text-warmwhite disabled:opacity-45"
                    >
                      {isConverted ? 'Converted' : 'Convert to Booking'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs font-semibold text-charcoal-muted">
              <span>
                Page {safePage} of {totalPages} ({filteredLeads.length} leads)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="cmp-btn-secondary py-1.5 text-xs disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="cmp-btn-secondary py-1.5 text-xs disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Create / Edit Lead Modal */}
      {showFormModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingLead ? 'Edit Potential Customer' : 'Add Potential Customer'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="cmp-card max-h-[92vh] w-full max-w-2xl overflow-y-auto">
            <div className="flex items-center justify-between border-b border-stone-200 bg-champagne-muted px-5 py-4">
              <h3 className="font-display text-xl font-bold text-charcoal">
                {editingLead ? `Edit Lead: ${editingLead.customer_name}` : 'Add Potential Customer'}
              </h3>
              <button
                type="button"
                aria-label="Close lead form"
                onClick={() => setShowFormModal(false)}
                className="rounded-lg p-1 text-charcoal-muted hover:bg-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveLead} className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="lead-name" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Customer Name *
                  </label>
                  <input
                    id="lead-name"
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Full name"
                    className="cmp-input py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="lead-mobile" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Mobile Number *
                  </label>
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        id="lead-mobile"
                        type="tel"
                        inputMode="tel"
                        required
                        value={formMobile}
                        onChange={(e) => setFormMobile(e.target.value)}
                        onBlur={() => void handleCheckPhoneDuplicates(formMobile)}
                        placeholder="e.g., 9876543210 or +44..."
                        className="cmp-input min-w-[160px] flex-1 py-2 text-sm"
                      />
                      <ContactPickerButton
                        compact
                        currentName={formName}
                        currentPhone={formMobile}
                        testIdPrefix="lead-contact-picker"
                        onApplyContact={({ name, phone }) => {
                          if (name) setFormName(name);
                          setFormMobile(phone);
                          void handleCheckPhoneDuplicates(phone);
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="lead-alt-mobile" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Alternate Phone
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      id="lead-alt-mobile"
                      type="tel"
                      inputMode="tel"
                      value={formAltMobile}
                      onChange={(e) => setFormAltMobile(e.target.value)}
                      placeholder="Optional secondary number"
                      className="cmp-input min-w-[160px] flex-1 py-2 text-sm"
                    />
                    <ContactPickerButton
                      compact
                      phoneOnly
                      currentPhone={formAltMobile}
                      testIdPrefix="lead-alt-contact-picker"
                      onApplyContact={({ phone }) => {
                        setFormAltMobile(phone);
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="lead-email" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Email
                  </label>
                  <input
                    id="lead-email"
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="Optional email"
                    className="cmp-input py-2 text-sm"
                  />
                </div>
              </div>

              {formDuplicateWarning &&
                (formDuplicateWarning.other_leads.length > 0 ||
                  formDuplicateWarning.existing_bookings.length > 0) && (
                  <div
                    role="status"
                    data-testid="lead-duplicate-warning"
                    className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
                  >
                    <p className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="h-4 w-4 text-amber-700" />
                      <span>Duplicate / Existing Customer Detected for this Phone Number</span>
                    </p>
                    {formDuplicateWarning.other_leads.map((ol) => (
                      <p key={ol.id} className="mt-1">
                        • Existing Lead: <strong>{ol.customer_name}</strong> ({ol.lead_status})
                      </p>
                    ))}
                    {formDuplicateWarning.existing_bookings.map((bk) => (
                      <p key={bk.booking_id} className="mt-1">
                        • Existing Booking: <strong>{bk.booking_id}</strong> ({bk.customer_name} •{' '}
                        {bk.booking_status})
                      </p>
                    ))}
                  </div>
                )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="lead-source" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Lead Source
                  </label>
                  <select
                    id="lead-source"
                    value={formSource}
                    onChange={(e) => setFormSource(e.target.value as LeadSource)}
                    className="cmp-input py-2 text-sm"
                  >
                    {LEAD_SOURCES.map((src) => (
                      <option key={src} value={src}>
                        {src}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="lead-event" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Event Interested In
                  </label>
                  <select
                    id="lead-event"
                    value={formEventId}
                    onChange={(e) => setFormEventId(e.target.value)}
                    className="cmp-input py-2 text-sm"
                  >
                    <option value="">Any / Undecided</option>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="lead-status" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Lead Status
                  </label>
                  <select
                    id="lead-status"
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as LeadStatus)}
                    className="cmp-input py-2 text-sm"
                  >
                    {LEAD_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="lead-guests" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Expected Guests *
                  </label>
                  <input
                    id="lead-guests"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={formGuests}
                    onChange={(e) => setFormGuests(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="cmp-input py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="lead-budget" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Quoted Budget (INR)
                  </label>
                  <input
                    id="lead-budget"
                    type="number"
                    min={0}
                    step="1"
                    value={formBudget}
                    onChange={(e) => setFormBudget(e.target.value)}
                    placeholder="Optional"
                    className="cmp-input py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="lead-staff" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                    Assigned Staff
                  </label>
                  <select
                    id="lead-staff"
                    value={formAssignedStaffId}
                    onChange={(e) => setFormAssignedStaffId(e.target.value)}
                    className="cmp-input py-2 text-sm"
                  >
                    <option value="">Unassigned</option>
                    {(leadData?.assignable_staff ?? []).map((st) => (
                      <option key={st.user_id} value={st.user_id}>
                        {st.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="lead-followup" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                  Next Follow-up Date &amp; Time
                </label>
                <input
                  id="lead-followup"
                  type="datetime-local"
                  value={formFollowUp}
                  onChange={(e) => setFormFollowUp(e.target.value)}
                  className="cmp-input py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="lead-notes" className="mb-1 block text-xs font-bold uppercase text-charcoal-muted">
                  Customer Notes &amp; Preferences
                </label>
                <textarea
                  id="lead-notes"
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Room inquiry, VIP table request, food preference, callback notes..."
                  className="cmp-input py-2 text-sm"
                />
              </div>

              {formError && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowFormModal(false)} className="cmp-btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={isSavingForm} className="cmp-btn-primary">
                  {isSavingForm ? 'Saving...' : editingLead ? 'Update Lead' : 'Save Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer Profile + Call History Drawer Modal */}
      {selectedLead && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Lead profile for ${selectedLead.customer_name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="cmp-card max-h-[92vh] w-full max-w-3xl overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-stone-200 bg-burgundy px-5 py-4 text-warmwhite">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-champagne">
                  Potential Customer Profile
                </p>
                <h3 className="font-display text-xl font-bold">{selectedLead.customer_name}</h3>
                <p className="mt-0.5 font-mono text-xs text-champagne-light">
                  {selectedLead.mobile_number}
                  {selectedLead.alternate_mobile ? ` / ${selectedLead.alternate_mobile}` : ''}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close lead profile"
                onClick={() => setSelectedLead(null)}
                className="rounded-lg p-1 text-champagne hover:bg-burgundy-dark"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-5 p-5">
              {/* Contact & Quick Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-warmwhite p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <LeadStatusBadge status={selectedLead.lead_status} size="md" />
                  <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-charcoal">
                    {selectedLead.source} • {selectedLead.interested_guests} guests
                  </span>
                  {selectedLead.converted_booking_id && (
                    <span className="rounded-lg bg-emerald-100 px-2.5 py-1 font-mono text-xs font-bold text-emerald-900">
                      Booking: {selectedLead.converted_booking_id}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleInitiateCall(selectedLead)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    <span>Call Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenWhatsApp(selectedLead, false)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-green-600 px-3 py-2 text-xs font-bold text-white hover:bg-green-700"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(selectedLead.converted_booking_id)}
                    onClick={() => handleConvertToBooking(selectedLead)}
                    className="cmp-btn-primary py-2 text-xs disabled:opacity-45"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>
                      {selectedLead.converted_booking_id
                        ? 'Already Converted'
                        : 'Convert to Booking'}
                    </span>
                  </button>
                </div>
              </div>

              {leadDuplicates &&
                (leadDuplicates.other_leads.length > 0 ||
                  leadDuplicates.existing_bookings.length > 0) && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                    <p className="font-bold">Linked Records Matching This Mobile Number:</p>
                    {leadDuplicates.other_leads.map((ol) => (
                      <p key={ol.id}>
                        • Other Lead: {ol.customer_name} ({ol.lead_status})
                      </p>
                    ))}
                    {leadDuplicates.existing_bookings.map((bk) => (
                      <p key={bk.booking_id}>
                        • Booking: <strong>{bk.booking_id}</strong> — {bk.customer_name} ({bk.booking_status})
                      </p>
                    ))}
                  </div>
                )}

              {selectedLead.notes && (
                <div className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-xs text-charcoal">
                  <span className="font-bold uppercase text-charcoal-muted">Lead Notes: </span>
                  {selectedLead.notes}
                </div>
              )}

              {/* Log Call / Follow-up Form */}
              <form
                onSubmit={handleLogCallSubmit}
                className="space-y-3 rounded-2xl border border-champagne bg-champagne-muted/35 p-4"
              >
                <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal">
                  Log Call / Interaction &amp; Schedule Follow-up
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <select
                    aria-label="Call type"
                    value={callType}
                    onChange={(e) => setCallType(e.target.value as LeadCallType)}
                    className="cmp-input py-2 text-xs"
                  >
                    {CALL_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Call outcome"
                    value={callOutcome}
                    onChange={(e) => setCallOutcome(e.target.value as LeadCallOutcome)}
                    className="cmp-input py-2 text-xs"
                  >
                    {CALL_OUTCOMES.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Update lead status"
                    value={callNextStatus}
                    onChange={(e) => setCallNextStatus(e.target.value as LeadStatus)}
                    className="cmp-input py-2 text-xs"
                  >
                    {LEAD_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        Status: {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="datetime-local"
                    aria-label="Next follow-up date and time"
                    value={callNextFollowUp}
                    onChange={(e) => setCallNextFollowUp(e.target.value)}
                    className="cmp-input py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={callNotes}
                    onChange={(e) => setCallNotes(e.target.value)}
                    placeholder="Call summary / guest request / next step..."
                    className="cmp-input py-2 text-xs"
                  />
                </div>

                {callError && (
                  <p role="alert" className="text-xs font-semibold text-rose-700">
                    {callError}
                  </p>
                )}

                <button type="submit" disabled={isLoggingCall} className="cmp-btn-gold py-2 text-xs">
                  {isLoggingCall ? 'Logging Interaction...' : 'Save Call / Follow-up Entry'}
                </button>
              </form>

              {/* Chronological Call History */}
              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-charcoal-muted">
                  Chronological Call &amp; Interaction History ({callHistory.length})
                </h4>
                {isLoadingDetail ? (
                  <p className="py-4 text-xs text-charcoal-muted">Loading call timeline...</p>
                ) : callHistory.length === 0 ? (
                  <p className="rounded-xl border border-stone-200 bg-white p-4 text-center text-xs text-charcoal-muted">
                    No calls or interactions logged yet.
                  </p>
                ) : (
                  <ul className="space-y-2" data-testid="lead-activity-timeline">
                    {callHistory.map((item) => {
                      const parsed = parseLeadCallActivity(item);
                      return (
                        <li
                          key={item.id}
                          className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-burgundy">
                                {parsed.activityLabel}
                              </span>
                              {parsed.isAutomatic ? (
                                <>
                                  <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-900">
                                    Automatic
                                  </span>
                                  <span className="text-[11px] font-medium text-charcoal-muted">
                                    • {parsed.displayOutcome}
                                  </span>
                                </>
                              ) : (
                                <span className="font-bold text-burgundy">
                                  • {parsed.displayOutcome}
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-charcoal-muted">
                              {formatDateTime(item.created_at)} by {item.staff_name}
                              {parsed.staffRole ? ` (${parsed.staffRole})` : ''}
                            </span>
                          </div>
                          {parsed.isAutomatic && parsed.phone && (
                            <p className="mt-1 font-mono text-[11px] text-charcoal-muted">
                              Phone: {parsed.phone}
                            </p>
                          )}
                          {parsed.cleanNotes && (
                            <p className="mt-1 text-charcoal">{parsed.cleanNotes}</p>
                          )}
                          {item.next_follow_up_at && (
                            <p className="mt-1 text-[11px] font-semibold text-amber-800">
                              Next follow-up scheduled: {formatDateTime(item.next_follow_up_at)}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <BulkImportContactsModal
        isOpen={showBulkModal}
        initialContacts={bulkContacts}
        existingLeads={leadData?.leads ?? []}
        bookingsByMobile={leadData?.bookings_by_mobile ?? {}}
        events={events}
        assignableStaff={leadData?.assignable_staff ?? []}
        defaultEventId={events[0]?.id ?? ''}
        defaultStaffId={actor?.userId ?? ''}
        onClose={() => setShowBulkModal(false)}
        onImported={refreshLeadsSilently}
      />
    </main>
  );
}
