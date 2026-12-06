import type { Charger, ChargerStatus, ChargingPoint, ConnectorType, Station } from '../api/types';

/** A station can be booked when at least one of its points can. */
export function stationStatus(station: Station): ChargerStatus {
  return station.chargers.some((point) => point.status === 'AVAILABLE') ? 'AVAILABLE' : 'OUT_OF_SERVICE';
}

/** Every charging point with the data of its station, in the stations' order. */
export function flattenStations(stations: Station[]): Charger[] {
  return stations.flatMap(({ chargers, id: stationId, code: stationCode, ...site }) =>
    chargers.map((point) => ({ ...point, stationId, stationCode, ...site })),
  );
}

/** What a station offers, for its card: number of points, the fastest one and the connectors. */
export function stationSummary(station: Station) {
  const working = station.chargers.filter((point) => point.status === 'AVAILABLE');
  const connectors = [...new Set(station.chargers.map((point) => point.connectorType))];
  return {
    points: station.chargers.length,
    working: working.length,
    maxPowerKw: Math.max(0, ...station.chargers.map((point) => point.powerKw)),
    connectors: connectors.toSorted() as ConnectorType[],
  };
}

/**
 * The point to preselect at a station: the first working point that is free at the chosen time,
 * else the first working point (the calendar then shows when it is free), else none.
 */
export function defaultPoint(station: Station, busy: ReadonlySet<string>): ChargingPoint | undefined {
  const working = station.chargers.filter((point) => point.status === 'AVAILABLE');
  return working.find((point) => !busy.has(point.id)) ?? working[0];
}

/** Connector name as drivers know it. */
export const connectorName = (type: ConnectorType) => (type === 'TYPE2' ? 'Type 2' : type === 'CHADEMO' ? 'CHAdeMO' : type);
