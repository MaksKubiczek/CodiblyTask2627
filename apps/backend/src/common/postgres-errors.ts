/** PostgreSQL SQLSTATE codes the app reacts to. */
export const PG_EXCLUSION_VIOLATION = '23P01';
export const PG_FOREIGN_KEY_VIOLATION = '23503';
export const PG_CHECK_VIOLATION = '23514';

/**
 * Extracts the PostgreSQL SQLSTATE from a Prisma error. With driver adapters
 * (Prisma 7 + pg) constraint violations that Prisma has no dedicated code for
 * arrive as a generic known error with the database code in
 * `meta.driverAdapterError.cause`.
 */
export function postgresErrorCode(error: unknown): string | undefined {
  const cause = (error as { meta?: { driverAdapterError?: { cause?: { code?: unknown; originalCode?: unknown } } } })
    ?.meta?.driverAdapterError?.cause;
  const code = cause?.originalCode ?? cause?.code;
  return typeof code === 'string' ? code : undefined;
}
