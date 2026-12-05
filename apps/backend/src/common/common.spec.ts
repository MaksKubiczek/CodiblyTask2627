import { HttpException } from '@nestjs/common';
import { validate } from 'class-validator';
import { IsCalendarDate } from './calendar-date.js';
import { IsIsoDateTime } from './iso-date-time.js';
import { PG_EXCLUSION_VIOLATION, PG_UNIQUE_VIOLATION, postgresErrorCode } from './postgres-errors.js';
import { uuidParam } from './uuid-param.js';

class DateTimeInput {
  @IsIsoDateTime()
  value!: string;
}
class DateInput {
  @IsCalendarDate()
  value!: string;
}

async function accepts(Type: new () => { value: string }, value: string) {
  const input = Object.assign(new Type(), { value });
  return (await validate(input)).length === 0;
}

describe('postgresErrorCode', () => {
  it('maps the Prisma unique violation to its SQLSTATE', () => {
    expect(postgresErrorCode({ code: 'P2002' })).toBe(PG_UNIQUE_VIOLATION);
  });

  it('reads the SQLSTATE the pg driver adapter reports', () => {
    const error = { code: 'P2010', meta: { driverAdapterError: { cause: { originalCode: '23P01' } } } };
    expect(postgresErrorCode(error)).toBe(PG_EXCLUSION_VIOLATION);
  });

  it('falls back to the cause code when there is no original code', () => {
    expect(postgresErrorCode({ meta: { driverAdapterError: { cause: { code: '23503' } } } })).toBe('23503');
  });

  it.each([undefined, null, 'text', new Error('plain'), { meta: {} }, { meta: { driverAdapterError: { cause: { code: 42 } } } }])(
    'returns undefined for %j',
    (error) => {
      expect(postgresErrorCode(error)).toBeUndefined();
    },
  );
});

describe('IsIsoDateTime', () => {
  it.each([
    '2026-12-04T10:00:00Z',
    '2026-12-04T10:00Z',
    '2026-12-04T10:00:00.123Z',
    '2026-12-04T10:00:00+01:00',
    '2026-12-04T10:00:00+05:45', // Nepal: offsets are not only whole hours
    '2028-02-29T10:00:00Z', // leap year
  ])('accepts %s', async (value) => {
    expect(await accepts(DateTimeInput, value)).toBe(true);
  });

  it.each([
    ['no time zone (ambiguous)', '2026-12-04T10:00:00'],
    ['a date only', '2026-12-04'],
    ['an impossible day', '2026-02-30T10:00:00Z'],
    ['29 February of a common year', '2026-02-29T10:00:00Z'],
    ['an impossible hour', '2026-12-04T25:00:00Z'],
    ['a space instead of T', '2026-12-04 10:00:00Z'],
    ['a compact offset', '2026-12-04T10:00:00+0100'],
    ['free text', 'tomorrow'],
  ])('rejects %s', async (_, value) => {
    expect(await accepts(DateTimeInput, value)).toBe(false);
  });
});

describe('IsCalendarDate', () => {
  it.each(['2026-12-04', '2028-02-29'])('accepts %s', async (value) => {
    expect(await accepts(DateInput, value)).toBe(true);
  });

  it.each(['2026-02-30', '2026-02-29', '2026-13-01', '2026-12-4', '2026-12-04T00:00:00Z', '04.12.2026'])(
    'rejects %s',
    async (value) => {
      expect(await accepts(DateInput, value)).toBe(false);
    },
  );
});

describe('uuidParam', () => {
  const pipe = uuidParam('id');
  const meta = { type: 'param' as const, data: 'id' };

  it('passes a UUID through', async () => {
    await expect(pipe.transform('44d69b5e-7f09-4d40-865f-8722aafb0fdf', meta)).resolves.toBe(
      '44d69b5e-7f09-4d40-865f-8722aafb0fdf',
    );
  });

  it('answers in the common error format', async () => {
    const error = await pipe.transform('42', meta).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(400);
    expect((error as HttpException).getResponse()).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ field: 'id', messages: ['id must be a UUID'] }],
    });
  });
});
