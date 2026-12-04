import { useState } from 'react';
import type { Charger } from '../../api/types';
import { useI18n } from '../../i18n/i18n';
import { byDistance, type LatLon } from '../../lib/geo';
import { ChargerMap } from './ChargerMap';

interface Props {
  chargers: Charger[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}

type LocateState = 'idle' | 'locating' | 'found' | 'denied' | 'unavailable' | 'unsupported';

const STATUS_KEY = {
  locating: 'nearby.locating',
  found: 'nearby.found',
  denied: 'nearby.denied',
  unavailable: 'nearby.unavailable',
  unsupported: 'nearby.unsupported',
} as const;

export function ChargerPicker({ chargers, selectedId, onSelect }: Props) {
  const { t, locale } = useI18n();
  const [position, setPosition] = useState<LatLon>();
  const [locate, setLocate] = useState<LocateState>('idle');

  // With a known position the cards are listed from the nearest; otherwise in the server's order.
  const listed = position ? byDistance(chargers, position) : chargers.map((item) => ({ item, km: undefined }));
  const km = new Intl.NumberFormat(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 0 });

  function findNearest() {
    if (!('geolocation' in navigator)) return setLocate('unsupported');
    setLocate('locating');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const here = { latitude: coords.latitude, longitude: coords.longitude };
        setPosition(here);
        setLocate('found');
        const nearest = byDistance(chargers, here).find(({ item }) => item.status === 'AVAILABLE');
        if (nearest) onSelect(nearest.item.id);
      },
      (error) => setLocate(error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable'),
      // A rough, possibly cached position is plenty to compare cities.
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 10 * 60_000 },
    );
  }

  return (
    <div className="charger-picker">
      <div className="row-between picker-header">
        <h3 className="step-title" id="charger-step">
          {t('reserve.chooseCharger')}
        </h3>
        <button type="button" className="button button-small" onClick={findNearest} disabled={locate === 'locating'}>
          📍 {t('nearby.find')}
        </button>
      </div>
      {locate !== 'idle' && (
        <p className={locate === 'found' || locate === 'locating' ? 'note' : 'note note-warning'} role="status">
          {t(STATUS_KEY[locate])} {locate === 'found' && t('nearby.privacy')}
        </p>
      )}

      <div className="picker-layout">
        <ChargerMap chargers={chargers} selectedId={selectedId} onSelect={onSelect} position={position} />
        <fieldset className="charger-grid" aria-labelledby="charger-step">
          {listed.map(({ item: charger, km: distance }) => {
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
                  {distance !== undefined && (
                    <span className="chip chip-distance">{t('nearby.distance', { distance: km.format(distance) })}</span>
                  )}
                </span>
              </label>
            );
          })}
        </fieldset>
      </div>
    </div>
  );
}
