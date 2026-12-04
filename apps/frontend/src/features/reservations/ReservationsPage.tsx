import { useState } from 'react';
import { api } from '../../api/client';
import type { Reservation } from '../../api/types';
import { ErrorMessage, Skeleton } from '../../components/feedback';
import { useI18n } from '../../i18n/i18n';
import { downloadFile, reservationsToCsv, reservationsToIcs } from '../../lib/export';
import { useAsync } from '../../lib/use-async';

const ACTIVE_STATES = new Set(['UPCOMING', 'ONGOING']);

interface RowProps {
  reservation: Reservation;
  onCancelled: () => void;
  onChange: (reservation: Reservation) => void;
}

function ReservationRow({ reservation, onCancelled, onChange }: RowProps) {
  const { t, formatDateTime, formatTime } = useI18n();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const cancellable = ACTIVE_STATES.has(reservation.state);

  async function cancel() {
    const question = t('reservations.cancelConfirm', {
      charger: `${reservation.charger.code} ${reservation.charger.name}`,
      start: formatDateTime(reservation.startsAt),
    });
    if (!window.confirm(question)) return;
    setPending(true);
    setError(undefined);
    try {
      await api.cancelReservation(reservation.id);
      onCancelled();
    } catch (failure) {
      setError(failure);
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
          <span className="charger-code">{reservation.charger.code}</span> {reservation.charger.name}, {reservation.charger.city}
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
          <button type="button" className="button button-danger button-small" onClick={cancel} disabled={pending}>
            {pending ? t('reservations.cancelling') : t('reservations.cancel')}
          </button>
        </div>
      )}
      {error !== undefined && <ErrorMessage error={error} />}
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
                <ReservationRow key={r.id} reservation={r} onCancelled={reservations.reload} onChange={onChange} />
              ))}
            </ul>
          )}
          {history.length > 0 && (
            <>
              <h3>{t('reservations.history')}</h3>
              <ul className="reservation-list">
                {history.map((r) => (
                  <ReservationRow key={r.id} reservation={r} onCancelled={reservations.reload} onChange={onChange} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
