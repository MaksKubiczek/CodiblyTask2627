import type { ChargerStatus } from '../../api/types';
import { useI18n } from '../../i18n/i18n';
import { GREAT_BRITAIN, inBounds, IRELAND, projection, type Bounds, type LatLon } from '../../lib/geo';

/** A station as the map shows it: where it is and whether any of its points can be booked. */
export interface MapStation {
  id: string;
  code: string;
  name: string;
  city: string;
  latitude: number;
  longitude: number;
  status: ChargerStatus;
}

interface Props {
  stations: MapStation[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  /** The user's position, if they shared it. */
  position?: LatLon;
}

const WIDTH = 300;
// Extends east over the North Sea to make room for the London inset.
const MAP_BOUNDS: Bounds = { west: -10.6, east: 4.6, south: 49.85, north: 58.8 };
// London's chargers are a few kilometres apart: at country scale they would sit on top of
// each other, so they get an enlarged inset over the North Sea.
const LONDON_BOUNDS: Bounds = { west: -0.3, east: 0.1, south: 51.43, north: 51.6 };
const INSET = { x: 200, y: 34, width: 96 };

const main = projection(MAP_BOUNDS, WIDTH);
const inset = projection(LONDON_BOUNDS, INSET.width);

function outline(coords: [number, number][]): string {
  return `M${coords
    .map(([longitude, latitude]) => {
      const { x, y } = main.project({ latitude, longitude });
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join('L')}Z`;
}

const GB_PATH = outline(GREAT_BRITAIN);
const IE_PATH = outline(IRELAND);
const londonTopLeft = main.project({ latitude: LONDON_BOUNDS.north, longitude: LONDON_BOUNDS.west });
const londonBottomRight = main.project({ latitude: LONDON_BOUNDS.south, longitude: LONDON_BOUNDS.east });

/**
 * Hand-drawn SVG map of Great Britain with the charging stations: no map library, no
 * tiles, no requests. A click on a station with a working point selects it; the cards
 * next to it offer the same choice to keyboard and screen-reader users.
 */
export function StationMap({ stations, selectedId, onSelect, position }: Props) {
  const { t } = useI18n();

  const marker = (charger: MapStation, x: number, y: number, label: string, labelAbove: boolean) => {
    const unavailable = charger.status !== 'AVAILABLE';
    const selected = charger.id === selectedId;
    return (
      <g
        key={charger.id}
        className={`map-charger${selected ? ' is-selected' : ''}${unavailable ? ' is-unavailable' : ''}`}
        data-code={charger.code}
        onClick={unavailable ? undefined : () => onSelect(charger.id)}
      >
        <title>
          {`${charger.code} ${charger.name}, ${charger.city}${unavailable ? ` (${t('reserve.outOfService')})` : ''}`}
        </title>
        {/* Larger invisible circle: an easier target than the dot itself. */}
        <circle cx={x} cy={y} r={11} className="map-hit" />
        <circle cx={x} cy={y} r={selected ? 6.5 : 5} className="map-dot" />
        <text
          x={labelAbove ? x : x + 9}
          y={labelAbove ? y - 9 : y + 4}
          textAnchor={labelAbove ? 'middle' : 'start'}
          className="map-label"
        >
          {label}
        </text>
      </g>
    );
  };

  const london = stations.filter((c) => inBounds(c, LONDON_BOUNDS));
  const elsewhere = stations.filter((c) => !inBounds(c, LONDON_BOUNDS));
  const insetHeight = inset.height;
  const you = position && inBounds(position, MAP_BOUNDS) ? main.project(position) : undefined;
  const youInLondon = position && inBounds(position, LONDON_BOUNDS) ? inset.project(position) : undefined;

  return (
    <figure className="charger-map card">
      <svg viewBox={`0 0 ${WIDTH} ${main.height.toFixed(0)}`} role="img" aria-label={t('map.title')}>
        <path d={IE_PATH} className="map-land map-land-other" />
        <path d={GB_PATH} className="map-land" />

        {elsewhere.map((charger) => {
          const { x, y } = main.project(charger);
          return marker(charger, x, y, charger.code, false);
        })}

        {london.length > 0 && (
          <g className="map-inset">
            <rect
              x={londonTopLeft.x - 2}
              y={londonTopLeft.y - 2}
              width={londonBottomRight.x - londonTopLeft.x + 4}
              height={londonBottomRight.y - londonTopLeft.y + 4}
              className="map-inset-area"
            />
            <line
              x1={(londonTopLeft.x + londonBottomRight.x) / 2}
              y1={londonTopLeft.y - 2}
              x2={INSET.x + INSET.width / 2}
              y2={INSET.y + insetHeight}
              className="map-inset-line"
            />
            <rect x={INSET.x} y={INSET.y} width={INSET.width} height={insetHeight} rx={6} className="map-inset-box" />
            <text x={INSET.x + 5} y={INSET.y - 4} className="map-label map-inset-title">
              {t('map.london')}
            </text>
            <g transform={`translate(${INSET.x} ${INSET.y})`}>
              {london.map((charger) => {
                const { x, y } = inset.project(charger);
                // In the inset the city is obvious; "LDN-01" shortens to "01".
                return marker(charger, x, y, charger.code.replace(/^[A-Z]+-/, ''), true);
              })}
              {youInLondon && <circle cx={youInLondon.x} cy={youInLondon.y} r={4} className="map-you" />}
            </g>
          </g>
        )}

        {you && (
          <g className="map-you-group">
            <circle cx={you.x} cy={you.y} r={4} className="map-you" />
            <text x={you.x - 7} y={you.y + 4} textAnchor="end" className="map-label">
              {t('map.you')}
            </text>
          </g>
        )}
      </svg>
      <figcaption className="map-legend muted">
        <span>
          <span className="legend-dot map-legend-available" aria-hidden="true" /> {t('map.available')}
        </span>
        <span>
          <span className="legend-dot map-legend-unavailable" aria-hidden="true" /> {t('reserve.outOfService')}
        </span>
        {you && (
          <span>
            <span className="legend-dot map-legend-you" aria-hidden="true" /> {t('map.you')}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
