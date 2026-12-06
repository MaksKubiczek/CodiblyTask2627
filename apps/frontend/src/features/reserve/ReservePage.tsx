import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../../api/client';
import type { AvailabilityResponse, Reservation, TimeRange } from '../../api/types';
import { ConfirmDialog, DialogDetails } from '../../components/ConfirmDialog';
import { ErrorMessage, Skeleton } from '../../components/feedback';
import { useI18n } from '../../i18n/i18n';
import type { MessageKey } from '../../i18n/messages';
import { checkContact, contactFields, loadContact, saveContact, type ContactError } from '../../lib/contact';
import {
  checkDraft,
  MAX_DAYS_AHEAD,
  RESERVATION_HOURS,
  START_GRANULARITY_MINUTES,
  type DraftError,
} from '../../lib/reservation-rules';
import { shareUrl, type ReserveParams } from '../../lib/route';
import { defaultPoint, flattenStations, stationStatus } from '../../lib/stations';
import { useWindowShare } from '../../lib/window-share';
import {
  addDays,
  addHours,
  ceilToMinutes,
  fromDateTimeLocal,
  HOUR_MS,
  timesOfDay,
  startOfWeek,
  toDateTimeLocal,
} from '../../lib/time';
import { useAsync } from '../../lib/use-async';
import { CleanSharePanel } from './CleanSharePanel';
import { PointPicker } from './PointPicker';
import { StationPicker } from './StationPicker';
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

function conflictsOf(error: unknown): TimeRange[] {
  if (!(error instanceof ApiError) || error.code !== 'SLOT_TAKEN') return [];
  const details = error.details as { conflicts?: TimeRange[] } | undefined;
  return details?.conflicts ?? [];
}

/** The start times offered in the form: every half hour of the day. */
const START_TIMES = timesOfDay(START_GRANULARITY_MINUTES);

const sameRange = (a: TimeRange, b: TimeRange) =>
  new Date(a.startsAt).getTime() === new Date(b.startsAt).getTime() &&
  new Date(a.endsAt).getTime() === new Date(b.endsAt).getTime();

export function ReservePage({ params = {}, source, onShowReservations, onNavigate }: Props) {
  const i18n = useI18n();
  const { t, formatDateTime, formatTime, formatPercent } = i18n;
  const [now, setNow] = useState(() => new Date());
  const stations = useAsync(() => api.getStations(), []);
  /** Every charging point with its station's data. */
  const points = stations.data ? flattenStations(stations.data) : undefined;
  // The station the user clicked, and the point they picked. A point picked explicitly (by the user,
  // a link or the reservation being changed) is never swapped behind their back.
  const [stationId, setStationId] = useState<string>();
  const [chargerId, setChargerId] = useState<string>();
  // Reservations start on a half hour, so a start from a link is moved to the next one. A reservation being
  // changed keeps its own time, even one booked under the earlier 15-minute rule, so nothing moves unasked.
  const linkStart = params.start ? new Date(params.start) : null;
  const initialStart = linkStart && !params.edit ? ceilToMinutes(linkStart, START_GRANULARITY_MINUTES) : linkStart;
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
  // The "are you sure?" step between the form and the request.
  const [confirming, setConfirming] = useState(false);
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

  const start = fromDateTimeLocal(startValue);
  const end = start ? addHours(start, hours) : null;

  // Which points are taken at the chosen time: shown next to each point, and a free one is preselected.
  const availability = useAsync(
    () => (start ? api.getAvailability(start.toISOString(), hours) : Promise.resolve(undefined)),
    [start?.toISOString(), hours, refresh],
  );
  const busy = availability.data
    ? new Set(
        availability.data.chargers
          .filter((c) => c.reason === 'RESERVED')
          // The reservation being changed does not block its own point.
          .filter((c) => !(editMode && c.chargerId === editing?.charger.id))
          .map((c) => c.chargerId),
      )
    : undefined;

  // A link names a point ("LDN-01-2") or, like older links, a station ("LDN-01").
  const linkedPoint = points?.find((c) => c.code === params.charger);
  const linkedStation = stations.data?.find((s) => s.code === params.charger);
  const chosenId =
    chargerId ??
    (stationId === undefined ? (linkedPoint?.id ?? (editMode ? editing?.charger.id : undefined)) : undefined);
  const chosenPoint = points?.find((c) => c.id === chosenId);
  const station =
    stations.data?.find((s) => s.id === (stationId ?? chosenPoint?.stationId ?? linkedStation?.id)) ??
    (chosenId === undefined ? stations.data?.find((s) => stationStatus(s) === 'AVAILABLE') : undefined);
  const selectedId =
    chosenId !== undefined
      ? chosenPoint?.status === 'AVAILABLE'
        ? chosenId
        : undefined
      : station && defaultPoint(station, busy ?? new Set())?.id;
  const charger = points?.find((c) => c.id === selectedId);
  const share = useWindowShare(start, hours);
  const pointLabel = (c: { name: string; number: number }) => `${c.name} · ${t('station.point', { number: c.number })}`;
  // The point, or the station from a link, that was chosen but cannot be booked now: said, not swapped.
  const unavailableChoice =
    chosenId !== undefined
      ? points !== undefined && selectedId === undefined
        ? chosenPoint
          ? pointLabel(chosenPoint)
          : ''
        : undefined
      : station && stationStatus(station) !== 'AVAILABLE'
        ? `${station.code} ${station.name}`
        : undefined;
  const weekEnd = addDays(weekStart, 7);

  const occupancy = useAsync(
    () => (selectedId ? api.getOccupancy(selectedId, weekStart, weekEnd) : Promise.resolve(undefined)),
    [selectedId, weekStart.getTime(), refresh],
  );

  // Editing: saving the same values would be a pointless write, so the button waits for a change.
  const unchanged =
    editMode &&
    editing !== undefined &&
    start !== null &&
    editing.charger.id === selectedId &&
    new Date(editing.startsAt).getTime() === start.getTime() &&
    editing.hours === hours;
  const [startDate, startTime] = startValue.split('T');
  // Earlier start times of today are greyed out in the list.
  const earliestStart = toDateTimeLocal(ceilToMinutes(now, START_GRANULARITY_MINUTES));
  // A reservation booked under the earlier 15-minute rule keeps its time in the list while it is being changed.
  const startTimes = START_TIMES.includes(startTime) ? START_TIMES : [...START_TIMES, startTime].sort();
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

  /** After "slot taken" or "point unavailable": which other points are free then, those of the same station first. */
  async function loadAlternatives(startsAt: string, forHours: number, excludeId: string) {
    const stationOf = points?.find((c) => c.id === excludeId)?.stationId;
    try {
      const free = await api.getAvailability(startsAt, forHours);
      const others = free.chargers.filter((c) => c.available && c.chargerId !== excludeId);
      setAlternatives([...others.filter((c) => c.stationId === stationOf), ...others.filter((c) => c.stationId !== stationOf)]);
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

  /** Checks the form; null when it may be sent. */
  function validate(current: Date) {
    if (!selectedId) return 'CHARGER_REQUIRED' as const;
    return checkDraft(start, hours, current) ?? (editMode ? null : checkContact(contact));
  }

  /** Step 1: check the form and ask for confirmation. Nothing is sent yet. */
  function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || confirming) return;
    resetFeedback();
    const current = new Date();
    setNow(current);
    const violation = validate(current);
    if (violation) return setClientError(violation);
    setConfirming(true);
  }

  /** Step 2: confirmed. The dialog may have stayed open for a while, so the rules are checked again. */
  async function send() {
    if (inFlight.current) return;
    const current = new Date();
    setNow(current);
    const violation = validate(current);
    if (violation || !selectedId) {
      setConfirming(false);
      return setClientError(violation ?? 'CHARGER_REQUIRED');
    }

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
      if (error instanceof ApiError && error.code === 'CHARGER_UNAVAILABLE') stations.reload();
    } finally {
      inFlight.current = false;
      setSubmitting(false);
      setConfirming(false);
      setRefresh((v) => v + 1);
    }
  }

  if (stations.error !== undefined) return <ErrorMessage error={stations.error} onRetry={stations.reload} />;

  const conflicts = conflictsOf(submitError);
  const span = (from: Date | string, to: Date | string) => `${formatDateTime(from)} – ${formatTime(to)}`;
  // The forecast share of the window, as the dialog summarises it.
  const cleanShareText = share.data
    ? share.data.cleanShare === null
      ? t('share.noForecastShort')
      : `${formatPercent(share.data.cleanShare)}${share.data.coverage.complete ? '' : ` (${t('share.partialShort')})`}`
    : '…';
  const bookNew = () => onNavigate?.({ charger: params.charger, start: params.start, hours: params.hours });

  return (
    <section className="section" aria-labelledby="reserve-title">
      <h2 id="reserve-title">{editMode ? t('reserve.editTitle') : t('reserve.title')}</h2>

      {/* Shown once the reservation has loaded; the form already holds its values from the link. */}
      {editMode && editing && (
        <div className="alert alert-info edit-banner">
          <span>
            {t('reserve.editing', {
              charger: pointLabel(editing.charger),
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

      {unavailableChoice !== undefined && (
        <div className="alert alert-warning" role="alert">
          {t('reserve.chosenUnavailable', { charger: unavailableChoice })}
        </div>
      )}

      {stations.data ? (
        <StationPicker
          stations={stations.data}
          selectedId={station?.id}
          onSelect={(id) => {
            startNewAttempt();
            setStationId(id);
            setChargerId(undefined);
          }}
        />
      ) : (
        <Skeleton variant="card" count={5} />
      )}
      {station && (
        <PointPicker
          station={station}
          selectedId={selectedId}
          busy={busy}
          onSelect={(id) => {
            startNewAttempt();
            setChargerId(id);
          }}
        />
      )}

      <h3 className="step-title">{t('reserve.chooseTime')}</h3>
      <div className="reserve-layout">
        <form className="card reserve-form" onSubmit={submit} noValidate>
          {!params.edit && source && (
            <p className="alert alert-info">{source === 'window' ? t('reserve.prefilled') : t('reserve.shared')}</p>
          )}
          {/* A day and a list of half hours instead of a free time field: only valid starts can be chosen. */}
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
                {startTimes.map((time) => (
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
          {start && (
            <CleanSharePanel
              share={share}
              hours={hours}
              powerKw={charger?.powerKw}
              onPick={(better) => {
                pick(better);
                setWeekStart(startOfWeek(better));
              }}
            />
          )}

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
                            setStationId(undefined);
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
                  charger: pointLabel(result.reservation.charger),
                  start: formatDateTime(result.reservation.startsAt),
                  end: formatTime(result.reservation.endsAt),
                })}
              </span>
              <button type="button" className="button button-small" onClick={onShowReservations}>
                {t('nav.reservations')} →
              </button>
            </div>
          )}

          {unchanged && <p className="note">{t('reserve.noChanges')}</p>}
          <div className="form-actions">
            <button
              type="submit"
              className="button button-primary"
              disabled={submitting || confirming || !selectedId || notEditable || unchanged}
            >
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
            title={t('calendar.title', { charger: charger ? pointLabel(charger) : '' })}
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

      {charger && start && end && (
        <ConfirmDialog
          open={confirming}
          title={editMode ? t('confirm.changeTitle') : t('confirm.bookTitle')}
          confirmLabel={editMode ? t('confirm.changeAction') : t('confirm.bookAction')}
          pendingLabel={editMode ? t('reserve.saving') : t('reserve.submitting')}
          cancelLabel={t('confirm.back')}
          pending={submitting}
          onConfirm={() => void send()}
          onCancel={() => setConfirming(false)}
        >
          {editMode && editing ? (
            <DialogDetails
              rows={[
                [t('confirm.before'), `${pointLabel(editing.charger)} · ${span(editing.startsAt, editing.endsAt)}`],
                [t('confirm.after'), `${pointLabel(charger)} · ${span(start, end)}`],
                [t('confirm.cleanShare'), cleanShareText],
              ]}
            />
          ) : (
            <DialogDetails
              rows={[
                [t('confirm.charger'), `${pointLabel(charger)}, ${charger.address}, ${charger.city}`],
                [t('confirm.when'), span(start, end)],
                [t('confirm.duration'), t('common.hours', { count: hours })],
                [t('confirm.cleanShare'), cleanShareText],
                [
                  t('confirm.notifications'),
                  Object.values(contactFields(contact)).join(', ') || t('confirm.noNotifications'),
                ],
              ]}
            />
          )}
          <p className="note">{editMode ? t('confirm.changeNote') : t('confirm.bookNote')}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
