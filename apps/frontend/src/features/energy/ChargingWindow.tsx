import { useState, type FormEvent } from 'react';
import { ApiError, api } from '../../api/client';
import type { ChargingWindowResponse, ForecastResponse } from '../../api/types';
import { ErrorMessage, StaleNotice } from '../../components/feedback';
import { useI18n } from '../../i18n/i18n';
import type { MessageKey } from '../../i18n/messages';
import { dateKeyToDate } from '../../lib/fuels';
import { ForecastChart } from './ForecastChart';

const CHARGING_HOURS = [1, 2, 3, 4, 5, 6] as const;

export interface ReservationDraft {
  startsAt: string;
  hours: number;
}

interface Props {
  forecast?: ForecastResponse;
  /** UK dates of the forecast days (today, tomorrow, day after), offered as search limits. */
  days?: string[];
  onReserve: (draft: ReservationDraft) => void;
}

export function ChargingWindow({ forecast, days = [], onReserve }: Props) {
  const { t, formatDateTime, formatTime, formatPercent, formatShortDay } = useI18n();
  const [hours, setHours] = useState(3);
  /** '' = the next 48 hours, otherwise a UK date. */
  const [day, setDay] = useState('');
  const [result, setResult] = useState<ChargingWindowResponse>();
  const [error, setError] = useState<unknown>();
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    try {
      setResult(await api.getChargingWindow(hours, day || undefined));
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
        <fieldset className="segmented">
          <legend>{t('window.when')}</legend>
          {['', ...days].map((option, index) => (
            <label key={option || 'next48'} className={option === day ? 'is-selected' : undefined}>
              <input type="radio" name="day" value={option} checked={option === day} onChange={() => setDay(option)} />
              {option === '' ? (
                t('window.next48')
              ) : (
                <span title={formatShortDay(dateKeyToDate(option))}>{t(`energy.day.${index - 1}` as MessageKey)}</span>
              )}
            </label>
          ))}
        </fieldset>
        <button type="submit" className="button button-primary" disabled={pending}>
          {pending ? t('common.loading') : t('window.submit')}
        </button>
      </form>

      {error !== undefined && (
        <ErrorMessage
          error={error}
          message={
            // A day can simply be too short for the window (e.g. 6 h asked at 21:00 for today).
            error instanceof ApiError && error.code === 'INSUFFICIENT_FORECAST_DATA' && day
              ? t('window.noWindowInDay', { hours })
              : undefined
          }
        />
      )}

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
