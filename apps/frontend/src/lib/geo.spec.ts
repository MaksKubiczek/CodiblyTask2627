import { byDistance, distanceKm, inBounds, projection } from './geo';

const london = { latitude: 51.5074, longitude: -0.1278 };
const manchester = { latitude: 53.4808, longitude: -2.2426 };
const edinburgh = { latitude: 55.9533, longitude: -3.1883 };

describe('geo', () => {
  it('measures great-circle distances', () => {
    expect(distanceKm(london, manchester)).toBeCloseTo(262, -1);
    expect(distanceKm(london, edinburgh)).toBeCloseTo(534, -1);
    expect(distanceKm(london, london)).toBe(0);
  });

  it('sorts places from the nearest', () => {
    const sorted = byDistance([{ ...edinburgh, id: 'edi' }, { ...london, id: 'ldn' }, { ...manchester, id: 'man' }], manchester);
    expect(sorted.map(({ item }) => item.id)).toEqual(['man', 'ldn', 'edi']);
    expect(sorted[0].km).toBe(0);
  });

  it('projects the bounds onto a box, north up', () => {
    const { project, height } = projection({ west: -2, east: 0, south: 50, north: 52 }, 100);
    expect(project({ latitude: 52, longitude: -2 })).toEqual({ x: 0, y: 0 });
    const corner = project({ latitude: 50, longitude: 0 });
    expect(corner.x).toBeCloseTo(100);
    expect(corner.y).toBeCloseTo(height);
    // A degree of longitude is shorter than a degree of latitude this far north.
    expect(height).toBeGreaterThan(150);
  });

  it('tells whether a point is inside bounds', () => {
    const bounds = { west: -1, east: 1, south: 51, north: 52 };
    expect(inBounds(london, bounds)).toBe(true);
    expect(inBounds(manchester, bounds)).toBe(false);
  });
});
