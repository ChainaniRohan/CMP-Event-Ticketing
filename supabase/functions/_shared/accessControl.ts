export type StaffRole = 'front_office' | 'gate_scanner';

function constantTimeEquals(a: string, b: string): boolean {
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

export function verifyRoleAccessCode(
  role: StaffRole,
  providedCode: string | null | undefined
): { ok: true } | { ok: false; status: number; code: string; message: string } {
  const envVarName =
    role === 'front_office' ? 'FRONT_OFFICE_ACCESS_CODE' : 'GATE_SCANNER_ACCESS_CODE';
  const expectedCode = Deno.env.get(envVarName)?.trim();

  if (!expectedCode) {
    return {
      ok: false,
      status: 500,
      code: 'ACCESS_CODE_NOT_CONFIGURED',
      message: `Server security configuration incomplete: ${envVarName} is not set.`,
    };
  }

  const candidate = (providedCode ?? '').trim();
  if (!candidate) {
    return {
      ok: false,
      status: 401,
      code: 'ACCESS_CODE_REQUIRED',
      message: 'Staff access code is required.',
    };
  }

  if (!constantTimeEquals(candidate, expectedCode)) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_ACCESS_CODE',
      message: 'Invalid staff access code.',
    };
  }

  return { ok: true };
}
