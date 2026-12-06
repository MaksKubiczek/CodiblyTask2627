/** A charging point ("stanowisko") of a station: the unit that is booked. */
export interface ChargingPointDto {
  id: string;
  /** Unique identifier of the point, e.g. "LDN-01-2". */
  code: string;
  /** Position at the station, shown as "Point 2". */
  number: number;
  powerKw: number;
  connectorType: 'CCS' | 'TYPE2' | 'CHADEMO';
  /** OUT_OF_SERVICE points are listed but cannot be booked. */
  status: 'AVAILABLE' | 'OUT_OF_SERVICE';
}

/** A charging site with its points, as the map and the station list show it. */
export interface StationDto {
  id: string;
  /** Short identifier shown in the UI, e.g. "LDN-01". */
  code: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  /** Points ordered by number. */
  chargers: ChargingPointDto[];
}

/** A charging point with the data of its station, for clients that work with one point. */
export interface ChargerDto extends ChargingPointDto {
  stationId: string;
  stationCode: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
}

export interface ChargerAvailability {
  chargerId: string;
  code: string;
  stationId: string;
  number: number;
  available: boolean;
  /** Why the charger cannot be booked for the requested time, or null when it can. */
  reason: 'RESERVED' | 'OUT_OF_SERVICE' | null;
}

export interface AvailabilityResponse {
  startsAt: string;
  endsAt: string;
  chargers: ChargerAvailability[];
}

export interface OccupancyResponse {
  chargerId: string;
  from: string;
  to: string;
  /** Active reservations overlapping [from, to); owners are not disclosed. */
  reserved: { startsAt: string; endsAt: string }[];
}
