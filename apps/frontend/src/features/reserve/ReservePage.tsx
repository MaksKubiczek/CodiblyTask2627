import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../../api/client';
import type { AvailabilityResponse, Charger, Reservation, TimeRange } from '../../api/types';
import { ErrorMessage, Skeleton } from '../../components/feedback';
import { useI18n } from '../../i18n/i18n';
import type { MessageKey } from '../../i18n/messages';
import { checkContact, contactFields, loadContact, saveContact, type ContactError } from '../../lib/contact';
import { checkDraft, MAX_DAYS_AHEAD, RESERVATION_HOURS, type DraftError } from '../../lib/reservation-rules';
import { shareUrl, type ReserveParams } from '../../lib/route';
import {
  addDays,
  addHours,
  ceilToMinutes,
  fromDateTimeLocal,
  HOUR_MS,
  QUARTER_HOURS,
  startOfWeek,
  toDateTimeLocal,
} from '../../lib/time';
import { useAsync } from '../../lib/use-async';
import { ChargerPicker } from './ChargerPicker';
import { WeekCalendar, type CalendarBlock } from './WeekCalendar';

interface Props {
  /** Pre-filled values (from the charging window, a shared link or a reservation being changed). */
  params?: ReserveParams;
  /** Where the pre-filled values came from, for the hint above the form. */
  source?: 'window' | 'link';
  onShowReservations: () => void;
  /** Opens the booking page with other values (e.g. leaves the edit mode). */
  onNavigate?: (params: ReserveParams) => void;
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

const sameRange = (a: TimeRange, b: TimeRange) =>
  new Date(a.startsAt).getTime() === new Date(b.startsAt).getTime() &&
  new Date(a.endsAt).getTime() === new Date(b.endsAt).getTime();

export function ReservePage({ params = {}, source, onShowReservations, onNavigate }: Props) {
  const i18n = useI18n();
  const { t, formatDateTime, formatTime } = i18n;
  const [now, setNow] = useState(() => new Date());
  const chargers = useAsync(() => api.getChargers(), []);
  const [chargerId, setChargerId] = useState<string>();
  // Reservations start on a quarter hour, so a start from a link is moved to the next one.
  const initialStart = params.start ? ceilToMinutes(new Date(params.start), 15) : null;
  const [startValue, setStartValue] = useState(() =>
    toDateTimeLocal(initialStart ?? ceilToMinutes(new Date(Date.now() + HOUR_MS), 60)),
  );
  const [hours, setHours] = useState(params.hours ?? 2);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(initialStart ?? new Date()));
  const [contact, setContact] = useState(() => loadContact() ?? { email: '', phone: '' });
  const [remember, setRemember] = useState(() => loadContact() !== null);
  const [clientError, setClientError] = useState<DraftError | ContactError | 'CHARGER_REQUIRED' | null>(null);
  const [submitError, setSubmitError] = useState<unknown>();
  const [result, setResult] = useState<{ reservation: Reservation; kind: 'booked' | 'rescheduled' }>();
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [alternatives, setAlternatives] = useState<AvailabilityResponse['chargers']>();
  // One key per booking attempt: a double click or a repeated submit of the same form
  // reuses it, so the server creates the reservation only once. Any change of the form
  // (charger, start, duration, contact) or a successful booking starts a new attempt.
  const idempotencyKey = useRef(crypto.randomUUID());
  // Guards against a second submit before React has re-rendered the disabled button.
  const inFlight = useRef(false);

  // Keep "now" fresh so past hours grey out while the page is open.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  const mine = useAsync(() => api.getMyReservations(), [refresh]);
  // Edit mode: the reservation being changed. Until the list arrives the form already shows the
  // values from the link; if it turns out not to be changeable, the page offers a new booking.
  const editing = params.edit ? mine.data?.find((r) => r.id === params.edit) : undefined;
  const editMode = params.edit !== undefined && (mine.data === undefined || editing?.state === 'UPCOMING');
  const notEditable = params.edit !== undefined && !editMode;

  const linkedId = chargers.data?.find((c) => c.code === params.charger)?.id;
  const selectedId = bookableCharger(chargers.data, chargerId ?? linkedId);
  const charger = chargers.data?.find((c) => c.id === selectedId);
  const weekEnd = addDays(weekStart, 7);

  const occupancy = useAsync(
    () => (selectedId ? api.getOccupancy(selectedId, weekStart, weekEnd) : Promise.resolve(undefined)),
    [selectedId, weekStart.getTime(), refresh],
  );

  const start = fromDateTimeLocal(startValue);
  const [startDate, startTime] = startValue.split('T');
  // Earlier quarter hours of today are greyed out in the list.
  const earliestStart = toDateTimeLocal(ceilToMinutes(now, 15));
  const end = start ? addHours(start, hours) : null;

  // Occupancy does not disclose owners; the client's own bookings are recognised by their time range.
  const own = (mine.data ?? []).filter((r) => r.status === 'ACTIVE' && r.charger.id === selectedId);
  const isMine = (range: TimeRange) => own.some((r) => sameRange(r, range));
  // The reservation being changed does not block its own new time.
  const isEdited = (range: TimeRange) =>
    editMode && editing !== undefined && editing.charger.id === selectedId && sameRange(editing, range);
  const blocks: CalendarBlock[] = (occupancy.data?.reserved ?? [])
    .filter((range) => !isEdited(range))
    .map((range) => ({ ...range, kind: isMine(range) ? 'mine' : 'booked' }));
  if (start && end) blocks.push({ startsAt: start.toISOString(), endsAt: end.toISOString(), kind: 'selection' });

  const thisWeek = startOfWeek(now);
  const lastWeek = startOfWeek(addDays(now, MAX_DAYS_AHEAD));

  function resetFeedback() {
    setClientError(null);
    setSubmitError(undefined);
    setResult(undefined);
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

  function changeStart(date: string, time: string) {
    startNewAttempt();
    setStartValue(`${date}T${time}`);
    const picked = fromDateTimeLocal(`${date}T${time}`);
    if (picked) setWeekStart(startOfWeek(picked));
  }

  function pick(date: Date) {
    startNewAttempt();
    setStartValue(toDateTimeLocal(date));
  }

  async function copyLink() {
    const url = shareUrl({ charger: charger?.code, start: start?.toISOString(), hours });
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard blocked (e.g. insecure context): let the user copy it by hand.
      window.prompt(t('reserve.copyLink'), url);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    resetFeedback();
    const current = new Date();
    setNow(current);
    if (!selectedId) return setClientError('CHARGER_REQUIRED');
    const violation = checkDraft(start, hours, current) ?? (editMode ? null : checkContact(contact));
    if (violation) return setClientError(violation);

    inFlight.current = true;
    setSubmitting(true);
    const startsAt = start!.toISOString();
    try {
      if (editMode && params.edit) {
        const reservation = await api.rescheduleReservation(params.edit, { chargerId: selectedId, startsAt, hours });
        setResult({ reservation, kind: 'rescheduled' });
      } else {
        const reservation = await api.createReservation(
          { chargerId: selectedId, startsAt, hours, ...contactFields(contact) },
          idempotencyKey.current,
        );
        setResult({ reservation, kind: 'booked' });
        saveContact(remember ? contact : null);
        idempotencyKey.current = crypto.randomUUID();
      }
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
  const bookNew = () => onNavigate?.({ charger: params.charger, start: params.start, hours: params.hours });

  return (
    <section className="section" aria-labelledby="reserve-title">
      <h2 id="reserve-title">{editMode ? t('reserve.editTitle') : t('reserve.title')}</h2>

      {/* Shown once the reservation has loaded; the form already holds its values from the link. */}
      {editMode && editing && (
        <div className="alert alert-info edit-banner">
          <span>
            {t('reserve.editing', {
              charger: `${editing.charger.code} ${editing.charger.name}`,
              start: formatDateTime(editing.startsAt),
            })}
          </span>
          <button type="button" className="button button-small" onClick={bookNew}>
            {t('reserve.bookNew')}
          </button>
        </div>
      )}
      {notEditable && (
        <div className="alert alert-error edit-banner" role="alert">
          <span>{t('reserve.notEditable')}</span>
          <button type="button" className="button button-small" onClick={bookNew}>
            {t('reserve.bookNew')}
          </button>
        </div>
      )}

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
          {!params.edit && source && (
            <p className="alert alert-info">{source === 'window' ? t('reserve.prefilled') : t('reserve.shared')}</p>
          )}
          {/* A day and a list of quarter hours instead of a free time field: only valid starts can be chosen. */}
          <fieldset className="start-fields">
            <legend>{t('reserve.start')}</legend>
            <label className="field">
              <span>{t('reserve.startDate')}</span>
              <input
                type="date"
                min={earliestStart.slice(0, 10)}
                max={toDateTimeLocal(addDays(now, MAX_DAYS_AHEAD)).slice(0, 10)}
                value={startDate}
                onChange={(e) => {
                  if (!e.target.value) return;
                  changeStart(e.target.value, startTime);
                }}
                required
              />
            </label>
            <label className="field">
              <span>{t('reserve.startTime')}</span>
              <select value={startTime} onChange={(e) => changeStart(startDate, e.target.value)}>
                {QUARTER_HOURS.map((time) => (
                  <option key={time} value={time} disabled={`${startDate}T${time}` < earliestStart}>
                    {time}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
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

          {editMode ? (
            <p className="note">{t('reserve.editContact')}</p>
          ) : (
            <fieldset className="contact">
              <legend>{t('reserve.contactTitle')}</legend>
              <label className="field">
                <span>{t('reserve.email')}</span>
                <input
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  maxLength={254}
                  placeholder="name@example.com"
                  value={contact.email}
                  aria-invalid={clientError === 'INVALID_EMAIL' || undefined}
                  onChange={(e) => {
                    startNewAttempt();
                    setContact((c) => ({ ...c, email: e.target.value }));
                  }}
                />
              </label>
              <label className="field">
                <span>{t('reserve.phone')}</span>
                <input
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  maxLength={24}
                  placeholder="+44 7700 900123"
                  value={contact.phone}
                  aria-invalid={clientError === 'INVALID_PHONE' || undefined}
                  aria-describedby="phone-hint"
                  onChange={(e) => {
                    startNewAttempt();
                    setContact((c) => ({ ...c, phone: e.target.value }));
                  }}
                />
              </label>
              <small id="phone-hint" className="muted field-hint">
                {t('reserve.phoneHint')}
              </small>
              <label className="checkbox">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                <span>{t('reserve.rememberContact')}</span>
              </label>
              <p className="note">{t('reserve.contactNote')}</p>
            </fieldset>
          )}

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
          {result && (
            <div className="alert alert-success" role="status">
              <span>
                {t(result.kind === 'booked' ? 'reserve.success' : 'reserve.rescheduled', {
                  charger: `${result.reservation.charger.code} ${result.reservation.charger.name}`,
                  start: formatDateTime(result.reservation.startsAt),
                  end: formatTime(result.reservation.endsAt),
                })}
              </span>
              <button type="button" className="button button-small" onClick={onShowReservations}>
                {t('nav.reservations')} →
              </button>
            </div>
          )}

          <div className="form-actions">
            <button type="submit" className="button button-primary" disabled={submitting || !selectedId || notEditable}>
              {editMode
                ? submitting
                  ? t('reserve.saving')
                  : t('reserve.saveChanges')
                : submitting
                  ? t('reserve.submitting')
                  : t('reserve.submit')}
            </button>
            {!params.edit && (
              <button type="button" className="button button-ghost" onClick={copyLink} disabled={!start}>
                🔗 {copied ? t('reserve.linkCopied') : t('reserve.copyLink')}
              </button>
            )}
            <span className="sr-only" role="status">
              {copied ? t('reserve.linkCopied') : ''}
            </span>
          </div>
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
