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
}

export interface OccupancyResponse {
  chargerId: string;
  from: string;
  to: string;
  /** Active reservations overlapping [from, to); owners are not disclosed. */
  reserved: { startsAt: string; endsAt: string }[];
}
