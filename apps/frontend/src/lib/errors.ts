import { ApiError } from '../api/client';
import type { I18n } from '../i18n/i18n';

/** A translated, user-facing message for any error thrown by the API client. */
export function errorMessage(error: unknown, i18n: I18n): string {
  if (error instanceof ApiError) {
    const key = `errors.${error.code}`;
    if (i18n.has(key)) return i18n.t(key, { message: error.message, ...numericDetails(error.details) });
    return error.message;
  }
  return i18n.t('errors.UNKNOWN_ERROR');
}

/** Numbers from the error details (e.g. a limit or seconds to wait), usable in the translated text. */
function numericDetails(details: unknown): Record<string, number> {
  if (typeof details !== 'object' || details === null) return {};
  return Object.fromEntries(Object.entries(details).filter((entry): entry is [string, number] => typeof entry[1] === 'number'));
}
