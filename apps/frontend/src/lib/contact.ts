/**
 * Optional contact details for booking notifications. Checked here with the
 * same rules as on the server, so mistakes show up before sending.
 */

export interface Contact {
  email: string;
  phone: string;
}

export type ContactError = 'INVALID_EMAIL' | 'INVALID_PHONE';

const STORAGE_KEY = 'codibly.contact';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164 = /^\+[1-9]\d{7,14}$/;

/** "+48 600-700-800" and "0048 600 700 800" both become "+48600700800". */
export function normalizePhone(phone: string): string {
  return phone.replace(/[\s\-.()]/g, '').replace(/^00/, '+');
}

export function checkContact({ email, phone }: Contact): ContactError | null {
  const trimmedEmail = email.trim();
  if (trimmedEmail && (trimmedEmail.length > 254 || !EMAIL.test(trimmedEmail))) return 'INVALID_EMAIL';
  if (phone.trim() && !E164.test(normalizePhone(phone))) return 'INVALID_PHONE';
  return null;
}

/** The fields to send: empty ones are left out. */
export function contactFields({ email, phone }: Contact): { contactEmail?: string; contactPhone?: string } {
  return {
    ...(email.trim() ? { contactEmail: email.trim() } : {}),
    ...(phone.trim() ? { contactPhone: normalizePhone(phone) } : {}),
  };
}

/** Remembered only in this browser, and only when the user asks for it. */
export function loadContact(): Contact | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof stored !== 'object' || stored === null) return null;
    const { email, phone } = stored as Partial<Contact>;
    return { email: typeof email === 'string' ? email : '', phone: typeof phone === 'string' ? phone : '' };
  } catch {
    return null;
  }
}

export function saveContact(contact: Contact | null): void {
  try {
    if (contact && (contact.email.trim() || contact.phone.trim())) localStorage.setItem(STORAGE_KEY, JSON.stringify(contact));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be unavailable (private mode); remembering is only a convenience.
  }
}
