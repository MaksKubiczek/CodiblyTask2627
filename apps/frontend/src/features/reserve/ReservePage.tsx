import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../../api/client';
import type { AvailabilityResponse, Charger, Reservation, TimeRange } from '../../api/types';
import { ErrorMessage, Skeleton } from '../../components/feedback';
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

/** A charger that can be booked: chosen by the user if possible, otherwise the first available one. */
function bookableCharger(chargers: Charger[] | undefined, chosenId: string | undefined): string | undefined {
  const chosen = chargers?.find((c) => c.id === chosenId && c.status === 'AVAILABLE');
  return chosen?.id ?? chargers?.find((c) => c.status === 'AVAILABLE')?.id;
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
  const [alternatives, setAlternatives] = useState<AvailabilityResponse['chargers']>();
  // One key per booking attempt: a double click or a repeated submit of the same form
  // reuses it, so the server creates the reservation only once. Any change of the form
  // (charger, start, duration) or a successful booking starts a new attempt.
  const idempotencyKey = useRef(crypto.randomUUID());
  // Guards against a second submit before React has re-rendered the disabled button.
  const inFlight = useRef(false);

  // Keep "now" fresh so past hours grey out while the page is open.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const selectedId = bookableCharger(chargers.data, chargerId);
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
    setAlternatives(undefined);
  }

  /** The form changed: the next submit is a new booking with a new idempotency key. */
  function startNewAttempt() {
    resetFeedback();
    idempotencyKey.current = crypto.randomUUID();
  }

  /** After "slot taken" or "charger unavailable": which other chargers are free at that time. */
  async function loadAlternatives(startsAt: string, forHours: number, excludeId: string) {
    try {
      const availability = await api.getAvailability(startsAt, forHours);
      setAlternatives(availability.chargers.filter((c) => c.available && c.chargerId !== excludeId));
    } catch {
      // Suggestions are a convenience; the error message itself is already shown.
    }
  }

  function pick(date: Date) {
    startNewAttempt();
    setStartValue(toDateTimeLocal(date));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    resetFeedback();
    const current = new Date();
    setNow(current);
    if (!selectedId) return setClientError('CHARGER_REQUIRED');
    const violation = checkDraft(start, hours, current);
    if (violation) return setClientError(violation);

    inFlight.current = true;
    setSubmitting(true);
    const startsAt = start!.toISOString();
    try {
      setBooked(await api.createReservation({ chargerId: selectedId, startsAt, hours }, idempotencyKey.current));
      idempotencyKey.current = crypto.randomUUID();
    } catch (error) {
      setSubmitError(error);
      if (error instanceof ApiError && (error.code === 'SLOT_TAKEN' || error.code === 'CHARGER_UNAVAILABLE')) {
        void loadAlternatives(startsAt, hours, selectedId);
      }
      if (error instanceof ApiError && error.code === 'CHARGER_UNAVAILABLE') chargers.reload();
    } finally {
      inFlight.current = false;
      setSubmitting(false);
      setRefresh((v) => v + 1);
    }
  }

  if (chargers.error !== undefined) return <ErrorMessage error={chargers.error} onRetry={chargers.reload} />;

  const conflicts = conflictsOf(submitError);

  return (
    <section className="section" aria-labelledby="reserve-title">
      <h2 id="reserve-title">{t('reserve.title')}</h2>

      {chargers.data ? (
        <ChargerPicker
          chargers={chargers.data}
          selectedId={selectedId}
          onSelect={(id) => {
            startNewAttempt();
            setChargerId(id);
          }}
        />
      ) : (
        <Skeleton variant="card" count={5} />
      )}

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
                startNewAttempt();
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
                startNewAttempt();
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
              {alternatives && (
                <div className="alternatives">
                  {alternatives.length === 0 ? (
                    <span>{t('reserve.noAlternatives')}</span>
                  ) : (
                    <>
                      <span>{t('reserve.alternatives')}</span>
                      {alternatives.map((alternative) => (
                        <button
                          key={alternative.chargerId}
                          type="button"
                          className="button button-small"
                          onClick={() => {
                            startNewAttempt();
                            setChargerId(alternative.chargerId);
                          }}
                        >
                          {alternative.code}
                        </button>
                      ))}
                    </>
                  )}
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
