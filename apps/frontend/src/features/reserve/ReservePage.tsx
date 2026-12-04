import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, api } from '../../api/client';
import type { Reservation, TimeRange } from '../../api/types';
import { ErrorMessage, Loading } from '../../components/feedback';
import { useI18n } from '../../i18n/i18n';
import type { MessageKey } from '../../i18n/messages';
import { checkDraft, MAX_DAYS_AHEAD, RESERVATION_HOURS, type DraftError } from '../../lib/reservation-rules';
import { addDays, addHours, ceilToMinutes, fromDateTimeLocal, HOUR_MS, startOfWeek, toDateTimeLocal } from '../../lib/time';
import { useAsync } from '../../lib/use-async';
import type { ReservationDraft } from '../energy/ChargingWindow';
import { ChargerPicker } from './ChargerPicker';
import { WeekCalendar, type CalendarBlock } from './WeekCalendar';

interface Props {
  /** Pre-filled from the charging window recommendation. */
  draft?: ReservationDraft;
  onShowReservations: () => void;
}

function conflictsOf(error: unknown): TimeRange[] {
  if (!(error instanceof ApiError) || error.code !== 'SLOT_TAKEN') return [];
  const details = error.details as { conflicts?: TimeRange[] } | undefined;
  return details?.conflicts ?? [];
}

export function ReservePage({ draft, onShowReservations }: Props) {
  const i18n = useI18n();
  const { t, formatDateTime, formatTime } = i18n;
  const [now, setNow] = useState(() => new Date());
  const chargers = useAsync(() => api.getChargers(), []);
  const [chargerId, setChargerId] = useState<string>();
  const [startValue, setStartValue] = useState(() =>
    toDateTimeLocal(draft ? new Date(draft.startsAt) : ceilToMinutes(new Date(Date.now() + HOUR_MS), 60)),
  );
  const [hours, setHours] = useState(draft?.hours ?? 2);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(draft ? new Date(draft.startsAt) : new Date()));
  const [clientError, setClientError] = useState<DraftError | 'CHARGER_REQUIRED' | null>(null);
  const [submitError, setSubmitError] = useState<unknown>();
  const [booked, setBooked] = useState<Reservation>();
  const [submitting, setSubmitting] = useState(false);
  const [refresh, setRefresh] = useState(0);

  // Keep "now" fresh so past hours grey out while the page is open.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const selectedId = chargerId ?? chargers.data?.[0]?.id;
  const charger = chargers.data?.find((c) => c.id === selectedId);
  const weekEnd = addDays(weekStart, 7);

  const occupancy = useAsync(
    () => (selectedId ? api.getOccupancy(selectedId, weekStart, weekEnd) : Promise.resolve(undefined)),
    [selectedId, weekStart.getTime(), refresh],
  );
  const mine = useAsync(() => api.getMyReservations(), [refresh]);

  const start = fromDateTimeLocal(startValue);
  const end = start ? addHours(start, hours) : null;

  // Occupancy does not disclose owners; the client's own bookings are recognised by their time range.
  const own = (mine.data ?? []).filter((r) => r.status === 'ACTIVE' && r.charger.id === selectedId);
  const isMine = (range: TimeRange) => own.some((r) => r.startsAt === range.startsAt && r.endsAt === range.endsAt);
  const blocks: CalendarBlock[] = (occupancy.data?.reserved ?? []).map((range) => ({
    ...range,
    kind: isMine(range) ? 'mine' : 'booked',
  }));
  if (start && end) blocks.push({ startsAt: start.toISOString(), endsAt: end.toISOString(), kind: 'selection' });

  const thisWeek = startOfWeek(now);
  const lastWeek = startOfWeek(addDays(now, MAX_DAYS_AHEAD));

  function resetFeedback() {
    setClientError(null);
    setSubmitError(undefined);
    setBooked(undefined);
  }

  function pick(date: Date) {
    resetFeedback();
    setStartValue(toDateTimeLocal(date));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    resetFeedback();
    const current = new Date();
    setNow(current);
    if (!selectedId) return setClientError('CHARGER_REQUIRED');
    const violation = checkDraft(start, hours, current);
    if (violation) return setClientError(violation);

    setSubmitting(true);
    try {
      setBooked(await api.createReservation({ chargerId: selectedId, startsAt: start!.toISOString(), hours }));
    } catch (error) {
      setSubmitError(error);
    } finally {
      setSubmitting(false);
      setRefresh((v) => v + 1);
    }
  }

  if (chargers.loading && !chargers.data) return <Loading />;
  if (chargers.error !== undefined) return <ErrorMessage error={chargers.error} onRetry={chargers.reload} />;

  const conflicts = conflictsOf(submitError);

  return (
    <section className="section" aria-labelledby="reserve-title">
      <h2 id="reserve-title">{t('reserve.title')}</h2>

      <ChargerPicker
        chargers={chargers.data ?? []}
        selectedId={selectedId}
        onSelect={(id) => {
          resetFeedback();
          setChargerId(id);
        }}
      />

      <h3 className="step-title">{t('reserve.chooseTime')}</h3>
      <div className="reserve-layout">
        <form className="card reserve-form" onSubmit={submit} noValidate>
          {draft && <p className="alert alert-info">{t('reserve.prefilled')}</p>}
          <label className="field">
            <span>{t('reserve.start')}</span>
            <input
              type="datetime-local"
              step={900}
              min={toDateTimeLocal(ceilToMinutes(now, 15))}
              value={startValue}
              onChange={(e) => {
                resetFeedback();
                setStartValue(e.target.value);
                const picked = fromDateTimeLocal(e.target.value);
                if (picked) setWeekStart(startOfWeek(picked));
              }}
              required
            />
          </label>
          <label className="field">
            <span>{t('reserve.duration')}</span>
            <select
              value={hours}
              onChange={(e) => {
                resetFeedback();
                setHours(Number(e.target.value));
              }}
            >
              {RESERVATION_HOURS.map((h) => (
                <option key={h} value={h}>
                  {t('common.hours', { count: h })}
                </option>
              ))}
            </select>
          </label>
          {end && <p className="muted">{t('reserve.ends', { end: formatDateTime(end) })}</p>}
          <p className="note">{t('reserve.rules')}</p>

          {clientError && (
            <div className="alert alert-error" role="alert">
              {t(`errors.${clientError}` as MessageKey)}
            </div>
          )}
          {submitError !== undefined && (
            <div role="alert">
              <ErrorMessage error={submitError} />
              {conflicts.length > 0 && (
                <div className="conflicts">
                  <span>{t('reserve.conflicts')}</span>
                  <ul>
                    {conflicts.map((c) => (
                      <li key={c.startsAt}>
                        {formatDateTime(c.startsAt)} – {formatTime(c.endsAt)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          {booked && (
            <div className="alert alert-success" role="status">
              <span>
                {t('reserve.success', {
                  charger: `${booked.charger.code} ${booked.charger.name}`,
                  start: formatDateTime(booked.startsAt),
                  end: formatTime(booked.endsAt),
                })}
              </span>
              <button type="button" className="button button-small" onClick={onShowReservations}>
                {t('nav.reservations')} →
              </button>
            </div>
          )}

          <button type="submit" className="button button-primary" disabled={submitting || !selectedId}>
            {submitting ? t('reserve.submitting') : t('reserve.submit')}
          </button>
        </form>

        <div className="card">
          {occupancy.error !== undefined && <ErrorMessage error={occupancy.error} onRetry={occupancy.reload} />}
          <WeekCalendar
            title={t('calendar.title', { charger: charger ? `${charger.code} ${charger.name}` : '' })}
            weekStart={weekStart}
            blocks={blocks}
            now={now}
            canGoBack={weekStart > thisWeek}
            canGoForward={weekStart < lastWeek}
            onWeekChange={(weeks) => setWeekStart((w) => addDays(w, weeks * 7))}
            onToday={() => setWeekStart(thisWeek)}
            onPick={pick}
            focusHour={start?.getHours()}
          />
          <p className="note">{t('common.timezoneNote', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone })}</p>
        </div>
      </div>
    </section>
  );
}
