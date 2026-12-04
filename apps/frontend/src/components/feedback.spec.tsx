import { act, render, screen } from '@testing-library/react';
import { I18nProvider } from '../i18n/I18nProvider';
import { Skeleton, SLOW_LOADING_MS } from './feedback';

describe('Skeleton', () => {
  it('explains a long wait (the free-tier server waking up)', () => {
    vi.useFakeTimers();
    try {
      render(
        <I18nProvider initialLocale="en">
          <Skeleton variant="row" />
        </I18nProvider>,
      );
      expect(screen.queryByText(/The server is waking up/)).not.toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(SLOW_LOADING_MS);
      });
      expect(screen.getByText(/The server is waking up/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
