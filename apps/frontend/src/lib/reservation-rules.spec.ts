import { checkDraft } from './reservation-rules';

describe('checkDraft', () => {
  const now = new Date('2026-12-04T10:07:00Z');
  const at = (iso: string) => new Date(iso);

  it.each([
    [null, 2, 'START_REQUIRED'],
    [at('2026-12-04T11:00:00Z'), 0, 'INVALID_DURATION'],
    [at('2026-12-04T11:00:00Z'), 7, 'INVALID_DURATION'],
    [at('2026-12-04T10:00:00Z'), 2, 'START_IN_PAST'],
    [at('2026-12-04T11:10:00Z'), 2, 'START_NOT_ALIGNED'],
    [at('2026-12-04T11:15:00Z'), 2, 'START_NOT_ALIGNED'],
    [at('2026-12-04T11:45:00Z'), 2, 'START_NOT_ALIGNED'],
    [at('2027-01-10T10:00:00Z'), 2, 'TOO_FAR_AHEAD'],
  ] as const)('rejects start=%s hours=%i with %s', (start, hours, code) => {
    expect(checkDraft(start, hours, now)).toBe(code);
  });

  it('accepts a half-hour start within 30 days', () => {
    expect(checkDraft(at('2026-12-04T10:30:00Z'), 6, now)).toBeNull();
  });
});
