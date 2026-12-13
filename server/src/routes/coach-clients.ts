import { brandInput, type Brand } from '../../../shared/brand.ts';
import { brandOf, decodePng, saveBrand, saveLogo } from '../services/brand.ts';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AccessLink, ClientDetail, ClientStats, CoachOverview, CommentDto, FormAssignmentSummary, LogDetail, LogListItem, OneRmDto } from '../../../shared/api.ts';
import { nextMonday, todayIso } from '../../../shared/dates.ts';
import { estimate1Rm } from '../../../shared/parse.ts';
import { db } from '../db/client.ts';
import { clients, comments, exercises, formAssignments, oneRms, users, workoutLogs } from '../db/schema.ts';
import { accessPath, endAllSessions, issueAccessToken, ownedClient, requireCoach } from '../lib/auth.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { createClient, isUniqueViolation, normalizeEmail } from '../services/accounts.ts';
import { toAssignmentSummary } from '../services/forms.ts';
import { addComment, listLogs, logDetail } from '../services/logs.ts';
import { coachOverview } from '../services/overview.ts';
import { giveProgram, listPrograms, ownedProgram } from '../services/programs.ts';
import { clientStats, listOneRms } from '../services/stats.ts';

const idParam = z.object({ id: z.uuid() });
const name = z.string().trim().min(1, 'Ce champ est obligatoire.').max(80);
const optionalEmail = z.union([z.email('Adresse e-mail invalide.').max(200), z.literal('')]).optional();

export async function coachClientRoutes(app: FastifyInstance): Promise<void> {
  app.get('/overview', async (req): Promise<CoachOverview> => {
    const coach = requireCoach(req);
    const [me] = await db.select({ settings: users.settings }).from(users).where(eq(users.id, coach.id));
    return coachOverview(coach, me?.settings.inactiveAfterDays);
  });

  /** Le coach ferme des éléments de « À traiter » sans les ouvrir (ou annule : `seen: false`). Ils restent dans la fiche du client. */
  app.post('/inbox/seen', async (req) => {
    const coach = requireCoach(req);
    const body = z.object({ items: z.array(z.object({ kind: z.enum(['log', 'comment', 'form']), id: z.uuid() })).min(1).max(300), seen: z.boolean() }).parse(req.body);
    const at = body.seen ? new Date() : null;
    const idsOf = (kind: 'log' | 'comment' | 'form') => body.items.filter((i) => i.kind === kind).map((i) => i.id);
    const mine = db.select({ id: clients.userId }).from(clients).where(eq(clients.coachId, coach.id));
    const myLogs = db.select({ id: workoutLogs.id }).from(workoutLogs).where(inArray(workoutLogs.clientId, mine));
    const [logs, messages, forms] = [idsOf('log'), idsOf('comment'), idsOf('form')];
    await db.transaction(async (tx) => {
      if (logs.length) await tx.update(workoutLogs).set({ coachSeenAt: at }).where(and(inArray(workoutLogs.id, logs), inArray(workoutLogs.clientId, mine)));
      if (messages.length) await tx.update(comments).set({ readAt: at }).where(and(inArray(comments.id, messages), inArray(comments.logId, myLogs), ne(comments.authorId, coach.id)));
      if (forms.length) await tx.update(formAssignments).set({ coachSeenAt: at }).where(and(inArray(formAssignments.id, forms), eq(formAssignments.coachId, coach.id)));
    });
    return { ok: true };
  });

  /* ───────── La marque : ce que voient ses clients ───────── */

  app.get('/brand', async (req): Promise<Brand> => brandOf(requireCoach(req).id));

  app.put('/brand', async (req): Promise<Brand> => {
    const coach = requireCoach(req);
    return saveBrand(coach.id, brandInput.parse(req.body));
  });

  /** Le logo et l'icône carrée, déjà redessinés en PNG par le navigateur du coach. */
  app.put('/brand/logo', async (req): Promise<Brand> => {
    const coach = requireCoach(req);
    const body = z.object({ logo: z.string().max(1_300_000), icon: z.string().max(1_300_000), light: z.boolean() }).parse(req.body);
    return saveLogo(coach.id, decodePng(body.logo), decodePng(body.icon), body.light);
  });

  app.delete('/brand/logo', async (req): Promise<Brand> => saveLogo(requireCoach(req).id, null, null, false));

  app.get('/settings', async (req) => {
    const coach = requireCoach(req);
    const [me] = await db.select({ settings: users.settings }).from(users).where(eq(users.id, coach.id));
    return { inactiveAfterDays: me?.settings.inactiveAfterDays ?? 5 };
  });

  app.put('/settings', async (req) => {
    const coach = requireCoach(req);
    const body = z.object({ inactiveAfterDays: z.number().int().min(2).max(30) }).parse(req.body);
    await db.update(users).set({ settings: sql`${users.settings} || ${JSON.stringify(body)}::jsonb` }).where(eq(users.id, coach.id));
    return { ok: true };
  });

  /* ───────── Clients ───────── */

  app.post('/clients', async (req): Promise<{ id: string; link: AccessLink }> => {
    const coach = requireCoach(req);
    const body = z.object({ firstName: name, lastName: z.string().trim().max(80).default(''), email: optionalEmail, goal: z.string().trim().max(80).default(''), sourceProgramId: z.uuid().nullable().default(null), startDate: z.iso.date().nullable().default(null) }).parse(req.body);
    const { sourceProgramId, startDate, ...identity } = body;
    if (sourceProgramId) await ownedProgram(coach.id, sourceProgramId);
    const id = await createClient(coach.id, { ...identity, email: body.email || null });
    // Un programme déjà prêt (modèle, ou celui d'un autre client) : sa copie l'attend à sa première connexion.
    if (sourceProgramId) {
      try {
        await giveProgram(coach.id, sourceProgramId, { clientIds: [id], startDate: startDate ?? nextMonday(todayIso()), publish: true });
      } catch (err) {
        // Pas de client à moitié créé : un nouvel essai ferait un doublon.
        await db.delete(users).where(eq(users.id, id));
        throw err;
      }
    }
    const token = await issueAccessToken(id, 'invite');
    return { id, link: { path: accessPath('invite', token), kind: 'invite', expiresInDays: 30 } };
  });

  app.get('/clients/:id', async (req): Promise<ClientDetail> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const { user, client } = await ownedClient(coach.id, id);
    const all = await listPrograms(coach.id, { clientId: id });
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      status: client.status,
      goal: client.goal,
      privateNotes: client.privateNotes,
      createdAt: client.createdAt.toISOString(),
      lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
      program: all.find((p) => p.status === 'active') ?? null,
      pastPrograms: all.filter((p) => p.status === 'archived'),
    };
  });

  app.patch('/clients/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = z
      .object({
        firstName: name.optional(),
        lastName: z.string().trim().max(80).optional(),
        email: optionalEmail,
        goal: z.string().trim().max(80).optional(),
        privateNotes: z.string().max(5000).optional(),
        archived: z.boolean().optional(),
      })
      .parse(req.body);
    const { user, client } = await ownedClient(coach.id, id);
    // Désarchiver rend au client son accès : « actif » s'il avait créé son compte, « invité » sinon.
    let status: 'invited' | 'active' | 'archived' | undefined;
    if (body.archived === true) status = 'archived';
    else if (body.archived === false && client.status === 'archived') status = user.passwordHash ? 'active' : 'invited';
    try {
      await db.transaction(async (tx) => {
        const identity = {
          ...(body.firstName !== undefined && { firstName: body.firstName }),
          ...(body.lastName !== undefined && { lastName: body.lastName }),
          ...(body.email !== undefined && { email: body.email ? normalizeEmail(body.email) : null }),
        };
        if (Object.keys(identity).length) await tx.update(users).set(identity).where(eq(users.id, id));
        const coaching = {
          ...(body.goal !== undefined && { goal: body.goal }),
          ...(body.privateNotes !== undefined && { privateNotes: body.privateNotes }),
          ...(status && { status }),
        };
        if (Object.keys(coaching).length) await tx.update(clients).set(coaching).where(eq(clients.userId, id));
        if (status === 'archived') await endAllSessions(id, tx);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Cette adresse e-mail est déjà utilisée.', 'email_taken');
      throw err;
    }
    return { ok: true };
  });

  /** Suppression définitive : le compte du client et toutes ses données (droit à l'effacement). */
  app.delete('/clients/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    await ownedClient(coach.id, id);
    await db.delete(users).where(eq(users.id, id));
    return { ok: true };
  });

  /** Nouveau lien d'invitation (compte pas encore créé) ou de mot de passe oublié. L'ancien lien est annulé. */
  app.post('/clients/:id/access-link', async (req): Promise<AccessLink> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const { client } = await ownedClient(coach.id, id);
    if (client.status === 'archived') throw badRequest("Ce client est archivé : réactive-le d'abord.");
    const kind = client.status === 'invited' ? 'invite' : 'reset';
    const token = await issueAccessToken(id, kind);
    return { path: accessPath(kind, token), kind, expiresInDays: kind === 'invite' ? 30 : 3 };
  });

  /* ───────── Séances faites ───────── */

  app.get('/clients/:id/logs', async (req): Promise<LogListItem[]> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    await ownedClient(coach.id, id);
    return listLogs(coach.id, id);
  });

  const logParams = z.object({ id: z.uuid(), logId: z.uuid() });

  app.get('/clients/:id/logs/:logId', async (req): Promise<LogDetail> => {
    const coach = requireCoach(req);
    const { id, logId } = logParams.parse(req.params);
    await ownedClient(coach.id, id);
    return logDetail(coach, id, logId);
  });

  app.post('/clients/:id/logs/:logId/comments', async (req): Promise<CommentDto[]> => {
    const coach = requireCoach(req);
    const { id, logId } = logParams.parse(req.params);
    const body = z.object({ body: z.string().trim().min(1, 'Écris ton message.').max(2000) }).parse(req.body);
    await ownedClient(coach.id, id);
    return addComment(coach, id, logId, body.body);
  });

  /* ───────── Statistiques et charges de référence ───────── */

  app.get('/clients/:id/stats', async (req): Promise<ClientStats> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    await ownedClient(coach.id, id);
    return clientStats(id);
  });

  app.get('/clients/:id/one-rms', async (req): Promise<OneRmDto[]> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    await ownedClient(coach.id, id);
    return listOneRms(id);
  });

  /** Le coach saisit un test (charge × répétitions → 1RM estimé avec sa formule) ou un 1RM mesuré. */
  app.post('/clients/:id/one-rms', async (req): Promise<OneRmDto[]> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = z
      .object({
        exerciseId: z.uuid(),
        loadKg: z.number().positive().max(1000),
        reps: z.number().int().min(1).max(12, 'Au-delà de 12 répétitions, l’estimation n’est plus fiable.'),
        measuredOn: z.iso.date().optional(),
      })
      .parse(req.body);
    await ownedClient(coach.id, id);
    const [exercise] = await db
      .select({ id: exercises.id })
      .from(exercises)
      .where(and(eq(exercises.id, body.exerciseId), eq(exercises.coachId, coach.id)));
    if (!exercise) throw notFound('Exercice introuvable.');
    const valueKg = estimate1Rm(body.loadKg, body.reps);
    if (valueKg === null) throw badRequest('Ce test ne permet pas de calculer un 1RM.');
    await db.insert(oneRms).values({ clientId: id, exerciseId: body.exerciseId, valueKg, testLoadKg: body.loadKg, testReps: body.reps, measuredOn: body.measuredOn ?? todayIso() });
    return listOneRms(id);
  });

  app.delete('/clients/:id/one-rms/:logId', async (req): Promise<OneRmDto[]> => {
    const coach = requireCoach(req);
    const { id, logId: oneRmId } = logParams.parse(req.params);
    await ownedClient(coach.id, id);
    await db.delete(oneRms).where(and(eq(oneRms.id, oneRmId), eq(oneRms.clientId, id)));
    return listOneRms(id);
  });

  /* ───────── Formulaires envoyés à ce client ───────── */

  app.get('/clients/:id/forms', async (req): Promise<FormAssignmentSummary[]> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    await ownedClient(coach.id, id);
    const rows = await db
      .select()
      .from(formAssignments)
      .where(and(eq(formAssignments.clientId, id), eq(formAssignments.coachId, coach.id)))
      .orderBy(desc(formAssignments.createdAt));
    return rows.map(toAssignmentSummary);
  });
}
