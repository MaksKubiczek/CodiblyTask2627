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

export function ErrorMessage({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const i18n = useI18n();
  return (
    <div className="alert alert-error" role="alert">
      <span>{errorMessage(error, i18n)}</span>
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
