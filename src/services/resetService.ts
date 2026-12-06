import { APP_CONFIG } from '../lib/config';
import { invokeEdgeFunction } from '../lib/supabaseClient';
import type { ResetDataPreview, ResetExecutionResult } from '../types/reset';
import { AccessUnauthorizedError, authService } from './authService';
import { demoRepository } from './demoRepository';

function assertAdminRole(): void {
  const actor = authService.getCurrentActor();
  if (!actor) {
    throw new AccessUnauthorizedError(
      'Admin sign-in required to access Reset Event Data.',
      'UNAUTHORIZED'
    );
  }
  if (actor.role !== 'admin') {
    throw new AccessUnauthorizedError(
      'Only an active Admin account may reset event data.',
      'FORBIDDEN_ROLE'
    );
  }
}

export const resetService = {
  async getResetPreview(): Promise<ResetDataPreview> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.getResetPreview();
    }
    assertAdminRole();
    const res = await invokeEdgeFunction<{ preview?: ResetDataPreview; error?: string; code?: string }>(
      'reset-event-data',
      { action: 'preview' }
    );
    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Unauthorized for Reset Event Data.',
        res.data?.code
      );
    }
    if (!res.ok || !res.data?.preview) {
      throw new Error(res.data?.error || 'Unable to inspect live reset preview.');
    }
    return res.data.preview;
  },

  async exportPreResetBackup(): Promise<Record<string, unknown>> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.exportPreResetBackup();
    }
    assertAdminRole();
    const res = await invokeEdgeFunction<Record<string, unknown> & { error?: string; code?: string }>(
      'reset-event-data',
      { action: 'backup_export' }
    );
    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        (res.data?.error as string) || 'Unauthorized to export backup.',
        res.data?.code as string | undefined
      );
    }
    if (!res.ok) {
      throw new Error((res.data?.error as string) || 'Failed to export backup data.');
    }
    return res.data;
  },

  async executeReset(input: {
    approved_qa_event_ids: string[];
    confirmation_phrase: string;
    confirmed: boolean;
    reauth_password?: string;
  }): Promise<ResetExecutionResult> {
    if (!APP_CONFIG.isSupabaseConfigured) {
      return demoRepository.executeReset(input);
    }
    assertAdminRole();
    const res = await invokeEdgeFunction<{
      result?: ResetExecutionResult;
      error?: string;
      code?: string;
    }>('reset-event-data', {
      action: 'execute',
      approved_qa_event_ids: input.approved_qa_event_ids,
      confirmation_phrase: input.confirmation_phrase,
      confirmed: input.confirmed,
      ...(input.reauth_password ? { reauth_password: input.reauth_password } : {}),
    });

    if (res.status === 401 || res.status === 403) {
      throw new AccessUnauthorizedError(
        res.data?.error || 'Authorization required to execute reset.',
        res.data?.code
      );
    }
    if (!res.ok || !res.data?.result) {
      throw new Error(res.data?.error || 'Reset operation failed.');
    }
    return res.data.result;
  },
};
