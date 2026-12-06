import type { Station } from '../../api/types';
import { useI18n } from '../../i18n/i18n';
import { connectorName } from '../../lib/stations';

interface Props {
  station: Station;
  selectedId: string | undefined;
  /** Points booked by someone else at the chosen time (from the availability check), if known. */
  busy: ReadonlySet<string> | undefined;
  onSelect: (pointId: string) => void;
}

/**
 * Step 2: the charging point ("stanowisko") of the chosen station. Each point is booked on its own:
 * two drivers can charge at one station at the same time on different points. A point taken at
 * the chosen time stays selectable (the calendar shows when it is free); one out of service is not.
 */
export function PointPicker({ station, selectedId, busy, onSelect }: Props) {
  const { t } = useI18n();
  return (
    <fieldset className="point-picker" aria-labelledby="point-step">
      <h3 className="step-title" id="point-step">
        {t('reserve.choosePoint', { station: `${station.code} ${station.name}` })}
      </h3>
      <div className="point-grid">
        {station.chargers.map((point) => {
          const outOfService = point.status !== 'AVAILABLE';
          const taken = !outOfService && busy?.has(point.id);
          const state = outOfService ? 'outOfService' : taken ? 'taken' : busy ? 'free' : undefined;
          return (
            <label
              key={point.id}
              className={`card point-card${point.id === selectedId ? ' is-selected' : ''}${outOfService ? ' is-disabled' : ''}`}
            >
              <input
                type="radio"
                name="point"
                value={point.id}
                checked={point.id === selectedId}
                disabled={outOfService}
                onChange={() => onSelect(point.id)}
              />
              <span className="point-number">{t('station.point', { number: point.number })}</span>
              <span className="muted">
                ⚡ {t('reserve.power', { power: point.powerKw })} · {connectorName(point.connectorType)}
              </span>
              {state && <span className={`point-state point-state-${state}`}>{t(`station.state.${state}`)}</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
