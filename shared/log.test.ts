import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySwaps, doneSets, emptySet, lineParts, summarizeLog, swapExercise, type LineLog, type LogData } from './log.ts';
import { newBlock, newItem, newLine, type WorkoutContent } from './workout.ts';

const BENCH = '11111111-1111-4111-8111-111111111111';
const DUMBBELL = '22222222-2222-4222-8222-222222222222';
const DIPS = '33333333-3333-4333-8333-333333333333';
const done = (load: number) => ({ ...emptySet(), done: true, load, reps: 8 });

const line = newLine({ exerciseId: BENCH, name: 'Développé couché', reps: '8', load: '80 kg', rpe: '8' });
const item = newItem({ sets: '4', lines: [line] });
const content: WorkoutContent = { blocks: [newBlock('main', { items: [item] })] };
const data = (log: LineLog): LogData => ({ items: { [item.id]: { skipped: false, lines: { [line.id]: log } } } });

test('remplacer un exercice en cours : les séries déjà faites gardent le leur', () => {
  let log: LineLog = { sets: [done(80), done(80)] };
  log = swapExercise(line, log, { exerciseId: DUMBBELL, name: 'Bench haltère' });
  log.sets.push(done(30), done(30));
  assert.deepEqual(doneSets(content, data(log)).map((s) => [s.name, s.exerciseId, s.loadKg]), [
    ['Développé couché', BENCH, 80],
    ['Développé couché', BENCH, 80],
    ['Bench haltère', DUMBBELL, 30],
    ['Bench haltère', DUMBBELL, 30],
  ]);
  // Le volume, les séries prévues et le coach voient la vraie séance.
  assert.deepEqual([summarizeLog(content, data(log)).setsDone, summarizeLog(content, data(log)).setsPlanned], [4, 4]);
  assert.deepEqual(lineParts(line, log).map((p) => [p.line.name, p.from, p.sets.length, p.instead]), [['Développé couché', 0, 2, false], ['Bench haltère', 2, 2, true]]);
});

test('remplacer avant de commencer, changer d’avis, revenir à l’exercice prévu', () => {
  let log: LineLog = swapExercise(line, { sets: [{ ...emptySet(), load: 80 }] }, { exerciseId: DUMBBELL, name: 'Bench haltère' });
  // La charge prévue valait pour l'autre exercice.
  assert.equal(log.sets[0].load, null);
  const shown = applySwaps(content, data(log)).blocks[0].items[0].lines[0];
  assert.deepEqual([shown.id, shown.name, shown.load, shown.reps], [line.id, 'Bench haltère', '', '8']);
  assert.equal(line.load, '80 kg', 'la séance du coach ne change pas');
  log = swapExercise(line, log, { exerciseId: DIPS, name: 'Dips' });
  assert.equal(log.swaps?.length, 1);
  log = swapExercise(line, log, line);
  assert.equal(log.swaps, undefined);
  // Revenir après deux séries de dips : elles restent des dips.
  log = swapExercise(line, log, { exerciseId: DIPS, name: 'Dips' });
  log.sets = [done(0), done(0)];
  log = swapExercise(line, log, line);
  log.sets.push(done(80));
  assert.deepEqual(doneSets(content, data(log)).map((s) => s.name), ['Dips', 'Dips', 'Développé couché']);
});
