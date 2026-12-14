import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { CommentDto, LogDetail, LogListItem, ServerLog } from '../../../shared/api.ts';
import { dateOfInstant } from '../../../shared/dates.ts';
import { doneSets, summarizeLog, type LogData, type LogUpsert } from '../../../shared/log.ts';
import { db, type DbOrTx } from '../db/client.ts';
import { comments, exercises, logSets, programWeeks, programs, users, workoutLogs, workouts, type LogSnapshot } from '../db/schema.ts';
import type { AuthUser } from '../lib/auth.ts';
import { forbidden, notFound } from '../lib/errors.ts';

type LogRow = typeof workoutLogs.$inferSelect;

export const toServerLog = (row: LogRow): ServerLog => ({
  id: row.id,
  status: row.status,
  startedAt: row.startedAt.toISOString(),
  finishedAt: row.finishedAt?.toISOString() ?? null,
  durationS: row.durationS,
  sessionRpe: row.sessionRpe,
  clientNote: row.clientNote,
  data: row.data,
  clientUpdatedAt: row.clientUpdatedAt,
});

export const sessionTitle = (snapshot: Pick<LogSnapshot, 'title' | 'workoutPosition'>): string =>
  snapshot.title ? `Séance ${snapshot.workoutPosition} · ${snapshot.title}` : `Séance ${snapshot.workoutPosition}`;

export const toLogListItem = (row: LogRow, unread = 0): LogListItem => ({
  id: row.id,
  workoutId: row.workoutId,
  title: sessionTitle(row.snapshot),
  programTitle: row.snapshot.programTitle,
  weekPosition: row.snapshot.weekPosition,
  workoutPosition: row.snapshot.workoutPosition,
  status: row.status,
  startedAt: row.startedAt.toISOString(),
  finishedAt: row.finishedAt?.toISOString() ?? null,
  durationS: row.durationS,
  sessionRpe: row.sessionRpe,
  setsDone: row.setsDone,
  setsPlanned: row.setsPlanned,
  volumeKg: row.volumeKg,
  rpeDelta: row.rpeDelta,
  clientNote: row.clientNote,
  unread,
  coachSeen: row.coachSeenAt !== null,
});

/**
 * Exercices remplacés pendant la séance : le nom vient de la bibliothèque du coach. Un exercice inconnu (supprimé depuis,
 * ou d'un autre coach) garde son nom mais pas son lien : la séance arrive quand même.
 */
async function checkSwaps(tx: DbOrTx, coachId: string, data: LogData): Promise<void> {
  const swaps = Object.values(data.items).flatMap((i) => Object.values(i.lines).flatMap((l) => l.swaps ?? []));
  const ids = [...new Set(swaps.flatMap((s) => s.exerciseId ?? []))];
  if (!ids.length) return;
  const rows = await tx.select({ id: exercises.id, name: exercises.name }).from(exercises).where(and(eq(exercises.coachId, coachId), inArray(exercises.id, ids)));
  const names = new Map(rows.map((r) => [r.id, r.name]));
  for (const s of swaps) {
    if (!s.exerciseId) continue;
    const name = names.get(s.exerciseId);
    if (name) s.name = name;
    else s.exerciseId = null;
  }
}

/**
 * Reçoit le journal d'une séance depuis le téléphone (en cours ou terminée).
 * L'envoi est idempotent : le téléphone peut le rejouer autant de fois qu'il veut après
 * une coupure de réseau, la version la plus récente gagne.
 */
export async function upsertLog(client: AuthUser, workoutId: string, input: LogUpsert): Promise<ServerLog> {
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ workout: workouts, week: programWeeks, program: programs })
      .from(workouts)
      .innerJoin(programWeeks, eq(programWeeks.id, workouts.weekId))
      .innerJoin(programs, eq(programs.id, workouts.programId))
      .where(and(eq(workouts.id, workoutId), eq(programs.clientId, client.id)));
    if (!target) throw notFound('Séance introuvable.');
    if (!target.week.publishedAt) throw forbidden("Cette séance n'est pas encore disponible.");

    const [existing] = await tx
      .select()
      .from(workoutLogs)
      .where(and(eq(workoutLogs.workoutId, workoutId), eq(workoutLogs.clientId, client.id)))
      .for('update');
    if (existing && existing.clientUpdatedAt >= input.clientUpdatedAt) return toServerLog(existing);

    // Une séance déjà terminée garde la prescription qu'elle avait ce jour-là, même si le coach la modifie ensuite.
    const snapshot: LogSnapshot =
      existing?.status === 'done'
        ? existing.snapshot
        : { title: target.workout.title, weekPosition: target.week.position, workoutPosition: target.workout.position, programTitle: target.program.title, content: target.workout.content };
    await checkSwaps(tx, target.program.coachId, input.data);
    const summary = summarizeLog(snapshot.content, input.data);
    const done = input.status === 'done';
    const finishedAt = done ? new Date(input.finishedAt ?? Date.now()) : null;
    const values = {
      status: input.status,
      startedAt: new Date(input.startedAt),
      finishedAt,
      durationS: input.durationS,
      sessionRpe: input.sessionRpe,
      clientNote: input.clientNote,
      data: input.data,
      snapshot,
      setsDone: summary.setsDone,
      setsPlanned: summary.setsPlanned,
      volumeKg: summary.volumeKg,
      rpeDelta: summary.rpeDelta,
      clientUpdatedAt: input.clientUpdatedAt,
    };

    let row: LogRow;
    if (existing) {
      // Une séance qui vient d'être terminée (ou un nouveau mot du client) redevient « à voir » pour le coach.
      const fresh = (done && existing.status !== 'done') || (done && input.clientNote !== existing.clientNote && input.clientNote !== '');
      [row] = await tx
        .update(workoutLogs)
        .set({ ...values, ...(fresh && { coachSeenAt: null }) })
        .where(eq(workoutLogs.id, existing.id))
        .returning();
    } else {
      // « onConflict » : deux envois simultanés de la même séance ne créent jamais de doublon.
      [row] = await tx
        .insert(workoutLogs)
        .values({ workoutId, clientId: client.id, ...values })
        .onConflictDoUpdate({ target: [workoutLogs.workoutId, workoutLogs.clientId], set: values })
        .returning();
    }

    // Les statistiques ne comptent que les séances terminées.
    await tx.delete(logSets).where(eq(logSets.logId, row.id));
    if (done && finishedAt) {
      const performedOn = dateOfInstant(finishedAt);
      const rows = doneSets(snapshot.content, input.data)
        .filter((s) => s.reps !== null && s.reps > 0)
        .map((s) => ({
          logId: row.id,
          clientId: client.id,
          exerciseId: s.exerciseId,
          exerciseName: s.name,
          performedOn,
          blockKind: s.blockKind,
          setIndex: s.setIndex,
          loadKg: s.loadKg,
          reps: s.reps as number,
          rpe: s.rpe,
          isDrop: s.isDrop,
          e1rm: s.e1rm,
        }));
      if (rows.length) await tx.insert(logSets).values(rows);
    }
    return toServerLog(row);
  });
}

/** Messages de l'autre personne, pas encore lus, par séance. */
export async function unreadByLog(viewerId: string, clientId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ logId: comments.logId, n: sql<number>`count(*)::int` })
    .from(comments)
    .innerJoin(workoutLogs, eq(workoutLogs.id, comments.logId))
    .where(and(eq(workoutLogs.clientId, clientId), ne(comments.authorId, viewerId), isNull(comments.readAt)))
    .groupBy(comments.logId);
  return new Map(rows.map((r) => [r.logId, r.n]));
}

export async function listLogs(viewerId: string, clientId: string, limit = 100): Promise<LogListItem[]> {
  const [rows, unread] = await Promise.all([
    db
      .select()
      .from(workoutLogs)
      .where(eq(workoutLogs.clientId, clientId))
      .orderBy(desc(sql`coalesce(${workoutLogs.finishedAt}, ${workoutLogs.startedAt})`))
      .limit(limit),
    unreadByLog(viewerId, clientId),
  ]);
  return rows.map((r) => toLogListItem(r, unread.get(r.id) ?? 0));
}

/** Détail d'une séance faite. L'ouvrir marque comme lus les messages de l'autre personne. */
export async function logDetail(viewer: AuthUser, clientId: string, logId: string): Promise<LogDetail> {
  const [row] = await db
    .select()
    .from(workoutLogs)
    .where(and(eq(workoutLogs.id, logId), eq(workoutLogs.clientId, clientId)));
  if (!row) throw notFound('Séance introuvable.');

  const now = new Date();
  await db
    .update(comments)
    .set({ readAt: now })
    .where(and(eq(comments.logId, logId), ne(comments.authorId, viewer.id), isNull(comments.readAt)));
  if (viewer.role === 'coach' && row.status === 'done' && !row.coachSeenAt) {
    row.coachSeenAt = now;
    await db.update(workoutLogs).set({ coachSeenAt: now }).where(eq(workoutLogs.id, logId));
  }
  const [client] = await db.select({ settings: users.settings }).from(users).where(eq(users.id, clientId));
  return { ...toLogListItem(row, 0), content: row.snapshot.content, data: row.data, comments: await listComments(viewer.id, logId), unit: client?.settings.unit ?? 'kg' };
}

export async function listComments(viewerId: string, logId: string): Promise<CommentDto[]> {
  const rows = await db
    .select({ c: comments, firstName: users.firstName })
    .from(comments)
    .innerJoin(users, eq(users.id, comments.authorId))
    .where(eq(comments.logId, logId))
    .orderBy(asc(comments.createdAt));
  return rows.map(({ c, firstName }) => ({ id: c.id, authorName: firstName, mine: c.authorId === viewerId, body: c.body, createdAt: c.createdAt.toISOString() }));
}

export async function addComment(author: AuthUser, clientId: string, logId: string, body: string): Promise<CommentDto[]> {
  const [log] = await db
    .select({ id: workoutLogs.id })
    .from(workoutLogs)
    .where(and(eq(workoutLogs.id, logId), eq(workoutLogs.clientId, clientId)));
  if (!log) throw notFound('Séance introuvable.');
  await db.insert(comments).values({ logId, authorId: author.id, body });
  return listComments(author.id, logId);
}
