import type { ChargingPoint, Station } from '../api/types';
import { connectorName, defaultPoint, flattenStations, stationStatus, stationSummary } from './stations';

const point = (number: number, overrides: Partial<ChargingPoint> = {}): ChargingPoint => ({
  id: `p${number}`,
  code: `LDN-01-${number}`,
  number,
  powerKw: 50,
  connectorType: 'CCS',
  status: 'AVAILABLE',
  ...overrides,
});

const station = (chargers: ChargingPoint[]): Station => ({
  id: 's1',
  code: 'LDN-01',
  name: "King's Cross",
  address: 'York Way',
  city: 'London',
  latitude: 51.5,
  longitude: -0.12,
  chargers,
});

describe('stations', () => {
  it('can book a station while at least one point works', () => {
    expect(stationStatus(station([point(1, { status: 'OUT_OF_SERVICE' }), point(2)]))).toBe('AVAILABLE');
    expect(stationStatus(station([point(1, { status: 'OUT_OF_SERVICE' })]))).toBe('OUT_OF_SERVICE');
    expect(stationStatus(station([]))).toBe('OUT_OF_SERVICE');
  });

  it('flattens stations into points that carry their station', () => {
    const [first, second] = flattenStations([station([point(1), point(2)])]);
    expect(first).toMatchObject({ id: 'p1', number: 1, stationId: 's1', stationCode: 'LDN-01', name: "King's Cross", city: 'London' });
    expect(second.code).toBe('LDN-01-2');
    expect(first).not.toHaveProperty('chargers');
  });

  it('summarises points, working points, top power and connectors (each once)', () => {
    const summary = stationSummary(
      station([
        point(1, { powerKw: 150 }),
        point(2, { powerKw: 150 }),
        point(3, { powerKw: 22, connectorType: 'TYPE2', status: 'OUT_OF_SERVICE' }),
      ]),
    );
    expect(summary).toEqual({ points: 3, working: 2, maxPowerKw: 150, connectors: ['CCS', 'TYPE2'] });
  });

  describe('defaultPoint', () => {
    const points = station([point(1, { status: 'OUT_OF_SERVICE' }), point(2), point(3)]);

    it('preselects the first working point that is free at the chosen time', () => {
      expect(defaultPoint(points, new Set(['p2']))?.id).toBe('p3');
    });

    it('falls back to the first working point when all working ones are taken', () => {
      expect(defaultPoint(points, new Set(['p2', 'p3']))?.id).toBe('p2');
    });

    it('never preselects a point out of service', () => {
      expect(defaultPoint(station([point(1, { status: 'OUT_OF_SERVICE' })]), new Set())).toBeUndefined();
    });
  });

  it('names connectors as drivers know them', () => {
    expect(['CCS', 'TYPE2', 'CHADEMO'].map((c) => connectorName(c as ChargingPoint['connectorType']))).toEqual([
      'CCS',
      'Type 2',
      'CHAdeMO',
    ]);
  });
});
