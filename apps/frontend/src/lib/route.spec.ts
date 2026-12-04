import { parseHash, shareUrl, toHash } from './route';

describe('routing', () => {
  it('reads the page and falls back to the energy page', () => {
    expect(parseHash('#/reservations')).toEqual({ page: 'reservations', params: {} });
    expect(parseHash('')).toEqual({ page: 'energy', params: {} });
    expect(parseHash('#/admin')).toEqual({ page: 'energy', params: {} });
  });

  it('reads booking values and round-trips them', () => {
    const params = { charger: 'LDN-01', start: '2026-12-05T10:00:00.000Z', hours: 3 };
    const hash = toHash('reserve', params);
    expect(hash).toBe('#/reserve?charger=LDN-01&start=2026-12-05T10%3A00%3A00.000Z&hours=3');
    expect(parseHash(hash)).toEqual({ page: 'reserve', params });
  });

  it('drops invalid values from the address bar', () => {
    expect(parseHash('#/reserve?charger=<script>&start=tomorrow&hours=9&edit=1').params).toEqual({});
    expect(parseHash('#/reserve?hours=1.5').params).toEqual({});
  });

  it('accepts the id of a reservation to change', () => {
    const id = '7D0C6A43-1F2E-4B5A-9C8D-0E1F2A3B4C5D';
    expect(parseHash(`#/reserve?edit=${id}`).params).toEqual({ edit: id.toLowerCase() });
  });

  it('builds a full link to share', () => {
    expect(shareUrl({ charger: 'MAN-01', hours: 2 })).toBe(`${window.location.origin}/#/reserve?charger=MAN-01&hours=2`);
  });
});
