import { z } from 'zod';
import { estimate1Rm, parseRange, type Range } from './parse.ts';
import { isFilledItem, namedLines, plannedRounds, setPlan, type BlockKind, type WorkoutContent, type WorkoutLine } from './workout.ts';

/**
 * Journal d'une séance : ce que le client a réellement fait, série par série.
 * Le journal vit d'abord sur le téléphone (hors-ligne), puis il est envoyé tel quel au serveur.
 */

const kg = z.number().min(0).max(2000).nullable().default(null);
const count = z.number().int().min(0).max(2000).nullable().default(null);

export const setEntrySchema = z.object({
  done: z.boolean().default(false),
  load: kg,
  reps: count,
  rpe: z.number().min(1).max(10).nullable().default(null),
  /** Anciennes séances : la dégressive était notée dans la même série (c'est maintenant une série à part). */
  dropLoad: kg,
  dropReps: count,
});

/** Machine prise, douleur : le client fait un autre exercice de la bibliothèque, à partir de la série n° `from` (0 = toutes). */
export const swapSchema = z.object({
  from: z.number().int().min(0).max(20),
  exerciseId: z.uuid().nullable(),
  name: z.string().trim().min(1).max(120),
});

export const lineLogSchema = z.object({ sets: z.array(setEntrySchema).max(20), swaps: z.array(swapSchema).max(20).optional() });

export const itemLogSchema = z.object({
  skipped: z.boolean().default(false),
  lines: z.record(z.string().max(40), lineLogSchema),
});

export const logDataSchema = z.object({
  items: z.record(z.string().max(40), itemLogSchema).default({}),
  /** For time : le temps réalisé (en secondes), par bloc. */
  times: z.record(z.string().max(40), z.number().int().min(0).max(86_400)).optional(),
});

export const logUpsertSchema = z.object({
  status: z.enum(['in_progress', 'done']),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable().default(null),
  durationS: z.number().int().min(0).max(86_400).nullable().default(null),
  sessionRpe: z.number().int().min(1).max(10).nullable().default(null),
  clientNote: z.string().trim().max(2000).default(''),
  data: logDataSchema,
  /** Horodatage (ms) de la dernière modification sur le téléphone : la plus récente gagne. */
  clientUpdatedAt: z.number().int().positive(),
});

export type SetEntry = z.infer<typeof setEntrySchema>;
export type Swap = z.infer<typeof swapSchema>;
export type LineLog = z.infer<typeof lineLogSchema>;
export type ItemLog = z.infer<typeof itemLogSchema>;
export type LogData = z.infer<typeof logDataSchema>;
export type LogUpsert = z.infer<typeof logUpsertSchema>;
export type LogStatus = LogUpsert['status'];

export const emptySet = (): SetEntry => ({ done: false, load: null, reps: null, rpe: null, dropLoad: null, dropReps: null });

type Exercise = Pick<WorkoutLine, 'exerciseId' | 'name'>;
const sameExercise = (a: Exercise, b: Exercise): boolean => (a.exerciseId || b.exerciseId ? a.exerciseId === b.exerciseId : a.name === b.name);

/** L'exercice réellement fait à la série n° i. */
export const exerciseAt = (line: WorkoutLine, log: LineLog | undefined, i: number): Exercise => log?.swaps?.findLast((s) => s.from <= i) ?? line;

/** La prescription avec l'exercice choisi à la place : séries et répétitions restent, pas les charges (elles valaient pour l'autre). */
export function swapLine(line: WorkoutLine, to: Exercise): WorkoutLine {
  if (sameExercise(line, to)) return line;
  return { ...line, exerciseId: to.exerciseId, name: to.name, load: '', pctRm: '', rows: line.rows?.map((r) => ({ ...r, load: '', pctRm: '' })) ?? null };
}

/** La séance telle que le client la fait : chaque exercice remplacé prend la place de celui qui était prévu. */
export const applySwaps = (content: WorkoutContent, data: LogData | undefined): WorkoutContent => ({
  blocks: content.blocks.map((block) => ({
    ...block,
    items: block.items.map((item) => ({ ...item, lines: item.lines.map((line) => swapLine(line, exerciseAt(line, data?.items[item.id]?.lines[line.id], 20))) })),
  })),
});

/** Remplace l'exercice pour les séries qui restent : celles déjà faites gardent le leur. Revenir à l'exercice prévu efface l'échange. */
export function swapExercise(line: WorkoutLine, log: LineLog, to: Exercise): LineLog {
  const from = log.sets.findLastIndex((s) => s.done) + 1;
  const swaps = (log.swaps ?? []).filter((s) => s.from < from);
  const current = exerciseAt(line, { sets: [], swaps }, from);
  if (!sameExercise(current, to)) swaps.push({ from, exerciseId: to.exerciseId, name: to.name });
  // Les charges préparées pour l'autre exercice ne valent plus rien.
  const sets = log.sets.map((s, i) => (i < from ? s : emptySet()));
  return swaps.length ? { sets, swaps } : { sets };
}

/** Un morceau d'exercice par exercice réellement fait : « 2 séries de développé couché, puis 2 aux haltères ». */
export function lineParts(line: WorkoutLine, log: LineLog | undefined): { line: WorkoutLine; from: number; sets: SetEntry[]; instead: boolean }[] {
  const starts = [...new Set([0, ...(log?.swaps ?? []).map((s) => s.from)])].sort((a, b) => a - b);
  return starts.map((from, n) => {
    const to = starts[n + 1];
    const part = swapLine(line, exerciseAt(line, log, from));
    return { line: part.rows && starts.length > 1 ? { ...part, rows: part.rows.slice(from, to) } : part, from, sets: (log?.sets ?? []).slice(from, to), instead: part !== line };
  });
}

export type DoneSet = {
  blockKind: BlockKind;
  itemId: string;
  lineId: string;
  exerciseId: string | null;
  name: string;
  setIndex: number;
  loadKg: number | null;
  reps: number | null;
  rpe: number | null;
  isDrop: boolean;
  e1rm: number | null;
  rpeTarget: Range | null;
};

/** Toutes les séries validées d'un journal, à plat (une dégressive est une série à part, marquée comme telle). */
export function doneSets(content: WorkoutContent, data: LogData): DoneSet[] {
  const out: DoneSet[] = [];
  for (const block of content.blocks) {
    for (const item of block.items) {
      const log = data.items[item.id];
      if (!log || log.skipped) continue;
      for (const line of item.lines) {
        const sets = log.lines[line.id]?.sets ?? [];
        sets.forEach((s, setIndex) => {
          if (!s.done) return;
          const plan = setPlan(item, line, setIndex);
          const did = exerciseAt(line, log.lines[line.id], setIndex);
          const isDrop = plan.tag === 'drop';
          out.push({
            blockKind: block.kind,
            itemId: item.id,
            lineId: line.id,
            exerciseId: did.exerciseId,
            name: did.name,
            setIndex,
            loadKg: s.load,
            reps: s.reps,
            rpe: s.rpe,
            isDrop,
            e1rm: !isDrop && s.load !== null && s.reps !== null ? estimate1Rm(s.load, s.reps) : null,
            rpeTarget: isDrop ? null : parseRange(plan.rpe),
          });
        });
      }
    }
  }
  return out;
}

export type LogSummary = {
  setsDone: number;
  setsPlanned: number;
  volumeKg: number;
  avgRpe: number | null;
  /** Écart moyen entre le RPE ressenti et le RPE prévu (positif = plus dur que prévu). */
  rpeDelta: number | null;
};

export function summarizeLog(content: WorkoutContent, data: LogData): LogSummary {
  const sets = doneSets(content, data);
  const main = sets.filter((s) => !s.isDrop);
  let setsPlanned = 0;
  for (const block of content.blocks) {
    for (const item of block.items) {
      if (!isFilledItem(item) || data.items[item.id]?.skipped) continue;
      for (const line of namedLines(item)) {
        // Séries détaillées : les vraies séries (pas les dégressives) ; AMRAP : les tours faits.
        const planned = line.rows && block.format === 'classic' ? line.rows.filter((r) => r.tag !== 'drop').length : plannedRounds(block, item);
        setsPlanned += planned || main.filter((s) => s.lineId === line.id).length;
      }
    }
  }
  const rpes = main.filter((s) => s.rpe !== null).map((s) => s.rpe as number);
  const deltas = main
    .filter((s) => s.rpe !== null && s.rpeTarget !== null)
    .map((s) => {
      const rpe = s.rpe as number;
      const { min, max } = s.rpeTarget as Range;
      return rpe > max ? rpe - max : rpe < min ? rpe - min : 0;
    });
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  return {
    setsDone: main.length,
    setsPlanned,
    volumeKg: Math.round(sets.reduce((sum, s) => sum + (s.loadKg ?? 0) * (s.reps ?? 0), 0)),
    avgRpe: mean(rpes),
    rpeDelta: mean(deltas),
  };
}

export type RpeVerdict = 'harder' | 'easier' | 'as_planned';

export function rpeVerdict(delta: number | null): RpeVerdict | null {
  if (delta === null) return null;
  if (delta >= 0.5) return 'harder';
  if (delta <= -0.5) return 'easier';
  return 'as_planned';
}

export const RPE_VERDICT_LABELS: Record<RpeVerdict, string> = {
  harder: 'Plus dur que prévu',
  easier: 'Plus facile que prévu',
  as_planned: 'Comme prévu',
};

/** Rappel du coach : à quoi correspond un RPE. */
export const RPE_HINTS: Record<number, string> = {
  1: 'Très facile',
  2: 'Très facile',
  3: 'Facile',
  4: 'Facile',
  5: 'Modéré',
  6: 'Environ 4 répétitions en réserve',
  7: 'Environ 3 répétitions en réserve',
  8: 'Environ 2 répétitions en réserve',
  9: '1 répétition en réserve, en forçant',
  10: 'Effort maximal, 0 répétition en réserve',
};
