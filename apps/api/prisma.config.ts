import { defineConfig } from 'prisma/config';

try { process.loadEnvFile(); } catch { /* variables déjà fournies (CI, production) */ }

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
