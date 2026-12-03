/**
 * Validates environment variables at startup so a misconfigured deploy fails
 * fast with a readable message instead of on the first database query.
 */
export interface EnvironmentVariables {
  DATABASE_URL: string;
  PORT: number;
  /** Comma-separated list of origins allowed by CORS (e.g. the deployed frontend). */
  CORS_ORIGINS: string[];
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const errors: string[] = [];

  const databaseUrl = config['DATABASE_URL'];
  if (typeof databaseUrl !== 'string' || !/^postgres(ql)?:\/\//.test(databaseUrl)) {
    errors.push('DATABASE_URL must be a PostgreSQL connection string (postgresql://...)');
  }

  const rawPort = config['PORT'] ?? '3000';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    errors.push(`PORT must be a valid port number, got ${JSON.stringify(rawPort)}`);
  }

  const rawOrigins = config['CORS_ORIGINS'];
  const corsOrigins =
    typeof rawOrigins === 'string'
      ? rawOrigins
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
      : ['http://localhost:5173'];

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n- ${errors.join('\n- ')}`);
  }

  return { DATABASE_URL: databaseUrl as string, PORT: port, CORS_ORIGINS: corsOrigins };
}
