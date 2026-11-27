import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateSeconds, planDates, scheduleSchema, type PlanWeek } from './schedule.ts';
import { emptyContent, newItem, newLine, newSetRow } from './workout.ts';

const weeks: PlanWeek[] = [1, 2].map((position) => ({
  position,
  workouts: [1, 2, 3].map((p) => ({ id: `w${position}-${p}`, position: p, itemCount: p === 3 && position === 2 ? 0 : 4 })),
}));

test('planning par défaut : 3 séances = lundi, mercredi, vendredi', () => {
  // 2026-11-23 est un lundi.
  const d = planDates('2026-11-23', weeks, null);
  assert.deepEqual([d['w1-1'], d['w1-2'], d['w1-3']], ['2026-11-23', '2026-11-25', '2026-11-27']);
  assert.equal(d['w2-1'], '2026-11-30');
  assert.equal(d['w2-3'], undefined, 'une séance vide n’est pas planifiée');
});

test('jours fixes, programme qui commence un jeudi', () => {
  const s = scheduleSchema.parse({ mode: 'fixed', days: [6, 2, 4] });
  const d = planDates('2026-11-26', weeks, s);
  // Semaine 1 = jeu 26 → mer 02 : jeudi 26, samedi 28, mardi 1er.
  assert.deepEqual([d['w1-1'], d['w1-2'], d['w1-3']], ['2026-11-26', '2026-11-28', '2026-12-01']);
});

test('à la suite : 2 séances, 1 jour de repos, et les séances déplacées', () => {
  const s = scheduleSchema.parse({ mode: 'sequence', on: 2, off: 1, moves: { 'w1-3': '2026-11-29' } });
  const d = planDates('2026-11-23', weeks, s);
  assert.deepEqual([d['w1-1'], d['w1-2'], d['w2-1'], d['w2-2']], ['2026-11-23', '2026-11-24', '2026-11-30', '2026-12-01']);
  assert.equal(d['w1-3'], '2026-11-29');
});

test('durée estimée', () => {
  const c = emptyContent();
  const item = newItem({ lines: [newLine({ name: 'Squat', rows: [1, 2, 3, 4].map(() => newSetRow({ reps: '8', rest: '2 min' })) })] });
  c.blocks[1].items.push(item);
  // 4 × (8 × 3 s + 10 s) + 3 × 120 s + 60 s = 556 s ≈ 10 min.
  assert.equal(estimateSeconds(c), 10 * 60);
});
