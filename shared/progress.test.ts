import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bumpLoad, bumpReps, canProgress, progressContent, progressLabel, progressSchema } from './progress.ts';
import { emptyContent, newItem, newLine, newSetRow, type WorkoutContent } from './workout.ts';

const items = (content: WorkoutContent, kind: string) => content.blocks.find((b) => b.kind === kind)!.items;

test('une charge progresse dans son unité', () => {
  assert.equal(bumpLoad('90Kg', 2.5, 'kg'), '92,5 kg');
  assert.equal(bumpLoad('61,25 kg', 2.5, 'kg'), '63,75 kg');
  assert.equal(bumpLoad('200 lbs', 5, 'lb'), '205 lb');
  assert.equal(bumpLoad('200 lbs', 2.5, 'kg'), '205,5 lb');
  assert.equal(bumpLoad('~70 kg', 5, 'kg'), '~75 kg');
  assert.equal(bumpLoad('+10 kg', 2.5, 'kg'), '+12,5 kg');
  assert.equal(bumpLoad('2 kg', -5, 'kg'), '0 kg');
  for (const text of ['', 'Élastique', 'poids du corps', '2 x 20 kg']) assert.equal(bumpLoad(text, 5, 'kg'), text);
});

test('les répétitions progressent, pas les durées', () => {
  assert.equal(bumpReps('8', 1), '9');
  assert.equal(bumpReps('8 à 12', 1), '9 à 13');
  assert.equal(bumpReps('8-12', 2), '10-14');
  assert.equal(bumpReps('3/bras', 1), '4/bras');
  assert.equal(bumpReps('8 par côté', 1), '9 par côté');
  assert.equal(bumpReps('10 x 2 côtés', 1), '11 x 2 côtés');
  for (const text of ['', 'MAX', '30 s', '30s', '2 min', "1'30", '20" par côté', '400 m']) assert.equal(bumpReps(text, 1), text);
});

test('seul le corps de séance progresse, série par série ou non', () => {
  const content = emptyContent();
  items(content, 'warmup').push(newItem({ lines: [newLine({ name: 'Rameur', reps: '10', load: '20 kg' })] }));
  items(content, 'main').push(
    newItem({ sets: '3', lines: [newLine({ name: 'Presse', reps: '8 à 12', load: '115 kg' })] }),
    newItem({ lines: [newLine({ name: 'Squat', load: '1 kg', rows: [newSetRow({ tag: 'top', reps: '3', load: '140 kg' }), newSetRow({ tag: 'drop', reps: 'MAX', load: '100 kg' })] })] }),
  );
  const step = progressSchema.parse({ by: 'load', amount: 2.5 });
  const next = progressContent(content, step, 3);
  assert.equal(items(next, 'warmup')[0].lines[0].load, '20 kg');
  assert.equal(items(next, 'main')[0].lines[0].load, '122,5 kg');
  assert.deepEqual(items(next, 'main')[1].lines[0].rows!.map((r) => r.load), ['147,5 kg', '107,5 kg']);
  assert.equal(items(content, 'main')[0].lines[0].load, '115 kg', "l'original ne bouge pas");
  const reps = progressContent(content, { by: 'reps', amount: 1, unit: 'kg' }, 2);
  assert.equal(items(reps, 'main')[0].lines[0].reps, '10 à 14');
  assert.deepEqual(items(reps, 'main')[1].lines[0].rows!.map((r) => r.reps), ['5', 'MAX']);
  assert.deepEqual(progressContent(content, null), content);
  assert.deepEqual(canProgress(content), { load: true, reps: true });
  assert.deepEqual(canProgress(emptyContent()), { load: false, reps: false });
  assert.equal(progressLabel(step, 3), '+7,5 kg');
  assert.equal(progressLabel({ by: 'reps', amount: 1, unit: 'kg' }, 2), '+2 rép.');
});
