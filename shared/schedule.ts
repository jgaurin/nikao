import { z } from 'zod';
import { addDays, daysBetween, isoWeekday, weekDates, type IsoDate } from './dates.ts';
import { blockRounds, filledBlocks, isCircuit, lineSetCount, namedLines, setPlan, type WorkoutContent } from './workout.ts';
import { parseDuration, parseRange, parseTempo } from './parse.ts';

/**
 * Le planning d'un programme, choisi par le client : des jours fixes chaque semaine (lundi, mercredi…), ou des
 * séances à la suite avec des jours de repos (3 séances, 2 jours off, et on reprend). Une séance peut aussi être
 * déplacée à la main (`moves`). Sans planning, les séances de la semaine sont réparties sur des jours par défaut.
 */
export const scheduleSchema = z.object({
  mode: z.enum(['fixed', 'sequence']).default('fixed'),
  /** Jours fixes : jours de la semaine ISO (1 = lundi … 7 = dimanche), dans l'ordre des séances. */
  days: z.array(z.number().int().min(1).max(7)).max(7).default([]),
  /** À la suite : nombre de séances d'affilée, puis de jours de repos. */
  on: z.number().int().min(1).max(7).default(3),
  off: z.number().int().min(0).max(7).default(1),
  /** Séances déplacées : id de la séance → date. */
  moves: z.record(z.string(), z.iso.date()).default({}),
});
export type Schedule = z.infer<typeof scheduleSchema>;

/** Jours proposés quand le client n'a rien choisi, selon le nombre de séances par semaine. */
export function defaultDays(count: number): number[] {
  const table: Record<number, number[]> = { 1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6], 7: [1, 2, 3, 4, 5, 6, 7] };
  return table[Math.min(7, Math.max(1, count))];
}

export type PlanWeek = { position: number; workouts: { id: string; position: number; itemCount: number }[] };

/**
 * Date prévue de chaque séance préparée (id → date). Les séances vides ne sont pas planifiées.
 * Jours fixes : la k-ième séance de la semaine tombe sur le k-ième jour choisi (dans les 7 jours de la semaine
 * du programme). À la suite : on enchaîne depuis le début du programme, `on` séances puis `off` jours de repos.
 */
export function planDates(startDate: IsoDate, weeks: PlanWeek[], schedule: Schedule | null): Record<string, IsoDate> {
  const out: Record<string, IsoDate> = {};
  const ordered = [...weeks].sort((a, b) => a.position - b.position).map((w) => ({ ...w, workouts: w.workouts.filter((x) => x.itemCount > 0).sort((a, b) => a.position - b.position) }));
  if (schedule?.mode === 'sequence') {
    let day = startDate;
    let streak = 0;
    for (const w of ordered) {
      // Une semaine ne commence jamais avant son début dans le programme.
      const from = weekDates(startDate, w.position).from;
      if (daysBetween(day, from) > 0) {
        day = from;
        streak = 0;
      }
      for (const x of w.workouts) {
        out[x.id] = day;
        streak++;
        day = addDays(day, 1);
        if (streak >= schedule.on) {
          day = addDays(day, schedule.off);
          streak = 0;
        }
      }
    }
  } else {
    for (const w of ordered) {
      const from = weekDates(startDate, w.position).from;
      // Les jours dans l'ordre où ils arrivent depuis le début de la semaine du programme.
      const offsets = (schedule?.days.length ? schedule.days : defaultDays(w.workouts.length)).map((d) => (d - isoWeekday(from) + 7) % 7).sort((a, b) => a - b);
      w.workouts.forEach((x, k) => {
        out[x.id] = addDays(from, offsets[Math.min(k, offsets.length - 1)]);
      });
    }
  }
  for (const [id, date] of Object.entries(schedule?.moves ?? {})) if (id in out) out[id] = date;
  return out;
}

/* ───────── Durée estimée d'une séance ───────── */

const avg = (r: { min: number; max: number } | null, fallback: number): number => (r ? (r.min + r.max) / 2 : fallback);

/**
 * Durée approximative d'une séance, en secondes : le temps des séries (répétitions × tempo, ou durée écrite),
 * les récups prévues (90 s par défaut au corps de séance, 45 s ailleurs) et une minute pour passer d'un exercice
 * à l'autre. Arrondie aux 5 minutes.
 */
export function estimateSeconds(content: WorkoutContent): number {
  let total = 0;
  const setWork = (reps: string, time: string, tempo: string): number => {
    const t = parseDuration(time);
    if (t) return avg(t, 30);
    const r = avg(parseRange(reps), 8);
    const tp = parseTempo(tempo);
    return r * (tp ? Math.max(2, tp.reduce((a, b) => a + b, 0)) : 3);
  };
  for (const block of filledBlocks(content)) {
    const defaultRest = block.kind === 'main' ? 90 : 45;
    if (isCircuit(block)) {
      const lines = block.items.flatMap((it) => namedLines(it).map((l) => ({ it, l })));
      const roundWork = lines.reduce((s, { l }) => s + setWork(l.reps, l.time, l.tempo) + 10, 0);
      if (block.format === 'amrap' || (block.format === 'emom' && !block.rounds)) total += avg(parseDuration(block.duration), 600);
      else if (block.format === 'intervals') {
        const rounds = blockRounds(block) || 1;
        total += rounds * lines.length * (avg(parseDuration(block.work), 30) + avg(parseDuration(block.rest), 15)) + (rounds - 1) * avg(parseDuration(block.restRounds), 60);
      } else {
        const rounds = blockRounds(block) || 1;
        total += rounds * roundWork + (rounds - 1) * avg(parseDuration(block.rest), 60);
      }
      total += 60;
      continue;
    }
    for (const item of block.items) {
      const lines = namedLines(item);
      if (!lines.length) continue;
      const sets = Math.max(...lines.map((l) => lineSetCount(item, l)), 1);
      for (let i = 0; i < sets; i++) {
        for (const l of lines) {
          if (i >= lineSetCount(item, l)) continue;
          const plan = setPlan(item, l, i);
          total += setWork(plan.reps, plan.time, plan.tempo) + 10;
        }
        if (i < sets - 1) total += avg(parseDuration(setPlan(item, lines[lines.length - 1], i).rest), defaultRest);
      }
      total += 60;
    }
  }
  return Math.max(5, Math.round(total / 300) * 5) * 60;
}
