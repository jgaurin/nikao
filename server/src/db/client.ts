import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import path from 'node:path';
import pg from 'pg';
import { config } from '../config.ts';
import * as schema from './schema.ts';

export const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 10 });

export const db = drizzle({ client: pool, schema, casing: 'snake_case' });

export type Db = typeof db;
/** Une transaction s'utilise exactement comme la base elle-même. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | Tx;

export async function runMigrations(): Promise<void> {
  await migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, '../../drizzle') });
  const { upgradeStoredContent } = await import('../services/upgrade.ts');
  const done = await upgradeStoredContent();
  if (done.workouts || done.logs) console.log(`Séances mises à jour : ${done.workouts} séances, ${done.logs} journaux.`);
  if (done.images) console.log(`Images de la banque ajoutées à ${done.images} exercices.`);
}

export { schema };
