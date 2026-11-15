import { eq, sql } from 'drizzle-orm';
import { BANK_DEFAULTS } from '../../../shared/bank.ts';
import { upgradeContent, upgradeLogData, workoutContentSchema } from '../../../shared/workout.ts';
import { logDataSchema } from '../../../shared/log.ts';
import { db } from '../db/client.ts';
import { workoutLogs, workouts } from '../db/schema.ts';

/**
 * Met à jour, une fois, les séances enregistrées avant les blocs (15/11/2026) : l'ancienne forme à trois blocs fixes
 * devient une liste de blocs, les séries dégressives deviennent des séries détaillées. Les journaux suivent (la dégressive
 * notée dans la même série devient la série d'après). Les identifiants ne changent pas. Sans effet la deuxième fois.
 */
export async function upgradeStoredContent(): Promise<{ workouts: number; logs: number; images: number }> {
  return db.transaction(async (tx) => {
    const old = await tx.select({ id: workouts.id, content: workouts.content }).from(workouts).where(sql`${workouts.content} -> 'blocks' is null`);
    for (const w of old) {
      await tx.update(workouts).set({ content: workoutContentSchema.parse(upgradeContent(w.content)) }).where(eq(workouts.id, w.id));
    }
    const logs = await tx.select({ id: workoutLogs.id, snapshot: workoutLogs.snapshot, data: workoutLogs.data }).from(workoutLogs).where(sql`${workoutLogs.snapshot} -> 'content' -> 'blocks' is null`);
    for (const l of logs) {
      const data = logDataSchema.parse(upgradeLogData(l.snapshot.content, l.data));
      await tx
        .update(workoutLogs)
        .set({ snapshot: { ...l.snapshot, content: workoutContentSchema.parse(upgradeContent(l.snapshot.content)) }, data })
        .where(eq(workoutLogs.id, l.id));
    }
    // Images de la banque pour les exercices de départ des coachs déjà inscrits (une seule fois : '' = retirée par le coach).
    const named = Object.entries(BANK_DEFAULTS);
    const images = await tx.execute(sql`
      update exercises e set bank_id = v.bank_id
      from (values ${sql.join(named.map(([name, id]) => sql`(${name.toLowerCase()}, ${id})`), sql`, `)}) as v(name, bank_id)
      where e.bank_id is null and lower(e.name) = v.name`);
    return { workouts: old.length, logs: logs.length, images: images.rowCount ?? 0 };
  });
}
