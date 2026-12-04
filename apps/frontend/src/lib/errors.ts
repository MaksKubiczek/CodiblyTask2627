import { ApiError } from '../api/client';
import type { I18n } from '../i18n/i18n';

/** A translated, user-facing message for any error thrown by the API client. */
export function errorMessage(error: unknown, i18n: I18n): string {
  if (error instanceof ApiError) {
    const key = `errors.${error.code}`;
    if (i18n.has(key)) return i18n.t(key, { message: error.message });
    return error.message;
  }
  return i18n.t('errors.UNKNOWN_ERROR');
}
