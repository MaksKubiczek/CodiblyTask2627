import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // CLI commands (migrate, db seed, studio) prefer the direct connection:
    // migrations take advisory locks, which PgBouncer-style poolers (Neon
    // "-pooler" endpoints) do not support reliably. The app itself uses the
    // pooled DATABASE_URL.
    url: process.env['DIRECT_URL'] ?? process.env['DATABASE_URL'],
  },
});
