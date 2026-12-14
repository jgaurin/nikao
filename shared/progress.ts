import { z } from 'zod';
import { KG_PER_LB, formatNumber, parseLoad, type LoadUnit } from './parse.ts';
import type { WorkoutContent } from './workout.ts';

/**
 * Progression d'une semaine à l'autre : copier une séance en ajoutant un peu de charge (« +2,5 kg ») ou une
 * répétition. Seuls les corps de séance progressent : l'échauffement et le retour au calme restent tels quels.
 * Ce qui n'est pas chiffré (« élastique », « max ») est laissé comme le coach l'a écrit.
 */
export const progressSchema = z.object({
  by: z.enum(['load', 'reps']),
  amount: z.number().min(0.5).max(50),
  unit: z.enum(['kg', 'lb']).default('kg'),
});
export type Progress = z.infer<typeof progressSchema>;

/** Les pas proposés, dans l'unité du client. */
export const PROGRESS_STEPS: Record<LoadUnit, number[]> = { kg: [1, 2.5, 5], lb: [2.5, 5, 10] };

/** « 90 kg » + 2,5 → « 92,5 kg ». L'unité écrite et un éventuel « ~ » ou « + » devant sont gardés. */
export function bumpLoad(text: string, delta: number, unit: LoadUnit): string {
  const load = parseLoad(text);
  if (!load) return text;
  const step = load.unit === unit ? delta : unit === 'lb' ? Math.round(delta * KG_PER_LB * 2) / 2 : Math.round((delta / KG_PER_LB) * 2) / 2;
  const sign = text.trim().match(/^[+~≈]/)?.[0] ?? '';
  return `${sign}${formatNumber(Math.max(0, load.value + step), 2)} ${load.unit}`;
}

const REPS_RE = /^\d+(?:\s*(?:-|–|à|a|\/)\s*\d+)*/i;

/** « 8 à 12 » + 1 → « 9 à 13 », « 8 par côté » → « 9 par côté » ; « max » et les durées ne bougent pas. */
export function bumpReps(text: string, delta: number): string {
  const s = text.trim();
  const head = s.match(REPS_RE)?.[0];
  if (!head || /^\s*(?:s|sec|secondes?|min|mn|minutes?|m|km|['"’”%])(?![a-zà-ÿ])/i.test(s.slice(head.length))) return text;
  return head.replace(/\d+/g, (n) => String(Math.max(1, Number(n) + delta))) + s.slice(head.length);
}

type Cells = { load: string; reps: string };
function eachCells(content: WorkoutContent, fn: (cells: Cells) => void): void {
  for (const block of content.blocks) {
    if (block.kind !== 'main') continue;
    for (const item of block.items) for (const line of item.lines) for (const cells of line.rows ?? [line]) fn(cells);
  }
}

/** La même séance, avec `times` pas de progression en plus. */
export function progressContent(content: WorkoutContent, progress: Progress | null, times = 1): WorkoutContent {
  const next = structuredClone(content);
  if (!progress || times === 0) return next;
  const delta = progress.amount * times;
  eachCells(next, (cells) => {
    if (progress.by === 'load') cells.load = bumpLoad(cells.load, delta, progress.unit);
    else cells.reps = bumpReps(cells.reps, delta);
  });
  return next;
}

/** Ce qui peut progresser dans une séance : des charges chiffrées, des répétitions chiffrées. */
export function canProgress(content: WorkoutContent): { load: boolean; reps: boolean } {
  const out = { load: false, reps: false };
  eachCells(content, (cells) => {
    if (parseLoad(cells.load)) out.load = true;
    if (bumpReps(cells.reps, 1) !== cells.reps) out.reps = true;
  });
  return out;
}

/** « +2,5 kg », « +2 rép. » : le pas, tel qu'on le montre au coach. */
export const progressLabel = (p: Progress, times = 1): string => `+${formatNumber(p.amount * times, 2)} ${p.by === 'load' ? p.unit : 'rép.'}`;
