import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { I18nProvider } from '../i18n/I18nProvider';
import type { Locale } from '../i18n/i18n';

/** Renders inside the i18n provider (English unless stated) and returns a user-event instance. */
export function renderWithI18n(ui: ReactElement, locale: Locale = 'en') {
  return { user: userEvent.setup(), ...render(<I18nProvider initialLocale={locale}>{ui}</I18nProvider>) };
}
