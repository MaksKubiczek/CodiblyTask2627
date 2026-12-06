/**
 * Optional email for booking notifications. Checked here with the same rule
 * as on the server, so a mistake shows up before sending. (The API also takes
 * a phone number, but no SMS provider is connected, so the form does not ask.)
 */

export interface Contact {
  email: string;
}

export type ContactError = 'INVALID_EMAIL';

const STORAGE_KEY = 'codibly.contact';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function checkContact({ email }: Contact): ContactError | null {
  const trimmed = email.trim();
  if (trimmed && (trimmed.length > 254 || !EMAIL.test(trimmed))) return 'INVALID_EMAIL';
  return null;
}

/** The fields to send: an empty email is left out. */
export function contactFields({ email }: Contact): { contactEmail?: string } {
  return email.trim() ? { contactEmail: email.trim() } : {};
}

/** Remembered only in this browser, and only when the user asks for it. */
export function loadContact(): Contact | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof stored !== 'object' || stored === null) return null;
    // A phone number remembered by an earlier version is dropped.
    const { email } = stored as Partial<Contact>;
    return typeof email === 'string' && email.trim() ? { email } : null;
  } catch {
    return null;
  }
}

export function saveContact(contact: Contact | null): void {
  try {
    if (contact?.email.trim()) localStorage.setItem(STORAGE_KEY, JSON.stringify({ email: contact.email }));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be unavailable (private mode); remembering is only a convenience.
  }
}
