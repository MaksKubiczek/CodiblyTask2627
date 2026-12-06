import { useState } from 'react';
import type { Station } from '../../api/types';
import { useI18n } from '../../i18n/i18n';
import { byDistance, type LatLon } from '../../lib/geo';
import { connectorName, stationStatus, stationSummary } from '../../lib/stations';
import { StationMap } from './StationMap';

interface Props {
  stations: Station[];
  selectedId: string | undefined;
  onSelect: (stationId: string) => void;
}

type LocateState = 'idle' | 'locating' | 'found' | 'denied' | 'unavailable' | 'unsupported';

const STATUS_KEY = {
  locating: 'nearby.locating',
  found: 'nearby.found',
  denied: 'nearby.denied',
  unavailable: 'nearby.unavailable',
  unsupported: 'nearby.unsupported',
} as const;

/** Step 1: the charging station, on the map or from the cards (the same choice for keyboard users). */
export function StationPicker({ stations, selectedId, onSelect }: Props) {
  const { t, locale } = useI18n();
  const [position, setPosition] = useState<LatLon>();
  const [locate, setLocate] = useState<LocateState>('idle');

  // With a known position the cards are listed from the nearest; otherwise in the server's order.
  const listed = position ? byDistance(stations, position) : stations.map((item) => ({ item, km: undefined }));
  const km = new Intl.NumberFormat(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 0 });

  function findNearest() {
    if (!('geolocation' in navigator)) return setLocate('unsupported');
    setLocate('locating');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const here = { latitude: coords.latitude, longitude: coords.longitude };
        setPosition(here);
        setLocate('found');
        const nearest = byDistance(stations, here).find(({ item }) => stationStatus(item) === 'AVAILABLE');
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
        <h3 className="step-title" id="station-step">
          {t('reserve.chooseStation')}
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
        <StationMap
          stations={stations.map((station) => ({ ...station, status: stationStatus(station) }))}
          selectedId={selectedId}
          onSelect={onSelect}
          position={position}
        />
        <fieldset className="charger-grid" aria-labelledby="station-step">
          {listed.map(({ item: station, km: distance }) => {
            const unavailable = stationStatus(station) !== 'AVAILABLE';
            const summary = stationSummary(station);
            return (
              <label
                key={station.id}
                className={`card charger-card${station.id === selectedId ? ' is-selected' : ''}${unavailable ? ' is-disabled' : ''}`}
              >
                <input
                  type="radio"
                  name="station"
                  value={station.id}
                  checked={station.id === selectedId}
                  disabled={unavailable}
                  onChange={() => onSelect(station.id)}
                />
                {unavailable && <span className="badge badge-unavailable">{t('reserve.outOfService')}</span>}
                <span className="charger-code">{station.code}</span>
                <span className="charger-name">{station.name}</span>
                <span className="muted">
                  {station.address}, {station.city}
                </span>
                <span className="charger-specs">
                  <span className="chip">
                    {summary.working === summary.points
                      ? t('station.points', { count: summary.points })
                      : t('station.pointsWorking', { count: summary.points, working: summary.working })}
                  </span>
                  <span className="chip">⚡ {t('station.upTo', { power: summary.maxPowerKw })}</span>
                  <span className="chip">{summary.connectors.map(connectorName).join(' · ')}</span>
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
