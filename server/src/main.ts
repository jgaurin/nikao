import { buildApp } from './app.ts';
import { config } from './config.ts';
import { pool, runMigrations } from './db/client.ts';
import { purgeExpired } from './lib/auth.ts';
import { seedDemo } from './services/demo.ts';

await runMigrations();
if (config.SEED_DEMO) await seedDemo();

const app = await buildApp();

// Ménage quotidien : sessions et liens d'accès expirés.
const cleanup = setInterval(() => purgeExpired().catch((err) => app.log.error(err)), 24 * 3_600_000);
cleanup.unref();
await purgeExpired();

let closing = false;
async function shutdown(): Promise<void> {
  if (closing) return;
  closing = true;
  clearInterval(cleanup);
  await app.close();
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ host: config.HOST, port: config.PORT });
