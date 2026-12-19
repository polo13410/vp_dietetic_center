import { existsSync } from 'node:fs';

import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads .env: load it for local runs (variables already set win, as in CI and Cloud Run)
if (existsSync('.env')) process.loadEnvFile('.env');

// Schema and migrations stay at their default place (prisma/), so `--schema` in the migration specs still works
export default defineConfig({
  // process.env, not env(): `prisma generate` runs without a database (Docker build, postinstall)
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
