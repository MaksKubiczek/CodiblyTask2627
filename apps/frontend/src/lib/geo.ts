/** Geography helpers for the charger map and "nearest to me". Positions never leave the browser. */

export interface LatLon {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in kilometres (haversine formula). */
export function distanceKm(a: LatLon, b: LatLon): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Items sorted from the nearest, each with its distance. */
export function byDistance<T extends LatLon>(items: T[], from: LatLon): { item: T; km: number }[] {
  return items.map((item) => ({ item, km: distanceKm(from, item) })).toSorted((a, b) => a.km - b.km);
}

export interface Bounds {
  west: number;
  east: number;
  south: number;
  north: number;
}

/**
 * Equirectangular projection of `bounds` into a box of the given width,
 * with longitudes shrunk by cos(latitude) so shapes are not stretched.
 * Returns the projector and the box height.
 */
export function projection(bounds: Bounds, width: number) {
  const midLat = rad((bounds.north + bounds.south) / 2);
  const scale = width / ((bounds.east - bounds.west) * Math.cos(midLat));
  const height = (bounds.north - bounds.south) * scale;
  const project = ({ latitude, longitude }: LatLon) => ({
    x: (longitude - bounds.west) * Math.cos(midLat) * scale,
    y: (bounds.north - latitude) * scale,
  });
  return { project, height };
}

export const inBounds = ({ latitude, longitude }: LatLon, b: Bounds) =>
  latitude >= b.south && latitude <= b.north && longitude >= b.west && longitude <= b.east;

/**
 * Simplified coastlines as [longitude, latitude] pairs: enough to recognise the
 * country, small enough to ship without a map library or tile server.
 */
export const GREAT_BRITAIN: [number, number][] = [
  [-3.37, 58.67], [-3.07, 58.64], [-3.09, 58.44], [-3.65, 58.12], [-3.77, 57.86], [-4.22, 57.48], [-3.87, 57.59],
  [-3.28, 57.72], [-2.0, 57.69], [-1.78, 57.5], [-2.08, 57.15], [-2.47, 56.71], [-2.75, 56.46], [-2.58, 56.28],
  [-3.2, 56.05], [-3.1, 55.98], [-2.52, 56.0], [-2.0, 55.77], [-1.71, 55.6], [-1.42, 55.02], [-1.18, 54.69],
  [-0.61, 54.49], [-0.08, 54.12], [0.11, 53.58], [0.34, 53.15], [0.2, 52.88], [0.49, 52.95], [1.3, 52.93],
  [1.75, 52.48], [1.35, 51.96], [1.15, 51.79], [0.95, 51.6], [0.71, 51.54], [1.38, 51.39], [1.45, 51.37],
  [1.32, 51.13], [0.97, 50.91], [0.25, 50.73], [-0.14, 50.82], [-0.79, 50.72], [-1.1, 50.79], [-1.88, 50.71],
  [-2.45, 50.52], [-3.41, 50.62], [-3.64, 50.22], [-4.14, 50.36], [-5.2, 49.96], [-5.71, 50.07], [-5.48, 50.21],
  [-4.94, 50.54], [-4.53, 51.02], [-3.47, 51.21], [-2.98, 51.35], [-2.67, 51.64], [-3.17, 51.45], [-3.94, 51.6],
  [-4.32, 51.56], [-4.7, 51.67], [-5.3, 51.88], [-4.98, 52.0], [-4.66, 52.1], [-4.08, 52.41], [-4.06, 52.72],
  [-4.41, 52.89], [-4.77, 52.8], [-4.6, 52.95], [-4.28, 53.14], [-4.6, 53.4], [-4.2, 53.32], [-3.83, 53.33],
  [-3.49, 53.32], [-3.1, 53.4], [-3.05, 53.5], [-3.0, 53.65], [-3.05, 53.82], [-3.0, 53.93], [-2.9, 54.1],
  [-3.23, 54.1], [-3.64, 54.49], [-3.57, 54.65], [-3.3, 54.95], [-4.05, 54.8], [-4.4, 54.68], [-4.86, 54.64],
  [-5.05, 54.9], [-5.16, 55.0], [-4.86, 55.24], [-4.63, 55.46], [-4.87, 55.8], [-4.75, 55.95], [-5.3, 55.85],
  [-5.8, 55.3], [-5.65, 55.75], [-5.47, 56.41], [-6.22, 56.73], [-5.83, 57.0], [-5.71, 57.28], [-5.85, 57.45],
  [-5.7, 57.72], [-5.16, 57.9], [-5.4, 58.08], [-5.0, 58.62], [-4.75, 58.57], [-4.42, 58.52], [-3.52, 58.6],
];

export const IRELAND: [number, number][] = [
  [-7.37, 55.38], [-6.15, 55.22], [-5.9, 54.65], [-5.55, 54.4], [-6.3, 54.0], [-6.08, 53.35], [-6.0, 52.98],
  [-6.36, 52.17], [-7.0, 52.13], [-8.3, 51.8], [-9.82, 51.45], [-10.4, 52.12], [-9.93, 52.56], [-9.05, 53.27],
  [-10.2, 53.4], [-10.1, 53.95], [-9.95, 54.3], [-8.6, 54.27], [-8.3, 55.15],
];
