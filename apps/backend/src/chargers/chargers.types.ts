export interface ChargerDto {
  id: string;
  /** Short identifier shown in the UI, e.g. "LDN-01". */
  code: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  powerKw: number;
  connectorType: 'CCS' | 'TYPE2' | 'CHADEMO';
  /** OUT_OF_SERVICE chargers are listed but cannot be booked. */
  status: 'AVAILABLE' | 'OUT_OF_SERVICE';
}

export interface ChargerAvailability {
  chargerId: string;
  code: string;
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
