import { useState } from 'react';
import { api } from '../../api/client';
import type { Reservation } from '../../api/types';
import { ErrorMessage, Loading } from '../../components/feedback';
import { useI18n } from '../../i18n/i18n';
import { downloadFile, reservationsToCsv, reservationsToIcs } from '../../lib/export';
import { useAsync } from '../../lib/use-async';

const ACTIVE_STATES = new Set(['UPCOMING', 'ONGOING']);

function ReservationRow({ reservation, onCancelled }: { reservation: Reservation; onCancelled: () => void }) {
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
      </div>
      {cancellable && (
        <button type="button" className="button button-danger button-small" onClick={cancel} disabled={pending}>
          {pending ? t('reservations.cancelling') : t('reservations.cancel')}
        </button>
      )}
      {error !== undefined && <ErrorMessage error={error} />}
    </li>
  );
}

export function ReservationsPage({ onBook }: { onBook: () => void }) {
  const { t } = useI18n();
  const reservations = useAsync(() => api.getMyReservations(), []);

  if (reservations.loading && !reservations.data) return <Loading />;
  if (reservations.error !== undefined) return <ErrorMessage error={reservations.error} onRetry={reservations.reload} />;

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
        {all.length > 0 && (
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

      {all.length === 0 ? (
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
                <ReservationRow key={r.id} reservation={r} onCancelled={reservations.reload} />
              ))}
            </ul>
          )}
          {history.length > 0 && (
            <>
              <h3>{t('reservations.history')}</h3>
              <ul className="reservation-list">
                {history.map((r) => (
                  <ReservationRow key={r.id} reservation={r} onCancelled={reservations.reload} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
