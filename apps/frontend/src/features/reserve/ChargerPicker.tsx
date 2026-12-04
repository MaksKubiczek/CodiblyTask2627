import type { Charger } from '../../api/types';
import { useI18n } from '../../i18n/i18n';

interface Props {
  chargers: Charger[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}

export function ChargerPicker({ chargers, selectedId, onSelect }: Props) {
  const { t } = useI18n();
  return (
    <fieldset className="charger-grid">
      <legend className="step-title">{t('reserve.chooseCharger')}</legend>
      {chargers.map((charger) => {
        const unavailable = charger.status !== 'AVAILABLE';
        return (
        <label
          key={charger.id}
          className={`card charger-card${charger.id === selectedId ? ' is-selected' : ''}${unavailable ? ' is-disabled' : ''}`}
        >
          <input
            type="radio"
            name="charger"
            value={charger.id}
            checked={charger.id === selectedId}
            disabled={unavailable}
            onChange={() => onSelect(charger.id)}
          />
          {unavailable && <span className="badge badge-unavailable">{t('reserve.outOfService')}</span>}
          <span className="charger-code">{charger.code}</span>
          <span className="charger-name">{charger.name}</span>
          <span className="muted">
            {charger.address}, {charger.city}
          </span>
          <span className="charger-specs">
            <span className="chip">⚡ {t('reserve.power', { power: charger.powerKw })}</span>
            <span className="chip">
              {t('reserve.connector')}: {charger.connectorType === 'TYPE2' ? 'Type 2' : charger.connectorType}
            </span>
          </span>
        </label>
        );
      })}
    </fieldset>
  );
}
