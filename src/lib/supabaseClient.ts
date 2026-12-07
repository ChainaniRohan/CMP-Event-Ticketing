import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { APP_CONFIG } from './config';

let clientInstance: SupabaseClient | null = null;

/**
 * Returns the singleton Supabase browser client when VITE_SUPABASE_URL and
 * VITE_SUPABASE_PUBLISHABLE_KEY are configured. Returns null in Demo Mode.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!APP_CONFIG.isSupabaseConfigured) {
    return null;
  }

  if (!clientInstance) {
    clientInstance = createClient(APP_CONFIG.supabaseUrl, APP_CONFIG.supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }

  return clientInstance;
}

export const supabase = getSupabaseClient();

export interface EdgeFunctionResponse<T> {
  ok: boolean;
  status: number;
  data: T;
}

const SHARED_SESSION_STORAGE_KEY = 'cmp_staff_shared_session_v1';

function readStoredStaffSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.localStorage?.getItem(SHARED_SESSION_STORAGE_KEY) ||
      window.sessionStorage?.getItem(SHARED_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string; expiresAt?: string | null };
    if (!parsed?.token) return null;
    if (parsed.expiresAt && new Date(parsed.expiresAt).getTime() <= Date.now()) {
      return null;
    }
    return parsed.token;
  } catch {
    return null;
  }
}

/**
 * Calls a Supabase Edge Function with the publishable key, active Supabase Auth
 * user JWT (if signed in), or short-lived shared staff session token.
 */
export async function invokeEdgeFunction<T>(
  functionName: string,
  payload: Record<string, unknown>,
  staffSessionToken?: string | null
): Promise<EdgeFunctionResponse<T>> {
  if (!APP_CONFIG.isSupabaseConfigured) {
    throw new Error('Supabase is not configured. Cannot call Edge Function in Demo Mode.');
  }

  const baseUrl = APP_CONFIG.supabaseUrl.replace(/\/+$/, '');
  const endpoint = `${baseUrl}/functions/v1/${functionName}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: APP_CONFIG.supabasePublishableKey,
    Authorization: `Bearer ${APP_CONFIG.supabasePublishableKey}`,
  };

  if (clientInstance) {
    const { data } = await clientInstance.auth.getSession();
    const userJwt = data?.session?.access_token;
    if (userJwt) {
      headers['x-user-jwt'] = userJwt;
    }
  }

  if (!headers['x-user-jwt'] && functionName !== 'verify-access') {
    const token = staffSessionToken || readStoredStaffSessionToken();
    if (token) {
      headers['x-staff-session'] = token;
    }
  } else if (functionName === 'verify-access' && staffSessionToken) {
    headers['x-staff-session'] = staffSessionToken;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  let data: unknown = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => null);
  } else {
    const text = await response.text().catch(() => '');
    data = text ? { message: text } : null;
  }

  return {
    ok: response.ok,
    status: response.status,
    data: data as T,
  };
}
