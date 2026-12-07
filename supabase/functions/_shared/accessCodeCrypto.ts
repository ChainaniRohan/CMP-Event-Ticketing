import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export type SharedAccessRole = 'front_office' | 'gate_scanner';

export interface SharedAccessCodeRecord {
  role: SharedAccessRole;
  code_salt: string;
  code_hash: string;
  code_version: number;
  is_enabled: boolean;
  code_expires_at: string | null;
  updated_at: string;
  updated_by: string | null;
  updated_by_name: string | null;
}

const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function constantTimeEquals(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  let mismatch = 0;
  for (let i = 0; i < bufA.length; i++) {
    mismatch |= bufA[i] ^ bufB[i];
  }
  return mismatch === 0;
}

export async function hashAccessCode(
  plainCode: string,
  saltHex?: string
): Promise<{ salt: string; hash: string }> {
  const saltBytes = saltHex
    ? hexToBytes(saltHex)
    : crypto.getRandomValues(new Uint8Array(16));
  const usedSaltHex = saltHex ?? bytesToHex(saltBytes);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(plainCode.trim()),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return {
    salt: usedSaltHex,
    hash: bytesToHex(new Uint8Array(derivedBits)),
  };
}

export async function verifyHashedAccessCode(
  candidate: string,
  saltHex: string,
  expectedHash: string
): Promise<boolean> {
  const trimmed = candidate.trim();
  if (!trimmed || !saltHex || !expectedHash) return false;
  const computed = await hashAccessCode(trimmed, saltHex);
  return constantTimeEquals(computed.hash, expectedHash);
}

export async function hashSessionToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token.trim())
  );
  return bytesToHex(new Uint8Array(digest));
}

export function generateOpaqueSessionToken(role: SharedAccessRole): string {
  const prefix = role === 'front_office' ? 'fo' : 'gs';
  const randomBytes = crypto.getRandomValues(new Uint8Array(32));
  return `${prefix}_${bytesToHex(randomBytes)}`;
}

/**
 * Loads the persisted salted-hash access code record for a role.
 * If none exists yet in Postgres, safely bootstraps it once from the configured
 * Deno Edge Function secret without storing plaintext anywhere in the database.
 */
export async function ensureAccessCodeRecord(
  supabase: SupabaseClient,
  role: SharedAccessRole
): Promise<SharedAccessCodeRecord | null> {
  const { data: existing, error: fetchErr } = await supabase
    .from('shared_access_codes')
    .select('*')
    .eq('role', role)
    .maybeSingle();

  if (!fetchErr && existing) {
    return existing as SharedAccessCodeRecord;
  }

  const envVarName =
    role === 'front_office' ? 'FRONT_OFFICE_ACCESS_CODE' : 'GATE_SCANNER_ACCESS_CODE';
  const envSecret = Deno.env.get(envVarName)?.trim();
  if (!envSecret) {
    return null;
  }

  const { salt, hash } = await hashAccessCode(envSecret);
  await supabase
    .from('shared_access_codes')
    .upsert(
      {
        role,
        code_salt: salt,
        code_hash: hash,
        code_version: 1,
        is_enabled: true,
        updated_at: new Date().toISOString(),
        updated_by_name: 'Environment Secret Bootstrap',
      },
      { onConflict: 'role', ignoreDuplicates: true }
    );

  const { data: hydrated } = await supabase
    .from('shared_access_codes')
    .select('*')
    .eq('role', role)
    .maybeSingle();

  return (hydrated as SharedAccessCodeRecord | null) ?? null;
}
