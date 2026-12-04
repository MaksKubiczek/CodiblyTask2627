import { RESERVATION_HOURS } from './reservation-rules';

/**
 * Hash routing with parameters for the booking page, so a booking can be
 * shared as a link (#/reserve?charger=LDN-01&start=…&hours=3) and an existing
 * reservation opened for changes (#/reserve?edit=<id>&…). Parameters come from
 * the address bar, so each one is checked and invalid ones are dropped.
 */

export const PAGES = ['energy', 'reserve', 'reservations'] as const;
export type Page = (typeof PAGES)[number];

export interface ReserveParams {
  /** Charger code, e.g. "LDN-01". */
  charger?: string;
  /** Start, ISO 8601. */
  start?: string;
  hours?: number;
  /** Id of the reservation being changed. */
  edit?: string;
}

export interface Route {
  page: Page;
  params: ReserveParams;
}

const CHARGER_CODE = /^[A-Za-z0-9-]{1,20}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseHash(hash: string): Route {
  const [path, queryString = ''] = hash.replace(/^#\/?/, '').split('?');
  if (!(PAGES as readonly string[]).includes(path)) return { page: 'energy', params: {} };
  const page = path as Page;
  if (page !== 'reserve') return { page, params: {} };

  const query = new URLSearchParams(queryString);
  const params: ReserveParams = {};
  const charger = query.get('charger');
  if (charger && CHARGER_CODE.test(charger)) params.charger = charger.toUpperCase();
  const start = query.get('start');
  if (start && !Number.isNaN(Date.parse(start))) params.start = new Date(start).toISOString();
  const hours = Number(query.get('hours'));
  if ((RESERVATION_HOURS as readonly number[]).includes(hours)) params.hours = hours;
  const edit = query.get('edit');
  if (edit && UUID.test(edit)) params.edit = edit.toLowerCase();
  return { page, params };
}

export function toHash(page: Page, params: ReserveParams = {}): string {
  const query = new URLSearchParams();
  if (params.charger) query.set('charger', params.charger);
  if (params.start) query.set('start', params.start);
  if (params.hours) query.set('hours', String(params.hours));
  if (params.edit) query.set('edit', params.edit);
  const search = query.toString();
  return `#/${page}${search ? `?${search}` : ''}`;
}

/** Full link to the booking page with these values filled in. */
export function shareUrl(params: Omit<ReserveParams, 'edit'>): string {
  return `${window.location.origin}${window.location.pathname}${toHash('reserve', params)}`;
}
