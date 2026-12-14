import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { ProgramDto, ProgramSummary, WeekDto } from '../../../shared/api.ts';
import { allItems, cloneBlock, countItems, emptyContent, type WorkoutContent } from '../../../shared/workout.ts';
import { bankIdFor } from '../../../shared/bank.ts';
import { progressContent, type Progress } from '../../../shared/progress.ts';
import { db, type DbOrTx } from '../db/client.ts';
import { exercises, programWeeks, programs, users, workoutLogs, workouts } from '../db/schema.ts';
import { ownedClient } from '../lib/auth.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { previousPerformances } from './stats.ts';

/* ───────── Appartenance : un coach ne touche qu'à ses programmes ───────── */

export async function ownedProgram(coachId: string, programId: string, tx: DbOrTx = db) {
  const [row] = await tx
    .select()
    .from(programs)
    .where(and(eq(programs.id, programId), eq(programs.coachId, coachId)));
  if (!row) throw notFound('Programme introuvable.');
  return row;
}

export async function ownedWeek(coachId: string, weekId: string, tx: DbOrTx = db) {
  const [row] = await tx
    .select({ week: programWeeks, program: programs })
    .from(programWeeks)
    .innerJoin(programs, eq(programs.id, programWeeks.programId))
    .where(and(eq(programWeeks.id, weekId), eq(programs.coachId, coachId)));
  if (!row) throw notFound('Semaine introuvable.');
  return row;
}

export async function ownedWorkout(coachId: string, workoutId: string, tx: DbOrTx = db) {
  const [row] = await tx
    .select({ workout: workouts, program: programs })
    .from(workouts)
    .innerJoin(programs, eq(programs.id, workouts.programId))
    .where(and(eq(workouts.id, workoutId), eq(programs.coachId, coachId)));
  if (!row) throw notFound('Séance introuvable.');
  return row;
}

const touch = (tx: DbOrTx, programId: string) => tx.update(programs).set({ updatedAt: new Date() }).where(eq(programs.id, programId));

/* ───────── Exercices : le nom écrit par le coach fait foi ───────── */

/**
 * Rattache chaque ligne à un exercice de la bibliothèque d'après son nom, et crée ceux
 * qui n'existent pas encore : la bibliothèque se construit toute seule, et les statistiques
 * suivent un exercice d'un programme à l'autre.
 */
export async function resolveExercises(tx: DbOrTx, coachId: string, content: WorkoutContent): Promise<WorkoutContent> {
  const lines = allItems(content).flatMap((item) => item.lines);
  for (const line of lines) if (!line.name.trim()) line.exerciseId = null;
  const named = lines.filter((l) => l.name.trim());
  if (!named.length) return content;

  const known = await tx.select({ id: exercises.id, name: exercises.name }).from(exercises).where(eq(exercises.coachId, coachId));
  const byName = new Map(known.map((e) => [e.name.toLowerCase(), e.id]));
  const key = (name: string) => name.trim().toLowerCase();

  const missing = new Map<string, string>();
  for (const line of named) if (!byName.has(key(line.name))) missing.set(key(line.name), line.name.trim());
  if (missing.size) {
    await tx
      .insert(exercises)
      .values([...missing.values()].map((name) => ({ coachId, name, bankId: bankIdFor(name) })))
      .onConflictDoNothing();
    const created = await tx
      .select({ id: exercises.id, name: exercises.name })
      .from(exercises)
      .where(and(eq(exercises.coachId, coachId), inArray(sql`lower(${exercises.name})`, [...missing.keys()])));
    for (const e of created) byName.set(e.name.toLowerCase(), e.id);
  }
  for (const line of named) line.exerciseId = byName.get(key(line.name)) ?? null;
  return content;
}

/* ───────── Lecture ───────── */

export async function loadProgram(coachId: string, programId: string): Promise<ProgramDto> {
  const program = await ownedProgram(coachId, programId);
  const [weeks, sessions, logs, client, previous] = await Promise.all([
    db.select().from(programWeeks).where(eq(programWeeks.programId, programId)).orderBy(asc(programWeeks.position)),
    db.select().from(workouts).where(eq(workouts.programId, programId)).orderBy(asc(workouts.position)),
    program.clientId
      ? db
          .select({ workoutId: workoutLogs.workoutId, status: workoutLogs.status })
          .from(workoutLogs)
          .innerJoin(workouts, eq(workouts.id, workoutLogs.workoutId))
          .where(and(eq(workouts.programId, programId), eq(workoutLogs.clientId, program.clientId)))
      : Promise.resolve([]),
    program.clientId ? db.select({ firstName: users.firstName, lastName: users.lastName, settings: users.settings }).from(users).where(eq(users.id, program.clientId)) : Promise.resolve([]),
    program.clientId ? previousPerformances(program.clientId) : Promise.resolve({}),
  ]);
  const logByWorkout = new Map(logs.map((l) => [l.workoutId, l.status]));
  const weekDtos: WeekDto[] = weeks.map((w) => ({
    id: w.id,
    position: w.position,
    publishedAt: w.publishedAt?.toISOString() ?? null,
    note: w.note,
    workouts: sessions
      .filter((s) => s.weekId === w.id)
      .map((s) => ({
        id: s.id,
        weekId: s.weekId,
        position: s.position,
        title: s.title,
        content: s.content,
        itemCount: s.itemCount,
        logStatus: logByWorkout.get(s.id) ?? null,
        updatedAt: s.updatedAt.toISOString(),
      })),
  }));
  return {
    id: program.id,
    title: program.title,
    status: program.status,
    clientId: program.clientId,
    clientName: client[0] ? `${client[0].firstName} ${client[0].lastName}`.trim() : null,
    clientUnit: client[0]?.settings.unit ?? 'kg',
    startDate: program.startDate,
    weeks: weekDtos,
    previous,
    updatedAt: program.updatedAt.toISOString(),
  };
}

export async function listPrograms(coachId: string, filter: { status?: 'template'; clientId?: string }): Promise<ProgramSummary[]> {
  const where = [eq(programs.coachId, coachId)];
  if (filter.status) where.push(eq(programs.status, filter.status));
  if (filter.clientId) where.push(eq(programs.clientId, filter.clientId));
  const rows = await db
    .select({
      id: programs.id,
      title: programs.title,
      status: programs.status,
      clientId: programs.clientId,
      firstName: users.firstName,
      lastName: users.lastName,
      startDate: programs.startDate,
      updatedAt: programs.updatedAt,
      weeksCount: sql<number>`(select count(*)::int from program_weeks w where w.program_id = programs.id)`,
      workoutsCount: sql<number>`(select count(*)::int from workouts s where s.program_id = programs.id and s.item_count > 0)`,
    })
    .from(programs)
    .leftJoin(users, eq(users.id, programs.clientId))
    .where(and(...where))
    .orderBy(desc(programs.updatedAt));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    status: r.status,
    clientId: r.clientId,
    clientName: r.clientId ? `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim() : null,
    startDate: r.startDate,
    weeksCount: r.weeksCount,
    workoutsCount: r.workoutsCount,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

/* ───────── Création et copies ───────── */

export type NewProgram = {
  clientId: string | null;
  title: string;
  startDate: string | null;
  weeksCount: number;
  workoutsPerWeek: number;
  /** Programme ou modèle à recopier (ses semaines et ses séances). */
  sourceProgramId?: string | null;
};

export async function createProgram(tx: DbOrTx, coachId: string, input: NewProgram): Promise<string> {
  if (input.clientId) {
    // Un seul programme en cours par client : l'ancien passe dans l'historique.
    await tx
      .update(programs)
      .set({ status: 'archived', updatedAt: new Date() })
      .where(and(eq(programs.clientId, input.clientId), eq(programs.coachId, coachId), eq(programs.status, 'active')));
  }
  const [program] = await tx
    .insert(programs)
    .values({ coachId, clientId: input.clientId, title: input.title, startDate: input.clientId ? input.startDate : null, status: input.clientId ? 'active' : 'template' })
    .returning({ id: programs.id });

  if (input.sourceProgramId) {
    const source = await ownedProgram(coachId, input.sourceProgramId, tx);
    // Le mot écrit pour un client ne suit pas chez un autre.
    const keepNotes = source.clientId === null || source.clientId === input.clientId;
    // Dans une transaction, les requêtes se suivent (une seule connexion).
    const srcWeeks = await tx.select().from(programWeeks).where(eq(programWeeks.programId, input.sourceProgramId)).orderBy(asc(programWeeks.position));
    const srcWorkouts = await tx.select().from(workouts).where(eq(workouts.programId, input.sourceProgramId)).orderBy(asc(workouts.position));
    for (const week of srcWeeks) {
      const [created] = await tx.insert(programWeeks).values({ programId: program.id, position: week.position, note: keepNotes ? week.note : '' }).returning({ id: programWeeks.id });
      const rows = srcWorkouts
        .filter((w) => w.weekId === week.id)
        .map((w) => ({ programId: program.id, weekId: created.id, position: w.position, title: w.title, content: w.content, itemCount: w.itemCount }));
      if (rows.length) await tx.insert(workouts).values(rows);
    }
    if (srcWeeks.length) return program.id;
  }

  for (let position = 1; position <= input.weeksCount; position++) {
    await insertEmptyWeek(tx, program.id, position, input.workoutsPerWeek);
  }
  return program.id;
}

async function insertEmptyWeek(tx: DbOrTx, programId: string, position: number, workoutsCount: number): Promise<string> {
  const [week] = await tx.insert(programWeeks).values({ programId, position }).returning({ id: programWeeks.id });
  const rows = Array.from({ length: workoutsCount }, (_, i) => ({ programId, weekId: week.id, position: i + 1, content: emptyContent() }));
  if (rows.length) await tx.insert(workouts).values(rows);
  return week.id;
}

export async function addWeek(tx: DbOrTx, coachId: string, programId: string): Promise<string> {
  await ownedProgram(coachId, programId, tx);
  const weeks = await tx.select().from(programWeeks).where(eq(programWeeks.programId, programId)).orderBy(desc(programWeeks.position));
  const last = weeks[0];
  let count = 3;
  if (last) {
    const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(workouts).where(eq(workouts.weekId, last.id));
    count = Math.max(row.n, 1);
  }
  const id = await insertEmptyWeek(tx, programId, (last?.position ?? 0) + 1, count);
  await touch(tx, programId);
  return id;
}

export async function saveWorkout(coachId: string, workoutId: string, input: { title: string; content: WorkoutContent }): Promise<{ content: WorkoutContent; updatedAt: string }> {
  return db.transaction(async (tx) => {
    const { program } = await ownedWorkout(coachId, workoutId, tx);
    const content = await resolveExercises(tx, coachId, input.content);
    const updatedAt = new Date();
    await tx.update(workouts).set({ title: input.title, content, itemCount: countItems(content), updatedAt }).where(eq(workouts.id, workoutId));
    await touch(tx, program.id);
    return { content, updatedAt: updatedAt.toISOString() };
  });
}

export async function workoutHasLog(tx: DbOrTx, workoutId: string): Promise<boolean> {
  const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(workoutLogs).where(eq(workoutLogs.workoutId, workoutId));
  return row.n > 0;
}

export async function programHasLogs(tx: DbOrTx, programId: string): Promise<boolean> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(workoutLogs)
    .innerJoin(workouts, eq(workouts.id, workoutLogs.workoutId))
    .where(eq(workouts.programId, programId));
  return row.n > 0;
}

/**
 * Donne un programme (ou un modèle) à plusieurs clients : chacun reçoit sa propre copie, qu'on modifie ensuite sans
 * toucher aux autres. `publish` : la première semaine est envoyée tout de suite.
 */
export async function giveProgram(coachId: string, sourceId: string, input: { clientIds: string[]; startDate: string; title?: string; publish: boolean }): Promise<{ clientId: string; programId: string }[]> {
  for (const clientId of input.clientIds) await ownedClient(coachId, clientId);
  return db.transaction(async (tx) => {
    const source = await ownedProgram(coachId, sourceId, tx);
    const out: { clientId: string; programId: string }[] = [];
    for (const clientId of new Set(input.clientIds)) {
      const programId = await createProgram(tx, coachId, { clientId, title: input.title || source.title, startDate: input.startDate, weeksCount: 1, workoutsPerWeek: 1, sourceProgramId: sourceId });
      if (input.publish) await publishFirstWeek(tx, programId);
      out.push({ clientId, programId });
    }
    return out;
  });
}

async function publishFirstWeek(tx: DbOrTx, programId: string): Promise<void> {
  await tx
    .update(programWeeks)
    .set({ publishedAt: new Date() })
    .where(sql`program_weeks.program_id = ${programId} and program_weeks.position = 1 and exists (select 1 from workouts s where s.week_id = program_weeks.id and s.item_count > 0)`);
}

/** Combien de pas de progression pour chaque semaine choisie : 1 pour la première après celle d'origine, 2 pour la suivante… */
function progressSteps(from: number, targets: { id: string; position: number }[]): Map<string, number> {
  const later = targets.filter((t) => t.position > from).sort((a, b) => a.position - b.position);
  return new Map(later.map((t, i) => [t.id, i + 1]));
}

/** Les semaines choisies, dans l'ordre, toutes du même programme ; `addNew` en ajoute une à la fin. */
async function targetWeeks(tx: DbOrTx, coachId: string, programId: string, weekIds: string[], addNew: boolean): Promise<{ id: string; position: number }[]> {
  const ids = [...new Set(weekIds)];
  if (addNew) ids.push(await addWeek(tx, coachId, programId));
  const rows = ids.length
    ? await tx
        .select({ id: programWeeks.id, position: programWeeks.position })
        .from(programWeeks)
        .where(and(eq(programWeeks.programId, programId), inArray(programWeeks.id, ids)))
        .orderBy(asc(programWeeks.position))
    : [];
  if (rows.length !== ids.length) throw notFound('Semaine introuvable.');
  return rows;
}

/**
 * Copie une semaine entière dans d'autres (et/ou dans une nouvelle, à la fin) : chaque séance remplace celle du même
 * numéro. `progress` : un peu plus de charge ou de répétitions à chaque semaine. Tout passe, ou rien ne change.
 */
export async function copyWeek(coachId: string, weekId: string, input: { weekIds: string[]; addNew: boolean; progress: Progress | null }): Promise<{ positions: number[] }> {
  return db.transaction(async (tx) => {
    const { week, program } = await ownedWeek(coachId, weekId, tx);
    const targets = (await targetWeeks(tx, coachId, program.id, input.weekIds, input.addNew)).filter((t) => t.id !== weekId);
    const steps = progressSteps(week.position, targets);
    const sources = await tx.select().from(workouts).where(eq(workouts.weekId, weekId)).orderBy(asc(workouts.position));
    for (const target of targets) {
      const rows = await tx.select({ id: workouts.id, position: workouts.position }).from(workouts).where(eq(workouts.weekId, target.id));
      for (const r of rows) if (await workoutHasLog(tx, r.id)) throw conflict(`Le client a déjà commencé la semaine ${target.position} : elle ne peut plus être remplacée.`);
      for (const src of sources) {
        const content = progressContent({ blocks: src.content.blocks.map(cloneBlock) }, input.progress, steps.get(target.id) ?? 0);
        const set = { title: src.title, content, itemCount: src.itemCount, updatedAt: new Date() };
        const dest = rows.find((r) => r.position === src.position);
        if (dest) await tx.update(workouts).set(set).where(eq(workouts.id, dest.id));
        else await tx.insert(workouts).values({ programId: program.id, weekId: target.id, position: src.position, ...set });
      }
    }
    await touch(tx, program.id);
    return { positions: targets.map((t) => t.position) };
  });
}

/**
 * Copie une séance dans d'autres semaines, sans jamais rien écraser : elle prend une place vide de la semaine (celle du
 * même numéro d'abord), sinon elle s'ajoute à la fin.
 */
export async function copyWorkout(coachId: string, workoutId: string, input: { weekIds: string[]; addNew?: boolean; progress?: Progress | null }): Promise<{ weekId: string; workoutId: string; position: number }[]> {
  return db.transaction(async (tx) => {
    const { workout, program } = await ownedWorkout(coachId, workoutId, tx);
    const { week: home } = await ownedWeek(coachId, workout.weekId, tx);
    const targets = await targetWeeks(tx, coachId, program.id, input.weekIds, input.addNew ?? false);
    const steps = progressSteps(home.position, targets);
    const out: { weekId: string; workoutId: string; position: number }[] = [];
    for (const { id: weekId } of targets) {
      const rows = await tx.select({ id: workouts.id, position: workouts.position, itemCount: workouts.itemCount }).from(workouts).where(eq(workouts.weekId, weekId)).orderBy(asc(workouts.position));
      const empty: typeof rows = [];
      for (const r of rows) if (r.itemCount === 0 && r.id !== workoutId && !(await workoutHasLog(tx, r.id))) empty.push(r);
      const slot = empty.find((r) => r.position === workout.position) ?? empty[0];
      const content = progressContent({ blocks: workout.content.blocks.map(cloneBlock) }, input.progress ?? null, steps.get(weekId) ?? 0);
      const set = { title: workout.title, content, itemCount: workout.itemCount, updatedAt: new Date() };
      if (slot) {
        await tx.update(workouts).set(set).where(eq(workouts.id, slot.id));
        out.push({ weekId, workoutId: slot.id, position: slot.position });
      } else {
        const position = Math.max(0, ...rows.map((r) => r.position)) + 1;
        if (position > 14) throw badRequest('Une semaine contient au maximum 14 séances.');
        const [created] = await tx.insert(workouts).values({ programId: program.id, weekId, position, ...set }).returning({ id: workouts.id });
        out.push({ weekId, workoutId: created.id, position });
      }
      await touch(tx, program.id);
    }
    return out;
  });
}

/** Renumérote 1, 2, 3… après une suppression. */
export async function renumberWorkouts(tx: DbOrTx, weekId: string): Promise<void> {
  const rows = await tx.select({ id: workouts.id }).from(workouts).where(eq(workouts.weekId, weekId)).orderBy(asc(workouts.position));
  for (const [i, row] of rows.entries()) await tx.update(workouts).set({ position: i + 1 }).where(eq(workouts.id, row.id));
}
