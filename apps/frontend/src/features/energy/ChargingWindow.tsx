import { useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import type { ChargingWindowResponse, ForecastResponse } from '../../api/types';
import { ErrorMessage, StaleNotice } from '../../components/feedback';
import { useI18n } from '../../i18n/i18n';
import { ForecastChart } from './ForecastChart';

const CHARGING_HOURS = [1, 2, 3, 4, 5, 6] as const;

export interface ReservationDraft {
  startsAt: string;
  hours: number;
}

interface Props {
  forecast?: ForecastResponse;
  onReserve: (draft: ReservationDraft) => void;
}

export function ChargingWindow({ forecast, onReserve }: Props) {
  const { t, formatDateTime, formatTime, formatPercent } = useI18n();
  const [hours, setHours] = useState(3);
  const [result, setResult] = useState<ChargingWindowResponse>();
  const [error, setError] = useState<unknown>();
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    try {
      setResult(await api.getChargingWindow(hours));
    } catch (failure) {
      setResult(undefined);
      setError(failure);
    } finally {
      setPending(false);
    }
  }

  const sameDay = result && new Date(result.start).toDateString() === new Date(result.end).toDateString();

  return (
    <section className="section" aria-labelledby="window-title">
      <h2 id="window-title">{t('window.title')}</h2>
      <p className="muted">{t('window.subtitle')}</p>

      <form className="card window-form" onSubmit={submit}>
        <fieldset className="segmented">
          <legend>{t('window.duration')}</legend>
          {CHARGING_HOURS.map((h) => (
            <label key={h} className={h === hours ? 'is-selected' : undefined}>
              <input type="radio" name="hours" value={h} checked={h === hours} onChange={() => setHours(h)} />
              {t('common.hours', { count: h })}
            </label>
          ))}
        </fieldset>
        <button type="submit" className="button button-primary" disabled={pending}>
          {pending ? t('common.loading') : t('window.submit')}
        </button>
      </form>

      {error !== undefined && <ErrorMessage error={error} />}

      {result && (
        <div className="card result-card" aria-live="polite">
          <StaleNotice stale={result.stale} fetchedAt={result.dataFetchedAt} />
          <p className="result-time">
            {t('window.result', {
              start: formatDateTime(result.start),
              end: sameDay ? formatTime(result.end) : formatDateTime(result.end),
            })}
          </p>
          <p className="result-share">{t('window.resultShare', { share: formatPercent(result.cleanShare) })}</p>
          <button type="button" className="button" onClick={() => onReserve({ startsAt: result.start, hours: result.hours })}>
            {t('window.reserve')} →
          </button>
        </div>
      )}

      {forecast && (
        <div className="card">
          <ForecastChart intervals={forecast.intervals} highlight={result && { start: result.start, end: result.end }} />
          <p className="note">{t('common.timezoneNote', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone })}</p>
        </div>
      )}
    </section>
  );
}
