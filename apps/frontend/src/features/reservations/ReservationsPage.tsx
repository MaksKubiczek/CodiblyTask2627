import { useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { Reservation } from '../../api/types';
import { ConfirmDialog, DialogDetails } from '../../components/ConfirmDialog';
import { ErrorMessage, Skeleton } from '../../components/feedback';
import { useI18n } from '../../i18n/i18n';
import { downloadFile, reservationsToCsv, reservationsToIcs } from '../../lib/export';
import { useAsync } from '../../lib/use-async';

const ACTIVE_STATES = new Set(['UPCOMING', 'ONGOING']);
/** Errors meaning the list on screen is out of date (changed in another tab, or time has passed). */
const STALE_CODES = new Set(['RESERVATION_NOT_FOUND', 'RESERVATION_ENDED']);

interface RowProps {
  reservation: Reservation;
  onCancelled: () => void;
  /** The list on screen was out of date: show why and reload it. */
  onStale: (error: unknown) => void;
  onChange: (reservation: Reservation) => void;
}

function ReservationRow({ reservation, onCancelled, onStale, onChange }: RowProps) {
  const { t, formatDateTime, formatTime } = useI18n();
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<unknown>();
  const cancellable = ACTIVE_STATES.has(reservation.state);

  async function cancel() {
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      await api.cancelReservation(reservation.id);
      setConfirming(false);
      onCancelled();
    } catch (failure) {
      setConfirming(false);
      // The reservation ended or disappeared meanwhile: the page explains it and shows the list as it is now
      // (the row itself may move to the history or vanish, so the message cannot live here).
      if (failure instanceof ApiError && STALE_CODES.has(failure.code)) onStale(failure);
      else setError(failure);
    } finally {
      setPending(false);
    }
  }

  return (
    <li className={`card reservation state-${reservation.state.toLowerCase()}`}>
      <div className="reservation-main">
        <span className={`badge badge-${reservation.state.toLowerCase()}`}>{t(`reservations.state.${reservation.state}`)}</span>
        <strong className="reservation-time">
          {formatDateTime(reservation.startsAt)} – {formatTime(reservation.endsAt)}
        </strong>
        <span>
          <span className="charger-code">{reservation.charger.code}</span> {reservation.charger.name} ·{' '}
          {t('station.point', { number: reservation.charger.number })}, {reservation.charger.city}
        </span>
        <span className="muted">{t('common.hours', { count: reservation.hours })}</span>
        {(reservation.contact?.email || reservation.contact?.phone) && (
          <span className="muted reservation-contact">
            {[reservation.contact.email && `✉ ${reservation.contact.email}`, reservation.contact.phone && `☎ ${reservation.contact.phone}`]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </div>
      {cancellable && (
        <div className="button-group">
          {reservation.state === 'UPCOMING' && (
            <button type="button" className="button button-small" onClick={() => onChange(reservation)} disabled={pending}>
              {t('reservations.change')}
            </button>
          )}
          <button
            type="button"
            className="button button-danger button-small"
            onClick={() => {
              setError(undefined);
              setConfirming(true);
            }}
            disabled={pending}
          >
            {pending ? t('reservations.cancelling') : t('reservations.cancel')}
          </button>
        </div>
      )}
      {error !== undefined && <ErrorMessage error={error} />}
      <ConfirmDialog
        open={confirming}
        tone="danger"
        title={t('confirm.cancelTitle')}
        confirmLabel={t('confirm.cancelAction')}
        pendingLabel={t('reservations.cancelling')}
        cancelLabel={t('confirm.keep')}
        pending={pending}
        onConfirm={() => void cancel()}
        onCancel={() => setConfirming(false)}
      >
        <DialogDetails
          rows={[
            [
              t('confirm.charger'),
              `${reservation.charger.name} · ${t('station.point', { number: reservation.charger.number })}, ${reservation.charger.city}`,
            ],
            [t('confirm.when'), `${formatDateTime(reservation.startsAt)} – ${formatTime(reservation.endsAt)}`],
          ]}
        />
        <p className="note">{reservation.state === 'ONGOING' ? t('confirm.cancelOngoing') : t('confirm.cancelNote')}</p>
      </ConfirmDialog>
    </li>
  );
}

interface Props {
  onBook: () => void;
  /** Opens the booking page to move an upcoming reservation. */
  onChange: (reservation: Reservation) => void;
}

export function ReservationsPage({ onBook, onChange }: Props) {
  const { t } = useI18n();
  const reservations = useAsync(() => api.getMyReservations(), []);
  const [staleError, setStaleError] = useState<unknown>();
  const onStale = (error: unknown) => {
    setStaleError(error);
    reservations.reload();
  };
  const onCancelled = () => {
    setStaleError(undefined);
    reservations.reload();
  };

  const initialLoad = reservations.loading && !reservations.data;
  const all = reservations.data ?? [];
  const upcoming = all.filter((r) => ACTIVE_STATES.has(r.state));
  // Newest first in the history.
  const history = all.filter((r) => !ACTIVE_STATES.has(r.state)).reverse();

  return (
    <section className="section" aria-labelledby="reservations-title">
      <div className="row-between">
        <div>
          <h2 id="reservations-title">{t('reservations.title')}</h2>
          <p className="muted">{t('reservations.subtitle')}</p>
        </div>
        {!initialLoad && all.length > 0 && (
          <div className="button-group">
            <button
              type="button"
              className="button button-small"
              onClick={() => downloadFile('ev-charging.ics', reservationsToIcs(upcoming), 'text/calendar')}
              disabled={upcoming.length === 0}
            >
              📅 {t('reservations.exportIcs')}
            </button>
            <button
              type="button"
              className="button button-small"
              onClick={() => downloadFile('reservations.csv', reservationsToCsv(all), 'text/csv')}
            >
              ⬇ {t('reservations.exportCsv')}
            </button>
          </div>
        )}
      </div>

      {staleError !== undefined && <ErrorMessage error={staleError} />}
      {initialLoad ? (
        // The header stays in place and the list shows placeholder rows, so the page never looks frozen.
        <Skeleton variant="row" count={3} />
      ) : reservations.error !== undefined ? (
        <ErrorMessage error={reservations.error} onRetry={reservations.reload} />
      ) : all.length === 0 ? (
        <div className="card empty">
          <p>{t('reservations.empty')}</p>
          <button type="button" className="button button-primary" onClick={onBook}>
            {t('reservations.bookFirst')}
          </button>
        </div>
      ) : (
        <>
          <h3>{t('reservations.upcoming')}</h3>
          {upcoming.length === 0 ? (
            <p className="muted">{t('reservations.noUpcoming')}</p>
          ) : (
            <ul className="reservation-list">
              {upcoming.map((r) => (
                <ReservationRow key={r.id} reservation={r} onCancelled={onCancelled} onStale={onStale} onChange={onChange} />
              ))}
            </ul>
          )}
          {history.length > 0 && (
            <>
              <h3>{t('reservations.history')}</h3>
              <ul className="reservation-list">
                {history.map((r) => (
                  <ReservationRow key={r.id} reservation={r} onCancelled={onCancelled} onStale={onStale} onChange={onChange} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
