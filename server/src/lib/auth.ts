import { and, eq, gt, isNull, lt } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { argon2, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { db, type DbOrTx } from '../db/client.ts';
import { accessTokens, authSessions, clients, users } from '../db/schema.ts';
import { forbidden, notFound, unauthorized } from './errors.ts';

/* ───────── Mots de passe : Argon2id (intégré à Node, réglages OWASP) ───────── */

const ARGON = { memory: 19_456, passes: 2, parallelism: 1, tagLength: 32 } as const;

function derive(password: string, nonce: Buffer, p: { memory: number; passes: number; parallelism: number; tagLength: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', { message: Buffer.from(password.normalize('NFKC')), nonce, ...p }, (err, key) => (err ? reject(err) : resolve(Buffer.from(key))));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const key = await derive(password, nonce, ARGON);
  return ['argon2id', `m=${ARGON.memory},t=${ARGON.passes},p=${ARGON.parallelism}`, nonce.toString('base64url'), key.toString('base64url')].join('$');
}

const DUMMY_NONCE = randomBytes(16);

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const parts = stored?.split('$') ?? [];
  const params = /^m=(\d+),t=(\d+),p=(\d+)$/.exec(parts[1] ?? '');
  if (parts[0] !== 'argon2id' || !params || !parts[2] || !parts[3]) {
    // Même temps de calcul qu'une vraie vérification : on ne révèle pas si le compte existe.
    await derive(password, DUMMY_NONCE, ARGON);
    return false;
  }
  const expected = Buffer.from(parts[3], 'base64url');
  const actual = await derive(password, Buffer.from(parts[2], 'base64url'), {
    memory: Number(params[1]),
    passes: Number(params[2]),
    parallelism: Number(params[3]),
    tagLength: expected.length,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/* ───────── Jetons : on ne stocke que leur empreinte ───────── */

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}

/* ───────── Sessions (cookie httpOnly) ───────── */

const COOKIE = 'sid';
const SESSION_DAYS = 60;
const DAY_MS = 86_400_000;

export type AuthUser = {
  id: string;
  role: 'coach' | 'client';
  email: string | null;
  firstName: string;
  lastName: string;
  /** Pour un client : son coach. Pour un coach : lui-même. */
  coachId: string;
};

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

export async function startSession(req: FastifyRequest, reply: FastifyReply, userId: string): Promise<void> {
  const { token, hash } = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY_MS);
  await db.insert(authSessions).values({ tokenHash: hash, userId, expiresAt });
  reply.setCookie(COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: req.protocol === 'https',
    expires: expiresAt,
  });
}

export async function endSession(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = req.cookies[COOKIE];
  if (token) await db.delete(authSessions).where(eq(authSessions.tokenHash, sha256(token)));
  reply.clearCookie(COOKIE, { path: '/' });
}

/** Déconnecte un utilisateur partout (après un changement de mot de passe, par exemple). */
export async function endAllSessions(userId: string, tx: DbOrTx = db): Promise<void> {
  await tx.delete(authSessions).where(eq(authSessions.userId, userId));
}

export async function loadSessionUser(req: FastifyRequest, reply: FastifyReply): Promise<AuthUser | null> {
  const token = req.cookies[COOKIE];
  if (!token) return null;
  const hash = sha256(token);
  const [row] = await db
    .select({
      id: users.id,
      role: users.role,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
      lastSeenAt: users.lastSeenAt,
      expiresAt: authSessions.expiresAt,
      coachId: clients.coachId,
      clientStatus: clients.status,
    })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .leftJoin(clients, eq(clients.userId, users.id))
    .where(and(eq(authSessions.tokenHash, hash), gt(authSessions.expiresAt, new Date())));
  if (!row || row.clientStatus === 'archived') return null;

  const now = Date.now();
  // Session glissante : on la prolonge quand elle a consommé plus de la moitié de sa durée.
  if (row.expiresAt.getTime() - now < (SESSION_DAYS / 2) * DAY_MS) {
    const expiresAt = new Date(now + SESSION_DAYS * DAY_MS);
    await db.update(authSessions).set({ expiresAt }).where(eq(authSessions.tokenHash, hash));
    reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: req.protocol === 'https', expires: expiresAt });
  }
  if (!row.lastSeenAt || now - row.lastSeenAt.getTime() > 5 * 60_000) {
    await db.update(users).set({ lastSeenAt: new Date(now) }).where(eq(users.id, row.id));
  }
  return { id: row.id, role: row.role, email: row.email, firstName: row.firstName, lastName: row.lastName, coachId: row.coachId ?? row.id };
}

export async function purgeExpired(): Promise<void> {
  const now = new Date();
  await db.delete(authSessions).where(lt(authSessions.expiresAt, now));
  await db.delete(accessTokens).where(lt(accessTokens.expiresAt, new Date(now.getTime() - 30 * DAY_MS)));
}

/* ───────── Gardes ───────── */

export function requireUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

export function requireCoach(req: FastifyRequest): AuthUser {
  const user = requireUser(req);
  if (user.role !== 'coach') throw forbidden();
  return user;
}

export function requireClient(req: FastifyRequest): AuthUser {
  const user = requireUser(req);
  if (user.role !== 'client') throw forbidden();
  return user;
}

/** Vérifie qu'un client appartient bien à ce coach (sinon : introuvable, sans fuite d'information). */
export async function ownedClient(coachId: string, clientId: string) {
  const [row] = await db
    .select({ user: users, client: clients })
    .from(clients)
    .innerJoin(users, eq(users.id, clients.userId))
    .where(and(eq(clients.userId, clientId), eq(clients.coachId, coachId)));
  if (!row) throw notFound('Client introuvable.');
  return row;
}

/* ───────── Liens d'accès (invitation, nouveau mot de passe) ───────── */

const ACCESS_TTL_DAYS = { invite: 30, reset: 3 } as const;

/** Crée un nouveau lien et annule les précédents encore valables pour cette personne. */
export async function issueAccessToken(userId: string, kind: 'invite' | 'reset', tx: DbOrTx = db): Promise<string> {
  const { token, hash } = newToken();
  await tx.delete(accessTokens).where(and(eq(accessTokens.userId, userId), isNull(accessTokens.usedAt)));
  await tx.insert(accessTokens).values({ tokenHash: hash, userId, kind, expiresAt: new Date(Date.now() + ACCESS_TTL_DAYS[kind] * DAY_MS) });
  return token;
}

export async function findAccessToken(token: string) {
  const [row] = await db
    .select({ token: accessTokens, user: users })
    .from(accessTokens)
    .innerJoin(users, eq(users.id, accessTokens.userId))
    .where(and(eq(accessTokens.tokenHash, sha256(token)), isNull(accessTokens.usedAt), gt(accessTokens.expiresAt, new Date())));
  return row ?? null;
}

export const accessPath = (kind: 'invite' | 'reset', token: string): string => `/${kind === 'invite' ? 'invitation' : 'nouveau-mot-de-passe'}/${token}`;
