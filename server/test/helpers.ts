import type { FastifyInstance } from 'fastify';
import pg from 'pg';

/** Prépare une base de test vide (créée au besoin) et démarre l'app sans ouvrir de port. */
export async function startTestApp(): Promise<{ app: FastifyInstance; close: () => Promise<void> }> {
  const url = new URL(process.env.DATABASE_URL as string);
  const name = url.pathname.slice(1);
  if (!name.endsWith('_test')) throw new Error('Les tests exigent une base dont le nom finit par « _test ».');
  url.pathname = '/coach';
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  const found = await admin.query('select 1 from pg_database where datname = $1', [name]);
  if (!found.rowCount) await admin.query(`create database "${name}"`);
  await admin.end();

  const { pool, runMigrations } = await import('../src/db/client.ts');
  await runMigrations();
  await pool.query('truncate users cascade');
  const { buildApp } = await import('../src/app.ts');
  const app = await buildApp();
  return {
    app,
    close: async () => {
      await app.close();
      await pool.end();
    },
  };
}

type Json = any;

/** Un « navigateur » de test : garde le cookie de session d'une requête à l'autre. */
export class Agent {
  private cookie = '';
  private readonly app: FastifyInstance;

  constructor(app: FastifyInstance) {
    this.app = app;
  }

  async call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: Json }> {
    const res = await this.app.inject({
      method,
      url,
      payload: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(this.cookie && { cookie: this.cookie }), ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
    });
    const sid = res.cookies.find((c) => c.name === 'sid');
    if (sid) this.cookie = sid.value ? `sid=${sid.value}` : '';
    let parsed: Json = null;
    try {
      parsed = res.json();
    } catch {
      parsed = res.body;
    }
    return { status: res.statusCode, body: parsed };
  }

  get = (url: string) => this.call('GET', url);
  post = (url: string, body: unknown = {}) => this.call('POST', url, body);
  put = (url: string, body: unknown) => this.call('PUT', url, body);
  patch = (url: string, body: unknown) => this.call('PATCH', url, body);
  del = (url: string) => this.call('DELETE', url);

  /** Envoi brut (une photo) : renvoie le statut, le type et les octets reçus. */
  async raw(method: 'GET' | 'PUT' | 'POST', url: string, payload?: Buffer, contentType?: string, extra: Record<string, string> = {}): Promise<{ status: number; type: string; bytes: Buffer; headers: Record<string, unknown> }> {
    const res = await this.app.inject({ method, url, payload, headers: { ...(this.cookie && { cookie: this.cookie }), ...(contentType && { 'content-type': contentType }), ...extra } });
    return { status: res.statusCode, type: String(res.headers['content-type'] ?? ''), bytes: res.rawPayload, headers: res.headers };
  }
}
