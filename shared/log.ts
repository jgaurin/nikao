import { z } from 'zod';
import { estimate1Rm, parseCount, parseRange, type Range } from './parse.ts';
import { BLOCK_KINDS, isFilledItem, type BlockKind, type WorkoutContent, type WorkoutItem } from './workout.ts';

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
  dropLoad: kg,
  dropReps: count,
});

export const itemLogSchema = z.object({
  skipped: z.boolean().default(false),
  lines: z.record(z.string().max(40), z.object({ sets: z.array(setEntrySchema).max(20) })),
});

export const logDataSchema = z.object({
  items: z.record(z.string().max(40), itemLogSchema).default({}),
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
export type ItemLog = z.infer<typeof itemLogSchema>;
export type LogData = z.infer<typeof logDataSchema>;
export type LogUpsert = z.infer<typeof logUpsertSchema>;
export type LogStatus = LogUpsert['status'];

export const emptySet = (): SetEntry => ({ done: false, load: null, reps: null, rpe: null, dropLoad: null, dropReps: null });

export const plannedSets = (item: WorkoutItem): number => parseCount(item.sets);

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

/** Toutes les séries validées d'un journal, à plat (les dégressives comptent comme des séries à part). */
export function doneSets(content: WorkoutContent, data: LogData): DoneSet[] {
  const out: DoneSet[] = [];
  for (const blockKind of BLOCK_KINDS) {
    for (const item of content[blockKind]) {
      const log = data.items[item.id];
      if (!log || log.skipped) continue;
      for (const line of item.lines) {
        const sets = log.lines[line.id]?.sets ?? [];
        sets.forEach((s, setIndex) => {
          if (!s.done) return;
          const base = { blockKind, itemId: item.id, lineId: line.id, exerciseId: line.exerciseId, name: line.name, setIndex };
          out.push({
            ...base,
            loadKg: s.load,
            reps: s.reps,
            rpe: s.rpe,
            isDrop: false,
            e1rm: s.load !== null && s.reps !== null ? estimate1Rm(s.load, s.reps) : null,
            rpeTarget: parseRange(line.rpe),
          });
          if (item.drop && s.dropReps !== null && s.dropReps > 0) {
            out.push({ ...base, loadKg: s.dropLoad, reps: s.dropReps, rpe: null, isDrop: true, e1rm: null, rpeTarget: null });
          }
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
  let setsPlanned = 0;
  for (const kind of BLOCK_KINDS) {
    for (const item of content[kind]) {
      if (!isFilledItem(item) || data.items[item.id]?.skipped) continue;
      setsPlanned += plannedSets(item) * item.lines.filter((l) => l.name.trim()).length;
    }
  }
  const sets = doneSets(content, data);
  const main = sets.filter((s) => !s.isDrop);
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
