import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { AccessInfo, AuthState } from '../../../shared/api.ts';
import { config } from '../config.ts';
import { db } from '../db/client.ts';
import { accessTokens, clients, users } from '../db/schema.ts';
import { endAllSessions, endSession, findAccessToken, hashPassword, requireUser, startSession, verifyPassword } from '../lib/auth.ts';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.ts';
import type { Brand } from '../../../shared/brand.ts';
import { brandOf } from '../services/brand.ts';
import { activateClient, coachCount, createCoach, isUniqueViolation, normalizeEmail, toUserDto } from '../services/accounts.ts';

const name = z.string().trim().min(1, 'Ce champ est obligatoire.').max(80);
const email = z.email('Adresse e-mail invalide.').max(200);
const password = z.string().min(8, 'Le mot de passe doit faire au moins 8 caractères.').max(200);

/** Code d'installation : celui du fichier .env, sinon un code tiré au hasard et affiché dans les journaux. */
const setupCode = config.SETUP_CODE || randomBytes(4).toString('hex');

const sameCode = (a: string, b: string): boolean => {
  const x = Buffer.from(a.trim().toLowerCase());
  const y = Buffer.from(b.trim().toLowerCase());
  return x.length === y.length && timingSafeEqual(x, y);
};

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const signupOpen = config.COACH_SIGNUP === 'open';
  if (!signupOpen && !config.SETUP_CODE && config.NODE_ENV !== 'test' && (await coachCount()) === 0) {
    app.log.warn(`Aucun compte coach pour l'instant. Code d'installation : ${setupCode}`);
  }

  const loginLimit = { config: { rateLimit: { max: 10, timeWindow: '5 minutes' } } };

  app.get('/state', async (req): Promise<AuthState> => {
    const user = req.user ? await toUserDto(req.user) : null;
    return { appName: config.APP_NAME, needsSetup: !user && !signupOpen && (await coachCount()) === 0, signupOpen, user };
  });

  /** Un coach crée son espace depuis la page d'accueil (si les inscriptions sont ouvertes). */
  app.post('/signup', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
    if (!signupOpen) throw forbidden('Les inscriptions ne sont pas ouvertes pour le moment.');
    const body = z
      .object({ firstName: name, lastName: name, email, password, terms: z.literal(true, { error: "Accepte les conditions d'utilisation pour créer ton espace." }) })
      .parse(req.body);
    const id = await createCoach(body);
    await startSession(req, reply, id);
    return { ok: true };
  });

  /** Tout premier démarrage : création du compte du coach. */
  app.post('/setup', loginLimit, async (req, reply) => {
    const body = z.object({ code: z.string().max(100), firstName: name, lastName: name, email, password }).parse(req.body);
    if ((await coachCount()) > 0) throw forbidden("L'installation est déjà faite.");
    if (!sameCode(body.code, setupCode)) throw badRequest("Le code d'installation n'est pas le bon.", 'bad_code');
    const id = await createCoach(body);
    await startSession(req, reply, id);
    return { ok: true };
  });

  app.post('/login', loginLimit, async (req, reply) => {
    const body = z.object({ email: z.string().max(200), password: z.string().max(200) }).parse(req.body);
    const [row] = await db
      .select({ id: users.id, passwordHash: users.passwordHash, clientStatus: clients.status })
      .from(users)
      .leftJoin(clients, eq(clients.userId, users.id))
      .where(eq(sql`lower(${users.email})`, normalizeEmail(body.email)));
    const ok = await verifyPassword(body.password, row?.passwordHash ?? null);
    if (!row || !ok) throw badRequest('Adresse e-mail ou mot de passe incorrect.', 'bad_credentials');
    if (row.clientStatus === 'archived') throw forbidden("Ce compte n'est plus actif. Contacte ton coach.");
    await startSession(req, reply, row.id);
    return { ok: true };
  });

  app.post('/logout', async (req, reply) => {
    await endSession(req, reply);
    return { ok: true };
  });

  /** Lien d'invitation ou de nouveau mot de passe : à qui est-il destiné ? */
  app.get('/access/:token', loginLimit, async (req): Promise<AccessInfo> => {
    const { token } = z.object({ token: z.string().min(10).max(200) }).parse(req.params);
    const found = await findAccessToken(token);
    if (!found) throw notFound("Ce lien n'est plus valable. Demande-en un nouveau à ton coach.");
    let coachFirstName: string | null = null;
    let brand: Brand | null = null;
    if (found.user.role === 'client') {
      const [row] = await db
        .select({ firstName: users.firstName, coachId: clients.coachId })
        .from(clients)
        .innerJoin(users, eq(users.id, clients.coachId))
        .where(eq(clients.userId, found.user.id));
      coachFirstName = row?.firstName ?? null;
      if (row) brand = await brandOf(row.coachId);
    }
    return { kind: found.token.kind, firstName: found.user.firstName, coachFirstName, email: found.user.email, brand };
  });

  app.post('/access/:token', loginLimit, async (req, reply) => {
    const { token } = z.object({ token: z.string().min(10).max(200) }).parse(req.params);
    const body = z.object({ email: email.optional(), password, consent: z.boolean().optional() }).parse(req.body);
    const found = await findAccessToken(token);
    if (!found) throw notFound("Ce lien n'est plus valable. Demande-en un nouveau à ton coach.");
    const { user } = found;

    await db.transaction(async (tx) => {
      if (found.token.kind === 'invite') {
        const address = body.email ?? user.email;
        if (!address) throw badRequest('Indique ton adresse e-mail.');
        if (!body.consent) throw badRequest("Tu dois accepter l'utilisation de tes données pour créer ton compte.", 'consent');
        const [client] = await tx.select({ coachId: clients.coachId }).from(clients).where(eq(clients.userId, user.id));
        if (!client) throw notFound();
        await activateClient(tx, user.id, client.coachId, { email: address, password: body.password });
      } else {
        await tx.update(users).set({ passwordHash: await hashPassword(body.password) }).where(eq(users.id, user.id));
        await endAllSessions(user.id, tx);
      }
      await tx.update(accessTokens).set({ usedAt: new Date() }).where(eq(accessTokens.tokenHash, found.token.tokenHash));
    });
    await startSession(req, reply, user.id);
    return { ok: true };
  });

  app.post('/password', loginLimit, async (req, reply) => {
    const user = requireUser(req);
    const body = z.object({ current: z.string().max(200), next: password }).parse(req.body);
    const [row] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, user.id));
    if (!(await verifyPassword(body.current, row?.passwordHash ?? null))) throw badRequest("Le mot de passe actuel n'est pas le bon.", 'bad_credentials');
    await db.update(users).set({ passwordHash: await hashPassword(body.next) }).where(eq(users.id, user.id));
    await endAllSessions(user.id);
    await startSession(req, reply, user.id);
    return { ok: true };
  });

  app.patch('/profile', async (req) => {
    const user = requireUser(req);
    const body = z.object({ firstName: name, lastName: z.string().trim().max(80), email }).parse(req.body);
    try {
      await db
        .update(users)
        .set({ firstName: body.firstName, lastName: body.lastName, email: normalizeEmail(body.email) })
        .where(eq(users.id, user.id));
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Cette adresse e-mail est déjà utilisée.', 'email_taken');
      throw err;
    }
    return { ok: true };
  });
}
