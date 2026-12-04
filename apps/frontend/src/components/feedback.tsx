import { useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { useI18n } from '../i18n/i18n';
import { errorMessage } from '../lib/errors';

/**
 * Placeholder in the shape of the content that is loading (cards or list rows),
 * so the page looks alive and does not jump when the data arrives.
 */
/** After this long, loading is explained (most likely the free-tier server is waking up). */
export const SLOW_LOADING_MS = 5000;

function useSlow(): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_LOADING_MS);
    return () => clearTimeout(timer);
  }, []);
  return slow;
}

export function Skeleton({ variant, count = 3 }: { variant: 'row' | 'card' | 'tile'; count?: number }) {
  const { t } = useI18n();
  const slow = useSlow();
  return (
    <div className="skeleton-wrapper" role="status" aria-busy="true" aria-live="polite">
      {slow ? <p className="note slow-hint">{t('common.wakingUp')}</p> : <span className="visually-hidden">{t('common.loading')}</span>}
      <div className={`skeleton-group skeleton-${variant}s`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`skeleton skeleton-${variant}`} aria-hidden="true" style={{ animationDelay: `${i * 120}ms` }}>
          <span className="skeleton-line skeleton-line-short" />
          <span className="skeleton-line" />
          {variant !== 'row' && <span className="skeleton-line skeleton-line-bar" />}
        </div>
      ))}
      </div>
    </div>
  );
}

export function ErrorMessage({ error, onRetry, message }: { error: unknown; onRetry?: () => void; message?: string }) {
  const i18n = useI18n();
  // The reference helps to find an unexpected server error in the logs.
  const reference = error instanceof ApiError && error.status >= 500 ? error.requestId : undefined;
  return (
    <div className="alert alert-error" role="alert">
      <span>
        {message ?? errorMessage(error, i18n)}
        {reference && <small className="error-reference">{i18n.t('common.errorReference', { id: reference })}</small>}
      </span>
      {onRetry && (
        <button type="button" className="button button-small" onClick={onRetry}>
          {i18n.t('common.retry')}
        </button>
      )}
    </div>
  );
}

export function StaleNotice({ stale, fetchedAt }: { stale: boolean; fetchedAt: string }) {
  const { t, formatDateTime } = useI18n();
  if (!stale) return null;
  return (
    <div className="alert alert-warning" role="status">
      {t('common.staleData', { time: formatDateTime(fetchedAt) })}
    </div>
  );
}
