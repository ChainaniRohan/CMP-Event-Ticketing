import { normalizeLeadMobileKey } from '../utils/validation';

export interface NativeContactResult {
  name?: string[];
  tel?: string[];
}

interface ContactsManagerLike {
  select: (
    properties: Array<'name' | 'tel'>,
    options?: { multiple?: boolean }
  ) => Promise<NativeContactResult[]>;
}

declare global {
  interface Navigator {
    contacts?: ContactsManagerLike;
  }
}

export type ContactPickOutcome =
  | { status: 'selected'; name: string; phone: string }
  | { status: 'multiple_phones'; name: string; phones: string[] }
  | { status: 'no_phone'; name: string; message: string }
  | { status: 'cancelled' }
  | { status: 'denied'; message: string }
  | { status: 'unsupported'; message: string }
  | { status: 'error'; message: string };

export interface BulkPickedContact {
  id: string;
  rawName: string;
  name: string;
  phones: string[];
  rawPhones: string[];
  selectedPhone: string;
}

export type MultipleContactPickOutcome =
  | { status: 'selected'; contacts: BulkPickedContact[] }
  | { status: 'cancelled' }
  | { status: 'denied'; message: string }
  | { status: 'unsupported'; message: string }
  | { status: 'error'; message: string };

export const UNSUPPORTED_CONTACT_PICKER_MESSAGE =
  'Contact selection is not supported on this device. Please enter the number manually.';

/**
 * Checks whether the browser supports the native Web Contact Picker API
 * in the current context without reading any contacts.
 */
export function isContactPickerSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const contactsApi = navigator.contacts;
  return Boolean(contactsApi && typeof contactsApi.select === 'function');
}

/**
 * Normalizes a phone number selected from the device address book:
 * - Strips formatting characters (spaces, dashes, parentheses, dots).
 * - Converts Indian +91 / 91 / 0 prefixed 10-digit mobiles to 10-digit canonical format.
 * - Converts `00` international dial prefix to `+` without dropping country codes.
 * - Preserves international country codes (e.g., `+447911123456`, `+14155550199`).
 */
export function normalizePickedPhoneNumber(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[\s\-().]/g, '').trim();
  if (!cleaned) return '';

  const withPlusPrefix =
    cleaned.startsWith('00') && cleaned.length >= 10
      ? `+${cleaned.slice(2)}`
      : cleaned;

  return normalizeLeadMobileKey(withPlusPrefix);
}

function extractPrimaryName(chosen: NativeContactResult): string {
  return Array.isArray(chosen.name)
    ? chosen.name.find((n) => typeof n === 'string' && n.trim())?.trim() ?? ''
    : '';
}

function extractNormalizedPhones(chosen: NativeContactResult): {
  phones: string[];
  rawPhones: string[];
} {
  const rawTels = Array.isArray(chosen.tel) ? chosen.tel : [];
  const rawPhones: string[] = [];
  const normalizedPhones: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawTels) {
    if (typeof raw !== 'string') continue;
    const trimmedRaw = raw.trim();
    if (trimmedRaw) {
      rawPhones.push(trimmedRaw);
    }
    const norm = normalizePickedPhoneNumber(raw);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      normalizedPhones.push(norm);
    }
  }

  return { phones: normalizedPhones, rawPhones };
}

function classifyContactPickerError(
  err: unknown
): { status: 'cancelled' } | { status: 'denied'; message: string } | { status: 'error'; message: string } {
  const errName = err instanceof Error ? err.name : '';
  const errMsg = err instanceof Error ? err.message : '';

  if (errName === 'AbortError') {
    return { status: 'cancelled' };
  }

  if (
    errName === 'NotAllowedError' ||
    errName === 'SecurityError' ||
    /permission|denied|gesture/i.test(errMsg)
  ) {
    return {
      status: 'denied',
      message:
        'Contact permission was denied. Please allow contacts access or enter the number manually.',
    };
  }

  return {
    status: 'error',
    message: 'Unable to load contact from device. Please enter the number manually.',
  };
}

/**
 * Opens the native OS contact picker requesting strictly `name` and `tel`
 * for a single user-selected contact. Never reads or caches the full address book.
 */
export async function pickDeviceContact(): Promise<ContactPickOutcome> {
  if (!isContactPickerSupported() || !navigator.contacts) {
    return {
      status: 'unsupported',
      message: UNSUPPORTED_CONTACT_PICKER_MESSAGE,
    };
  }

  try {
    const results = await navigator.contacts.select(['name', 'tel'], {
      multiple: false,
    });

    if (!Array.isArray(results) || results.length === 0) {
      return { status: 'cancelled' };
    }

    const chosen = results[0] ?? {};
    const name = extractPrimaryName(chosen);
    const { phones: normalizedPhones } = extractNormalizedPhones(chosen);

    if (normalizedPhones.length === 0) {
      return {
        status: 'no_phone',
        name,
        message:
          'The selected contact has no saved phone number. Please enter the number manually.',
      };
    }

    if (normalizedPhones.length > 1) {
      return {
        status: 'multiple_phones',
        name,
        phones: normalizedPhones,
      };
    }

    return {
      status: 'selected',
      name,
      phone: normalizedPhones[0],
    };
  } catch (err) {
    return classifyContactPickerError(err);
  }
}

/**
 * Opens the native OS contact picker requesting strictly `name` and `tel`
 * for bulk selection (`multiple: true`). Never reads or stores contacts automatically.
 */
export async function pickMultipleDeviceContacts(): Promise<MultipleContactPickOutcome> {
  if (!isContactPickerSupported() || !navigator.contacts) {
    return {
      status: 'unsupported',
      message: UNSUPPORTED_CONTACT_PICKER_MESSAGE,
    };
  }

  try {
    const results = await navigator.contacts.select(['name', 'tel'], {
      multiple: true,
    });

    if (!Array.isArray(results) || results.length === 0) {
      return { status: 'cancelled' };
    }

    const contacts: BulkPickedContact[] = results.map((chosen, index) => {
      const safeChosen = chosen ?? {};
      const rawName = extractPrimaryName(safeChosen);
      const { phones, rawPhones } = extractNormalizedPhones(safeChosen);
      const selectedPhone = phones[0] ?? rawPhones[0] ?? '';

      return {
        id: `bulk-contact-${index + 1}-${Math.random().toString(36).slice(2, 7)}`,
        rawName,
        name: rawName,
        phones,
        rawPhones,
        selectedPhone,
      };
    });

    return {
      status: 'selected',
      contacts,
    };
  } catch (err) {
    return classifyContactPickerError(err);
  }
}
