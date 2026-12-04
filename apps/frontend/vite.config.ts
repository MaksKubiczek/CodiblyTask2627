import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    // In development the API runs on :3000; proxying keeps the browser on one origin.
    proxy: { '/api': 'http://localhost:3000' },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
    // Fixed time zone so date formatting in tests is deterministic (incl. DST cases).
    env: { TZ: 'Europe/London' },
  },
});
