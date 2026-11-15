import { and, asc, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import type { ClientStats, ExerciseStat, OneRmDto, PreviousPerf, WeekStat } from '../../../shared/api.ts';
import { addDays, mondayOf, todayIso, weekPositionAt } from '../../../shared/dates.ts';
import { db } from '../db/client.ts';
import { bodyWeights, exercises, logSets, oneRms, programWeeks, programs, users, workoutLogs, workouts } from '../db/schema.ts';

const WEEKS_SHOWN = 12;

/** Séances prévues (préparées et envoyées) et faites, jusqu'à la semaine en cours du programme actif. */
export async function adherence(clientId: string): Promise<{ done: number; planned: number } | null> {
  const [program] = await db
    .select()
    .from(programs)
    .where(and(eq(programs.clientId, clientId), eq(programs.status, 'active')));
  if (!program?.startDate) return null;
  const weeks = await db.select().from(programWeeks).where(eq(programWeeks.programId, program.id));
  const current = weekPositionAt(program.startDate, todayIso(), weeks.length);
  const due = weeks.filter((w) => w.publishedAt && w.position <= current).map((w) => w.id);
  if (!due.length) return { done: 0, planned: 0 };
  const sessions = await db
    .select({ id: workouts.id, status: workoutLogs.status })
    .from(workouts)
    .leftJoin(workoutLogs, and(eq(workoutLogs.workoutId, workouts.id), eq(workoutLogs.clientId, clientId)))
    .where(and(inArray(workouts.weekId, due), sql`${workouts.itemCount} > 0`));
  return { planned: sessions.length, done: sessions.filter((s) => s.status === 'done').length };
}

export async function clientStats(clientId: string): Promise<ClientStats> {
  const today = todayIso();
  const firstWeek = addDays(mondayOf(today), -7 * (WEEKS_SHOWN - 1));
  const week = sql<string>`date_trunc('week', ${logSets.performedOn})::date::text`;
  const key = sql<string>`coalesce(${logSets.exerciseId}::text, lower(${logSets.exerciseName}))`;

  const [weekRows, exerciseRows, bestRows, totals, rpe, weights, done] = await Promise.all([
    db
      .select({
        week,
        volumeKg: sql<number>`coalesce(sum(${logSets.loadKg} * ${logSets.reps}), 0)::float`,
        sets: sql<number>`count(*) filter (where not ${logSets.isDrop})::int`,
        sessions: sql<number>`count(distinct ${logSets.logId})::int`,
      })
      .from(logSets)
      .where(and(eq(logSets.clientId, clientId), gte(logSets.performedOn, firstWeek)))
      .groupBy(week),
    db
      .select({
        key,
        exerciseId: logSets.exerciseId,
        name: sql<string>`coalesce(max(${exercises.name}), max(${logSets.exerciseName}))`,
        week,
        e1rm: sql<number | null>`max(${logSets.e1rm})`,
        sets: sql<number>`count(*)::int`,
        lastOn: sql<string>`max(${logSets.performedOn})::text`,
      })
      .from(logSets)
      .leftJoin(exercises, eq(exercises.id, logSets.exerciseId))
      .where(and(eq(logSets.clientId, clientId), eq(logSets.blockKind, 'main'), eq(logSets.isDrop, false)))
      .groupBy(key, logSets.exerciseId, week)
      .orderBy(week),
    db
      .selectDistinctOn([key], { key, loadKg: logSets.loadKg, reps: logSets.reps, e1rm: logSets.e1rm, on: logSets.performedOn })
      .from(logSets)
      .where(and(eq(logSets.clientId, clientId), eq(logSets.blockKind, 'main'), isNotNull(logSets.e1rm)))
      .orderBy(key, desc(logSets.e1rm), asc(logSets.performedOn)),
    db
      .select({ sessions: sql<number>`count(*)::int`, volumeKg: sql<number>`coalesce(sum(${workoutLogs.volumeKg}), 0)::float` })
      .from(workoutLogs)
      .where(and(eq(workoutLogs.clientId, clientId), eq(workoutLogs.status, 'done'))),
    db
      .select({ avg: sql<number | null>`round(avg(${logSets.rpe})::numeric, 1)::float` })
      .from(logSets)
      .where(and(eq(logSets.clientId, clientId), gte(logSets.performedOn, addDays(today, -28)))),
    db
      .select({ on: bodyWeights.measuredOn, kg: bodyWeights.weightKg })
      .from(bodyWeights)
      .where(and(eq(bodyWeights.clientId, clientId), gte(bodyWeights.measuredOn, addDays(today, -365))))
      .orderBy(asc(bodyWeights.measuredOn)),
    adherence(clientId),
  ]);

  const byWeek = new Map(weekRows.map((r) => [r.week, r]));
  const weeks: WeekStat[] = Array.from({ length: WEEKS_SHOWN }, (_, i) => {
    const w = addDays(firstWeek, i * 7);
    const row = byWeek.get(w);
    return { week: w, volumeKg: Math.round(row?.volumeKg ?? 0), sets: row?.sets ?? 0, sessions: row?.sessions ?? 0 };
  });

  const bestByKey = new Map(bestRows.map((b) => [b.key, b]));
  const byKey = new Map<string, ExerciseStat>();
  for (const r of exerciseRows) {
    let stat = byKey.get(r.key);
    if (!stat) {
      const best = bestByKey.get(r.key);
      stat = {
        key: r.key,
        exerciseId: r.exerciseId,
        name: r.name,
        series: [],
        best: best && best.loadKg !== null && best.e1rm !== null ? { loadKg: best.loadKg, reps: best.reps, e1rm: best.e1rm, on: best.on } : null,
        sets: 0,
        lastOn: r.lastOn,
      };
      byKey.set(r.key, stat);
    }
    stat.sets += r.sets;
    if (r.lastOn > stat.lastOn) stat.lastOn = r.lastOn;
    if (r.e1rm !== null) stat.series.push({ week: r.week, e1rm: r.e1rm });
  }
  // Les exercices les plus pratiqués d'abord.
  const exerciseStats = [...byKey.values()].sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name, 'fr'));

  return {
    weeks,
    exercises: exerciseStats,
    adherence: done,
    avgRpe: rpe[0]?.avg ?? null,
    totals: { sessions: totals[0].sessions, volumeKg: Math.round(totals[0].volumeKg) },
    weights,
    unit: (await db.select({ settings: users.settings }).from(users).where(eq(users.id, clientId)))[0]?.settings.unit ?? 'kg',
  };
}

/* ───────── Charges de référence ───────── */

export async function listOneRms(clientId: string): Promise<OneRmDto[]> {
  const rows = await db
    .select({ r: oneRms, name: exercises.name })
    .from(oneRms)
    .innerJoin(exercises, eq(exercises.id, oneRms.exerciseId))
    .where(eq(oneRms.clientId, clientId))
    .orderBy(desc(oneRms.measuredOn), desc(oneRms.createdAt));
  return rows.map(({ r, name }) => ({ id: r.id, exerciseId: r.exerciseId, exerciseName: name, valueKg: r.valueKg, testLoadKg: r.testLoadKg, testReps: r.testReps, measuredOn: r.measuredOn }));
}

/**
 * 1RM de référence par exercice, pour proposer une charge à partir d'un %RM :
 * le dernier test saisi par le coach, sinon la meilleure estimation des 12 dernières semaines.
 */
export async function referenceOneRms(clientId: string): Promise<Record<string, number>> {
  const since = addDays(todayIso(), -84);
  const [manual, estimated] = await Promise.all([
    db
      .selectDistinctOn([oneRms.exerciseId], { exerciseId: oneRms.exerciseId, valueKg: oneRms.valueKg })
      .from(oneRms)
      .where(eq(oneRms.clientId, clientId))
      .orderBy(oneRms.exerciseId, desc(oneRms.measuredOn), desc(oneRms.createdAt)),
    db
      .select({ exerciseId: logSets.exerciseId, e1rm: sql<number>`max(${logSets.e1rm})` })
      .from(logSets)
      .where(and(eq(logSets.clientId, clientId), isNotNull(logSets.e1rm), isNotNull(logSets.exerciseId), gte(logSets.performedOn, since)))
      .groupBy(logSets.exerciseId),
  ]);
  const out: Record<string, number> = {};
  for (const e of estimated) if (e.exerciseId) out[e.exerciseId] = e.e1rm;
  for (const m of manual) out[m.exerciseId] = m.valueKg;
  return out;
}

/** Dernière séance terminée contenant chaque exercice : ce que le client avait fait. */
export async function previousPerformances(clientId: string): Promise<Record<string, PreviousPerf>> {
  const rows = await db.execute<{ exercise_id: string; performed_on: string; load_kg: number | null; reps: number; rpe: number | null; is_drop: boolean }>(sql`
    select s.exercise_id, s.performed_on::text as performed_on, s.load_kg, s.reps, s.rpe, s.is_drop
    from log_sets s
    join (
      select distinct on (ls.exercise_id) ls.exercise_id, ls.log_id
      from log_sets ls
      join workout_logs l on l.id = ls.log_id
      where ls.client_id = ${clientId} and ls.exercise_id is not null
      order by ls.exercise_id, l.finished_at desc
    ) last on last.exercise_id = s.exercise_id and last.log_id = s.log_id
    order by s.exercise_id, s.set_index, s.is_drop, s.id
  `);
  const out: Record<string, PreviousPerf> = {};
  for (const r of rows.rows) {
    const perf = (out[r.exercise_id] ??= { on: r.performed_on, sets: [] });
    perf.sets.push({ loadKg: r.load_kg, reps: r.reps, rpe: r.rpe, isDrop: r.is_drop });
  }
  return out;
}
