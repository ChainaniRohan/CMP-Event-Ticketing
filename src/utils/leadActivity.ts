import type { LeadCallHistory, LogLeadCallInput } from '../types/leads';
import { normalizeLeadMobileKey } from './validation';

export type AutoLeadActivityLabel = 'Call Initiated' | 'WhatsApp Opened';
export type LeadConnectChannel = 'call' | 'whatsapp';

const AUTO_ACTIVITY_REGEX =
  /^\[AUTO_ACTIVITY:(Call Initiated|WhatsApp Opened)\]\s*(.*)$/i;

export interface ParsedLeadActivity {
  isAutomatic: boolean;
  activityLabel: string;
  displayOutcome: string;
  phone: string | null;
  staffRole: string | null;
  cleanNotes: string | null;
}

export const externalNavigation = {
  openTel(href: string): void {
    window.location.assign(href);
  },
  openWhatsApp(href: string): void {
    window.open(href, '_blank', 'noopener,noreferrer');
  },
};

export function formatAutoActivityNotes(params: {
  activityLabel: AutoLeadActivityLabel;
  rawPhone: string;
  staffRole?: string | null;
}): string {
  const normalizedPhone = normalizeLeadMobileKey(params.rawPhone) || params.rawPhone.trim();
  const rolePart = params.staffRole?.trim() ? ` | Role: ${params.staffRole.trim()}` : '';
  return `[AUTO_ACTIVITY:${params.activityLabel}] Phone: ${normalizedPhone}${rolePart}`;
}

export function createAutoActivityPayload(params: {
  leadId: string;
  rawPhone: string;
  channel: LeadConnectChannel;
  staffRole?: string | null;
}): LogLeadCallInput {
  const activityLabel: AutoLeadActivityLabel =
    params.channel === 'call' ? 'Call Initiated' : 'WhatsApp Opened';

  return {
    lead_id: params.leadId,
    call_type: params.channel === 'call' ? 'Outbound Call' : 'WhatsApp Message',
    // Keep neutral non-answered DB outcome so automatic initiates never claim answered/completed calls.
    call_outcome: 'No Answer / Ringing',
    discussion_notes: formatAutoActivityNotes({
      activityLabel,
      rawPhone: params.rawPhone,
      staffRole: params.staffRole,
    }),
  };
}

export function parseLeadCallActivity(entry: LeadCallHistory): ParsedLeadActivity {
  const rawNotes = entry.discussion_notes?.trim() ?? '';
  const match = AUTO_ACTIVITY_REGEX.exec(rawNotes);

  if (!match) {
    return {
      isAutomatic: false,
      activityLabel: entry.call_type,
      displayOutcome: entry.call_outcome,
      phone: null,
      staffRole: null,
      cleanNotes: rawNotes || null,
    };
  }

  const label: AutoLeadActivityLabel =
    match[1].toLowerCase() === 'whatsapp opened' ? 'WhatsApp Opened' : 'Call Initiated';
  const detailsSegment = match[2] ?? '';

  const phoneMatch = /Phone:\s*([^|]+)/i.exec(detailsSegment);
  const roleMatch = /Role:\s*([^|]+)/i.exec(detailsSegment);

  return {
    isAutomatic: true,
    activityLabel: label,
    displayOutcome: 'Outcome unconfirmed',
    phone: phoneMatch?.[1]?.trim() || null,
    staffRole: roleMatch?.[1]?.trim() || null,
    cleanNotes: null,
  };
}
