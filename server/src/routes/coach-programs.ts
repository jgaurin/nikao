import { and, eq, gt, gte, lt, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ProgramDto, ProgramSummary } from '../../../shared/api.ts';
import { progressSchema } from '../../../shared/progress.ts';
import { emptyContent, workoutContentSchema } from '../../../shared/workout.ts';
import { db } from '../db/client.ts';
import { programWeeks, programs, workouts } from '../db/schema.ts';
import { ownedClient, requireCoach } from '../lib/auth.ts';
import { badRequest, conflict } from '../lib/errors.ts';
import {
  addWeek,
  copyWeek,
  copyWorkout,
  createProgram,
  giveProgram,
  listPrograms,
  loadProgram,
  ownedProgram,
  ownedWeek,
  ownedWorkout,
  programHasLogs,
  renumberWorkouts,
  saveWorkout,
  workoutHasLog,
} from '../services/programs.ts';

const idParam = z.object({ id: z.uuid() });
const isoDate = z.iso.date();
/** Où copier une semaine ou une séance, et comment la faire évoluer (rien par défaut). */
const copyTargets = z
  .object({ weekIds: z.array(z.uuid()).max(52).default([]), addNew: z.boolean().default(false), progress: progressSchema.nullable().default(null) })
  .refine((b) => b.weekIds.length > 0 || b.addNew, 'Choisis au moins une semaine.');
const title = z.string().trim().min(1, 'Donne un nom au programme.').max(120);

export async function coachProgramRoutes(app: FastifyInstance): Promise<void> {
  app.get('/programs', async (req): Promise<ProgramSummary[]> => {
    const coach = requireCoach(req);
    const query = z.object({ status: z.literal('template').optional(), clientId: z.uuid().optional() }).parse(req.query);
    return listPrograms(coach.id, query);
  });

  app.post('/programs', async (req): Promise<{ id: string }> => {
    const coach = requireCoach(req);
    const body = z
      .object({
        clientId: z.uuid().nullable().default(null),
        title,
        startDate: isoDate.nullable().default(null),
        weeksCount: z.number().int().min(1).max(52).default(8),
        workoutsPerWeek: z.number().int().min(1).max(14).default(3),
        sourceProgramId: z.uuid().nullable().default(null),
      })
      .parse(req.body);
    if (body.clientId) {
      await ownedClient(coach.id, body.clientId);
      if (!body.startDate) throw badRequest('Choisis la date de début du programme.');
    }
    const id = await db.transaction((tx) => createProgram(tx, coach.id, body));
    return { id };
  });

  app.get('/programs/:id', async (req): Promise<ProgramDto> => {
    const coach = requireCoach(req);
    return loadProgram(coach.id, idParam.parse(req.params).id);
  });

  app.patch('/programs/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = z
      .object({ title: title.optional(), startDate: isoDate.optional(), status: z.enum(['active', 'archived']).optional(), publishAll: z.boolean().optional() })
      .parse(req.body);
    const program = await ownedProgram(coach.id, id);
    if (program.status === 'template' && (body.status || body.startDate || body.publishAll)) throw badRequest("Un modèle n'a ni date ni statut.");
    await db.transaction(async (tx) => {
      if (body.status === 'active' && program.clientId) {
        await tx
          .update(programs)
          .set({ status: 'archived' })
          .where(and(eq(programs.clientId, program.clientId), eq(programs.status, 'active'), ne(programs.id, id)));
      }
      await tx
        .update(programs)
        .set({ ...(body.title && { title: body.title }), ...(body.startDate && { startDate: body.startDate }), ...(body.status && { status: body.status }), updatedAt: new Date() })
        .where(eq(programs.id, id));
      if (body.publishAll) {
        // On n'envoie que les semaines qui contiennent au moins une séance préparée.
        await tx
          .update(programWeeks)
          .set({ publishedAt: new Date() })
          .where(
            sql`program_weeks.program_id = ${id} and program_weeks.published_at is null and exists (select 1 from workouts s where s.week_id = program_weeks.id and s.item_count > 0)`,
          );
      }
    });
    return { ok: true };
  });

  app.delete('/programs/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const program = await ownedProgram(coach.id, id);
    if (program.status !== 'template' && (await programHasLogs(db, id))) {
      // Des séances ont été faites : on garde l'historique du client.
      await db.update(programs).set({ status: 'archived', updatedAt: new Date() }).where(eq(programs.id, id));
      return { ok: true, archived: true };
    }
    await db.delete(programs).where(eq(programs.id, id));
    return { ok: true, archived: false };
  });

  /** Enregistre un programme (ou un modèle) comme nouveau modèle réutilisable. */
  app.post('/programs/:id/template', async (req): Promise<{ id: string }> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = z.object({ title }).parse(req.body);
    const newId = await db.transaction((tx) => createProgram(tx, coach.id, { clientId: null, title: body.title, startDate: null, weeksCount: 1, workoutsPerWeek: 1, sourceProgramId: id }));
    return { id: newId };
  });

  /** Donne ce programme (ou ce modèle) à un ou plusieurs clients : une copie indépendante chacun. */
  app.post('/programs/:id/give', async (req): Promise<{ clientId: string; programId: string }[]> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = z
      .object({ clientIds: z.array(z.uuid()).min(1, 'Choisis au moins un client.').max(100), startDate: isoDate, title: title.optional(), publish: z.boolean().default(false) })
      .parse(req.body);
    return giveProgram(coach.id, id, body);
  });

  /** Copie une séance dans d'autres semaines (dans une place vide, sinon à la fin : rien n'est écrasé). */
  app.post('/workouts/:id/copy', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    return copyWorkout(coach.id, id, copyTargets.parse(req.body));
  });

  /** Copie une semaine dans d'autres : ses séances y remplacent celles du même numéro, avec une progression au choix. */
  app.post('/weeks/:id/copy', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    return copyWeek(coach.id, id, copyTargets.parse(req.body));
  });

  app.post('/programs/:id/weeks', async (req): Promise<{ id: string }> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const weekId = await db.transaction((tx) => addWeek(tx, coach.id, id));
    return { id: weekId };
  });

  app.patch('/weeks/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = z.object({ published: z.boolean().optional(), note: z.string().trim().max(500).optional() }).parse(req.body);
    const { week, program } = await ownedWeek(coach.id, id);
    if (body.published && program.status === 'template') throw badRequest("Un modèle ne s'envoie pas : crée d'abord un programme pour un client.");
    await db
      .update(programWeeks)
      .set({
        ...(body.note !== undefined && { note: body.note }),
        ...(body.published !== undefined && { publishedAt: body.published ? (week.publishedAt ?? new Date()) : null }),
      })
      .where(eq(programWeeks.id, id));
    return { ok: true };
  });

  /** Supprime la dernière semaine d'un programme (jamais une semaine déjà commencée par le client). */
  /** Supprime n'importe quelle semaine ; les suivantes remontent d'un cran (leurs dates aussi). */
  app.delete('/weeks/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const { week, program } = await ownedWeek(coach.id, id);
    await db.transaction(async (tx) => {
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(programWeeks).where(eq(programWeeks.programId, program.id));
      if (count.n <= 1) throw badRequest('Un programme garde au moins une semaine.');
      // Ni cette semaine ni les suivantes ne doivent avoir de séance faite : leurs dates vont changer.
      const touched = await tx
        .select({ id: workouts.id })
        .from(workouts)
        .innerJoin(programWeeks, eq(programWeeks.id, workouts.weekId))
        .where(and(eq(programWeeks.programId, program.id), gte(programWeeks.position, week.position)));
      for (const s of touched) if (await workoutHasLog(tx, s.id)) throw conflict('Le client a déjà fait une séance de cette semaine ou d’une suivante : elle ne peut plus être supprimée.');
      await tx.delete(programWeeks).where(eq(programWeeks.id, id));
      // En deux temps, pour ne jamais avoir deux semaines au même numéro.
      const later = and(eq(programWeeks.programId, program.id), gt(programWeeks.position, week.position));
      await tx.update(programWeeks).set({ position: sql`-${programWeeks.position}` }).where(later);
      await tx.update(programWeeks).set({ position: sql`-${programWeeks.position} - 1` }).where(and(eq(programWeeks.programId, program.id), lt(programWeeks.position, 0)));
    });
    return { ok: true };
  });

  app.post('/weeks/:id/workouts', async (req): Promise<{ id: string }> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const { program } = await ownedWeek(coach.id, id);
    const [row] = await db.select({ n: sql<number>`coalesce(max(${workouts.position}), 0)::int` }).from(workouts).where(eq(workouts.weekId, id));
    if (row.n >= 14) throw badRequest('Une semaine contient au maximum 14 séances.');
    const [created] = await db.insert(workouts).values({ programId: program.id, weekId: id, position: row.n + 1, content: emptyContent() }).returning({ id: workouts.id });
    return { id: created.id };
  });

  app.put('/workouts/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = z.object({ title: z.string().trim().max(80).default(''), content: workoutContentSchema }).parse(req.body);
    return saveWorkout(coach.id, id, body);
  });

  app.delete('/workouts/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const { workout } = await ownedWorkout(coach.id, id);
    await db.transaction(async (tx) => {
      if (await workoutHasLog(tx, id)) throw conflict('Le client a déjà commencé cette séance : elle ne peut plus être supprimée.');
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(workouts).where(eq(workouts.weekId, workout.weekId));
      if (count.n <= 1) throw badRequest('Une semaine garde au moins une séance.');
      await tx.delete(workouts).where(eq(workouts.id, id));
      await renumberWorkouts(tx, workout.weekId);
    });
    return { ok: true };
  });

  /** Programmes d'où importer une séance : programmes en cours et modèles. */
  app.get('/program-targets', async (req): Promise<ProgramSummary[]> => {
    const coach = requireCoach(req);
    const all = await listPrograms(coach.id, {});
    return all.filter((p) => p.status !== 'archived');
  });
}
