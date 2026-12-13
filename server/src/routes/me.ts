import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ClientStats, CommentDto, FormAssignmentDto, FormAssignmentSummary, HistoryItem, LogDetail, RecordDto, LogListItem, MyHome, MyWeek, ServerLog } from '../../../shared/api.ts';
import { planDates, scheduleSchema, type Schedule } from '../../../shared/schedule.ts';
import { addDays, daysBetween, todayIso, weekDates } from '../../../shared/dates.ts';
import { answersSchema } from '../../../shared/forms.ts';
import { logUpsertSchema } from '../../../shared/log.ts';
import { allItems } from '../../../shared/workout.ts';
import { db } from '../db/client.ts';
import { bodyWeights, comments, exercises, formAssignments, programWeeks, programs, users, workoutLogs, workouts } from '../db/schema.ts';
import { endSession, requireClient, verifyPassword } from '../lib/auth.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { assignAutomaticForms } from '../services/accounts.ts';
import { saveAnswers, toAssignmentDto, toAssignmentSummary } from '../services/forms.ts';
import { imageUrlOf } from './coach-library.ts';
import { addComment, listLogs, logDetail, sessionTitle, toServerLog, upsertLog } from '../services/logs.ts';
import { clientHistory, clientInsights, clientStats, previousPerformances, referenceOneRms } from '../services/stats.ts';

const idParam = z.object({ id: z.uuid() });

export async function meRoutes(app: FastifyInstance): Promise<void> {
  /**
   * Tout ce qu'il faut pour utiliser l'app, en une seule réponse : le téléphone la garde
   * en mémoire, et le client peut faire n'importe quelle séance envoyée même sans réseau.
   */
  app.get('/home', async (req): Promise<MyHome> => {
    const client = requireClient(req);
    await assignAutomaticForms(db, client.coachId, client.id, 'weekly');

    const [[coach], [me], [program], forms, replies, previous, oneRms, insights] = await Promise.all([
      db.select({ firstName: users.firstName }).from(users).where(eq(users.id, client.coachId)),
      db.select({ settings: users.settings }).from(users).where(eq(users.id, client.id)),
      db
        .select()
        .from(programs)
        .where(and(eq(programs.clientId, client.id), eq(programs.status, 'active'))),
      db
        .select()
        .from(formAssignments)
        .where(and(eq(formAssignments.clientId, client.id), eq(formAssignments.status, 'pending')))
        .orderBy(asc(formAssignments.createdAt)),
      db
        .select({ logId: comments.logId, body: comments.body, at: comments.createdAt, snapshot: workoutLogs.snapshot })
        .from(comments)
        .innerJoin(workoutLogs, eq(workoutLogs.id, comments.logId))
        .where(and(eq(workoutLogs.clientId, client.id), ne(comments.authorId, client.id), isNull(comments.readAt)))
        .orderBy(desc(comments.createdAt))
        .limit(20),
      previousPerformances(client.id),
      referenceOneRms(client.id),
      clientInsights(client.id),
    ]);
    const closed = new Set(me?.settings.closed ?? []);
    // Bilans automatiques : seulement le dernier, les semaines sautées ne s'empilent pas (elles restent dans le profil).
    // Ceux que le coach envoie à la main (sans période) sont tous montrés.
    const latest = [...new Map(forms.map((f) => [f.templateId && f.periodKey ? f.templateId : f.id, f])).values()];

    let programDto: MyHome['program'] = null;
    const library: MyHome['exercises'] = {};
    if (program?.startDate) {
      const allWeeks = await db.select().from(programWeeks).where(eq(programWeeks.programId, program.id)).orderBy(asc(programWeeks.position));
      const published = allWeeks.filter((w) => w.publishedAt);
      const weekIds = published.map((w) => w.id);
      const sessions = weekIds.length
        ? await db
            .select({ workout: workouts, log: workoutLogs })
            .from(workouts)
            .leftJoin(workoutLogs, and(eq(workoutLogs.workoutId, workouts.id), eq(workoutLogs.clientId, client.id)))
            .where(inArray(workouts.weekId, weekIds))
            .orderBy(asc(workouts.position))
        : [];
      const startDate = program.startDate;
      const weeks: MyWeek[] = published.map((w) => ({
        id: w.id,
        position: w.position,
        note: w.note,
        ...weekDates(startDate, w.position),
        workouts: sessions
          .filter((s) => s.workout.weekId === w.id)
          .map(({ workout, log }) => ({
            id: workout.id,
            position: workout.position,
            title: workout.title,
            // Une séance déjà terminée s'affiche telle qu'elle était prescrite ce jour-là.
            content: log?.status === 'done' ? log.snapshot.content : workout.content,
            itemCount: workout.itemCount,
            log: log ? toServerLog(log) : null,
          })),
      }));
      programDto = { id: program.id, title: program.title, startDate, weeksCount: allWeeks.length, weeks, schedule: program.schedule ?? null };

      const exerciseIds = new Set<string>();
      for (const s of sessions) for (const item of allItems(s.workout.content)) for (const line of item.lines) if (line.exerciseId) exerciseIds.add(line.exerciseId);
      if (exerciseIds.size) {
        const rows = await db
          .select({ id: exercises.id, videoUrl: exercises.videoUrl, cues: exercises.cues, imageAt: exercises.imageAt, bankId: exercises.bankId })
          .from(exercises)
          .where(inArray(exercises.id, [...exerciseIds]));
        for (const e of rows) if (e.videoUrl || e.cues || e.imageAt || e.bankId) library[e.id] = { videoUrl: e.videoUrl, imageUrl: imageUrlOf(e), bankId: e.bankId ?? '', cues: e.cues };
      }
    }

    return {
      today: todayIso(),
      coachFirstName: coach?.firstName ?? 'Ton coach',
      unit: me?.settings.unit ?? 'kg',
      program: programDto,
      insights,
      previous,
      oneRms,
      exercises: library,
      pendingForms: latest.filter((f) => !closed.has(`form:${f.id}`)).map(toAssignmentSummary),
      askDays: !!program && !program.schedule && !closed.has(`days:${program.id}`),
      replies: replies.map((r) => ({ logId: r.logId, title: sessionTitle(r.snapshot), body: r.body, at: r.at.toISOString() })),
    };
  });

  /** Le client ferme un message de son accueil (bilan, réponse du coach, « Choisis tes jours ») : il ne revient plus. */
  app.post('/notices/close', async (req) => {
    const client = requireClient(req);
    const { kind, id } = z.object({ kind: z.enum(['form', 'reply', 'days']), id: z.uuid() }).parse(req.body);
    if (kind === 'reply') {
      // Une réponse fermée est une réponse lue ; elle reste sous la séance.
      const own = db.select({ id: workoutLogs.id }).from(workoutLogs).where(and(eq(workoutLogs.id, id), eq(workoutLogs.clientId, client.id)));
      await db
        .update(comments)
        .set({ readAt: new Date() })
        .where(and(inArray(comments.logId, own), ne(comments.authorId, client.id), isNull(comments.readAt)));
      return { ok: true };
    }
    await db.transaction(async (tx) => {
      const [row] = await tx.select({ settings: users.settings }).from(users).where(eq(users.id, client.id)).for('update');
      const closed = [...new Set([...(row.settings.closed ?? []), `${kind}:${id}`])].slice(-50);
      await tx.update(users).set({ settings: { ...row.settings, closed } }).where(eq(users.id, client.id));
    });
    return { ok: true };
  });

  /** Réglages du client : l'unité de ses charges. */
  app.put('/settings', async (req) => {
    const client = requireClient(req);
    const body = z.object({ unit: z.enum(['kg', 'lb']) }).parse(req.body);
    await db.update(users).set({ settings: sql`${users.settings} || ${JSON.stringify(body)}::jsonb` }).where(eq(users.id, client.id));
    return { ok: true };
  });

  /* ───────── Planning ───────── */

  /** Le client choisit quand il commence et comment il s'entraîne (jours fixes ou à la suite). Les séances déplacées sont oubliées. */
  app.put('/schedule', async (req) => {
    const client = requireClient(req);
    const body = z.object({ startDate: z.iso.date(), schedule: scheduleSchema.omit({ moves: true }) }).parse(req.body);
    if (body.schedule.mode === 'fixed' && !body.schedule.days.length) throw badRequest('Choisis au moins un jour.');
    const program = await activeProgram(client.id);
    await db
      .update(programs)
      .set({ startDate: body.startDate, schedule: { ...body.schedule, moves: {} }, updatedAt: new Date() })
      .where(eq(programs.id, program.id));
    return { ok: true };
  });

  /** Déplacer une séance à un autre jour, et éventuellement décaler d'autant les séances suivantes pas encore faites. */
  app.put('/workouts/:id/date', async (req) => {
    const client = requireClient(req);
    const { id } = idParam.parse(req.params);
    const body = z.object({ date: z.iso.date(), shiftFollowing: z.boolean().default(false) }).parse(req.body);
    const program = await activeProgram(client.id);
    if (!program.startDate) throw badRequest("Ton programme n'a pas encore de date de début.");
    const weeks = await db.select().from(programWeeks).where(eq(programWeeks.programId, program.id));
    const published = weeks.filter((w) => w.publishedAt);
    const rows = published.length
      ? await db
          .select({ id: workouts.id, weekId: workouts.weekId, position: workouts.position, itemCount: workouts.itemCount, status: workoutLogs.status })
          .from(workouts)
          .leftJoin(workoutLogs, and(eq(workoutLogs.workoutId, workouts.id), eq(workoutLogs.clientId, client.id)))
          .where(inArray(workouts.weekId, published.map((w) => w.id)))
      : [];
    if (!rows.some((r) => r.id === id)) throw notFound('Séance introuvable.');
    const schedule: Schedule = scheduleSchema.parse(program.schedule ?? {});
    const plan = planDates(program.startDate, published.map((w) => ({ position: w.position, workouts: rows.filter((r) => r.weekId === w.id) })), program.schedule ?? null);
    const moves = { ...schedule.moves, [id]: body.date };
    if (body.shiftFollowing && plan[id]) {
      const delta = daysBetween(plan[id], body.date);
      for (const r of rows) {
        if (r.id === id || r.status === 'done' || !plan[r.id] || plan[r.id] <= plan[id]) continue;
        moves[r.id] = addDays(plan[r.id], delta);
      }
    }
    await db.update(programs).set({ schedule: { ...schedule, mode: program.schedule ? schedule.mode : 'fixed', moves }, updatedAt: new Date() }).where(eq(programs.id, program.id));
    return { ok: true };
  });

  /* ───────── Séances ───────── */

  app.put('/workouts/:id/log', async (req): Promise<ServerLog> => {
    const client = requireClient(req);
    const { id } = idParam.parse(req.params);
    return upsertLog(client, id, logUpsertSchema.parse(req.body));
  });

  /** Abandonner une séance commencée par erreur (une séance terminée ne s'efface pas d'ici). */
  app.delete('/workouts/:id/log', async (req) => {
    const client = requireClient(req);
    const { id } = idParam.parse(req.params);
    const [row] = await db
      .select({ id: workoutLogs.id, status: workoutLogs.status })
      .from(workoutLogs)
      .where(and(eq(workoutLogs.workoutId, id), eq(workoutLogs.clientId, client.id)));
    if (row?.status === 'done') throw conflict('Cette séance est terminée : tu peux la modifier, pas la supprimer.');
    if (row) await db.delete(workoutLogs).where(eq(workoutLogs.id, row.id));
    return { ok: true };
  });

  app.get('/logs', async (req): Promise<LogListItem[]> => {
    const client = requireClient(req);
    return listLogs(client.id, client.id);
  });

  app.get('/logs/:id', async (req): Promise<LogDetail> => {
    const client = requireClient(req);
    return logDetail(client, client.id, idParam.parse(req.params).id);
  });

  app.post('/logs/:id/comments', async (req): Promise<CommentDto[]> => {
    const client = requireClient(req);
    const body = z.object({ body: z.string().trim().min(1, 'Écris ton message.').max(2000) }).parse(req.body);
    return addComment(client, client.id, idParam.parse(req.params).id, body.body);
  });

  /* ───────── Progrès ───────── */

  app.get('/stats', async (req): Promise<ClientStats> => clientStats(requireClient(req).id));

  app.get('/history', async (req): Promise<HistoryItem[]> => clientHistory(requireClient(req).id));

  app.get('/records', async (req): Promise<RecordDto[]> => (await clientInsights(requireClient(req).id, 40)).records);

  app.put('/weights', async (req) => {
    const client = requireClient(req);
    const body = z.object({ on: z.iso.date(), kg: z.number().min(20, 'Poids trop bas.').max(400, 'Poids trop élevé.') }).parse(req.body);
    if (body.on > todayIso()) throw badRequest('La date ne peut pas être dans le futur.');
    await db
      .insert(bodyWeights)
      .values({ clientId: client.id, measuredOn: body.on, weightKg: body.kg })
      .onConflictDoUpdate({ target: [bodyWeights.clientId, bodyWeights.measuredOn], set: { weightKg: body.kg } });
    return { ok: true };
  });

  app.delete('/weights/:on', async (req) => {
    const client = requireClient(req);
    const { on } = z.object({ on: z.iso.date() }).parse(req.params);
    await db.delete(bodyWeights).where(and(eq(bodyWeights.clientId, client.id), eq(bodyWeights.measuredOn, on)));
    return { ok: true };
  });

  /* ───────── Formulaires ───────── */

  app.get('/forms', async (req): Promise<FormAssignmentSummary[]> => {
    const client = requireClient(req);
    const rows = await db.select().from(formAssignments).where(eq(formAssignments.clientId, client.id)).orderBy(desc(formAssignments.createdAt)).limit(100);
    return rows.map(toAssignmentSummary);
  });

  app.get('/forms/:id', async (req): Promise<FormAssignmentDto> => {
    const client = requireClient(req);
    const [row] = await db
      .select()
      .from(formAssignments)
      .where(and(eq(formAssignments.id, idParam.parse(req.params).id), eq(formAssignments.clientId, client.id)));
    if (!row) throw notFound('Formulaire introuvable.');
    return toAssignmentDto(row);
  });

  app.put('/forms/:id', async (req): Promise<FormAssignmentDto> => {
    const client = requireClient(req);
    const body = z.object({ answers: answersSchema, submit: z.boolean().default(false) }).parse(req.body);
    return saveAnswers(client.id, idParam.parse(req.params).id, body.answers, body.submit);
  });

  /* ───────── Mes données (RGPD) ───────── */

  /** Export complet des données du client, dans un format lisible par une machine. */
  app.get('/export', async (req, reply) => {
    const client = requireClient(req);
    const [logs, weights, forms, authored] = await Promise.all([
      db.select().from(workoutLogs).where(and(eq(workoutLogs.clientId, client.id), isNotNull(workoutLogs.finishedAt))).orderBy(asc(workoutLogs.finishedAt)),
      db.select().from(bodyWeights).where(eq(bodyWeights.clientId, client.id)).orderBy(asc(bodyWeights.measuredOn)),
      db.select().from(formAssignments).where(eq(formAssignments.clientId, client.id)),
      db.select({ body: comments.body, createdAt: comments.createdAt }).from(comments).where(eq(comments.authorId, client.id)),
    ]);
    reply.header('Content-Disposition', 'attachment; filename="mes-donnees.json"');
    return {
      exporteLe: new Date().toISOString(),
      compte: { prenom: client.firstName, nom: client.lastName, email: client.email },
      seances: logs.map((l) => ({ seance: sessionTitle(l.snapshot), programme: l.snapshot.programTitle, semaine: l.snapshot.weekPosition, debut: l.startedAt, fin: l.finishedAt, dureeSecondes: l.durationS, ressenti: l.sessionRpe, note: l.clientNote, prescription: l.snapshot.content, realise: l.data })),
      poids: weights.map((w) => ({ date: w.measuredOn, kg: w.weightKg })),
      formulaires: forms.map((f) => ({ nom: f.name, envoyeLe: f.createdAt, reponduLe: f.submittedAt, questions: f.schema, reponses: f.answers })),
      messages: authored,
    };
  });

  /** Suppression définitive du compte et de toutes les données, confirmée par le mot de passe. */
  app.post('/delete-account', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const client = requireClient(req);
    const body = z.object({ password: z.string().max(200) }).parse(req.body);
    const [row] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, client.id));
    if (!(await verifyPassword(body.password, row?.passwordHash ?? null))) throw badRequest("Le mot de passe n'est pas le bon.", 'bad_credentials');
    await endSession(req, reply);
    await db.delete(users).where(eq(users.id, client.id));
    return { ok: true };
  });
}

async function activeProgram(clientId: string) {
  const [program] = await db
    .select()
    .from(programs)
    .where(and(eq(programs.clientId, clientId), eq(programs.status, 'active')));
  if (!program) throw notFound("Tu n'as pas de programme en cours.");
  return program;
}
