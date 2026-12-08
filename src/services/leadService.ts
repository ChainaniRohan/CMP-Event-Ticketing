import { APP_CONFIG } from '../lib/config';
import { invokeEdgeFunction } from '../lib/supabaseClient';
import type {
  CreateOrUpdateLeadInput,
  LeadCallHistory,
  LeadDuplicateMatches,
  LeadListResponse,
  LogLeadCallInput,
  PotentialCustomer,
} from '../types/leads';
import { validateLeadInput } from '../utils/validation';
import { AccessUnauthorizedError, authService, ROLE_PERMISSIONS } from './authService';
import { demoRepository } from './demoRepository';

function assertLeadAccess(): void {
  const actor = authService.getCurrentActor();
  if (!actor) {
    throw new AccessUnauthorizedError(
      'Staff sign-in required to access Potential Customers.',
      'UNAUTHORIZED'
    );
  }
  if (!ROLE_PERMISSIONS.canManageLeads(actor.role)) {
    throw new AccessUnauthorizedError(
      'Your role does not have permission to access Potential Customers.',
      'FORBIDDEN_ROLE'
    );
  }
}

export const leadService = {
  async listLeads(): Promise<LeadListResponse> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.listLeads();
    }
    assertLeadAccess();
    const res = await invokeEdgeFunction<LeadListResponse & { error?: string; code?: string }>(
      'manage-leads',
      { action: 'list' }
    );
    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unauthorized to view leads.',
        res.data?.code
      );
    }
    if (!res.ok) {
      throw new Error(res.data?.error || 'Failed to load potential customers.');
    }
    return res.data;
  },

  async getLeadDetails(leadId: string): Promise<{
    lead: PotentialCustomer;
    call_history: LeadCallHistory[];
    duplicate_matches: LeadDuplicateMatches;
  }> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.getLeadDetails(leadId);
    }
    assertLeadAccess();
    const res = await invokeEdgeFunction<{
      lead?: PotentialCustomer;
      call_history?: LeadCallHistory[];
      duplicate_matches?: LeadDuplicateMatches;
      error?: string;
      code?: string;
    }>('manage-leads', { action: 'get', lead_id: leadId });

    if (!res.ok || !res.data?.lead) {
      throw new Error(res.data?.error || 'Unable to load lead details.');
    }
    return {
      lead: res.data.lead,
      call_history: res.data.call_history ?? [],
      duplicate_matches: res.data.duplicate_matches ?? { other_leads: [], existing_bookings: [] },
    };
  },

  async checkDuplicates(
    mobileNumber: string,
    excludeLeadId?: string | null,
    options?: { throwOnError?: boolean }
  ): Promise<LeadDuplicateMatches> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.checkLeadDuplicates(mobileNumber, excludeLeadId);
    }
    assertLeadAccess();
    const res = await invokeEdgeFunction<LeadDuplicateMatches & { error?: string }>(
      'manage-leads',
      {
        action: 'check_duplicate',
        mobile_number: mobileNumber,
        exclude_lead_id: excludeLeadId ?? null,
      }
    );
    if (!res.ok) {
      if (options?.throwOnError) {
        throw new Error(res.data?.error || 'Unable to verify duplicate phone numbers.');
      }
      return { other_leads: [], existing_bookings: [] };
    }
    return {
      other_leads: res.data?.other_leads ?? [],
      existing_bookings: res.data?.existing_bookings ?? [],
    };
  },

  async createLead(
    input: CreateOrUpdateLeadInput
  ): Promise<{ lead: PotentialCustomer; duplicate_matches: LeadDuplicateMatches }> {
    const errors = validateLeadInput(input);
    const first = Object.values(errors)[0];
    if (first) throw new Error(first);

    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.createLead(input);
    }
    assertLeadAccess();
    const res = await invokeEdgeFunction<{
      lead?: PotentialCustomer;
      duplicate_matches?: LeadDuplicateMatches;
      error?: string;
      code?: string;
    }>('manage-leads', {
      action: 'create',
      ...input,
    });
    if (!res.ok || !res.data?.lead) {
      throw new Error(res.data?.error || 'Unable to create lead.');
    }
    return {
      lead: res.data.lead,
      duplicate_matches: res.data.duplicate_matches ?? { other_leads: [], existing_bookings: [] },
    };
  },

  async updateLead(
    input: CreateOrUpdateLeadInput & { id: string }
  ): Promise<{ lead: PotentialCustomer; duplicate_matches: LeadDuplicateMatches }> {
    const errors = validateLeadInput(input);
    const first = Object.values(errors)[0];
    if (first) throw new Error(first);

    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.updateLead(input);
    }
    assertLeadAccess();
    const res = await invokeEdgeFunction<{
      lead?: PotentialCustomer;
      duplicate_matches?: LeadDuplicateMatches;
      error?: string;
      code?: string;
    }>('manage-leads', {
      action: 'update',
      ...input,
    });
    if (!res.ok || !res.data?.lead) {
      throw new Error(res.data?.error || 'Unable to update lead.');
    }
    return {
      lead: res.data.lead,
      duplicate_matches: res.data.duplicate_matches ?? { other_leads: [], existing_bookings: [] },
    };
  },

  async logCallInteraction(
    input: LogLeadCallInput
  ): Promise<{ call_entry: LeadCallHistory; lead: PotentialCustomer }> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.logLeadCall(input);
    }
    assertLeadAccess();
    const res = await invokeEdgeFunction<{
      call_entry?: LeadCallHistory;
      lead?: PotentialCustomer;
      error?: string;
    }>('manage-leads', {
      action: 'log_call',
      ...input,
    });
    if (!res.ok || !res.data?.call_entry || !res.data?.lead) {
      throw new Error(res.data?.error || 'Unable to record call interaction.');
    }
    return {
      call_entry: res.data.call_entry,
      lead: res.data.lead,
    };
  },
};
