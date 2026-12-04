import { ApiError } from '../api/client';
import { useI18n } from '../i18n/i18n';
import { errorMessage } from '../lib/errors';

export function Loading({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {label ?? t('common.loading')}
    </div>
  );
}

/**
 * Placeholder in the shape of the content that is loading (cards or list rows),
 * so the page looks alive and does not jump when the data arrives.
 */
export function Skeleton({ variant, count = 3 }: { variant: 'row' | 'card' | 'tile'; count?: number }) {
  const { t } = useI18n();
  return (
    <div className={`skeleton-group skeleton-${variant}s`} role="status" aria-busy="true" aria-live="polite">
      <span className="visually-hidden">{t('common.loading')}</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`skeleton skeleton-${variant}`} aria-hidden="true" style={{ animationDelay: `${i * 120}ms` }}>
          <span className="skeleton-line skeleton-line-short" />
          <span className="skeleton-line" />
          {variant !== 'row' && <span className="skeleton-line skeleton-line-bar" />}
        </div>
      ))}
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
