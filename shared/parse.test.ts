import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, mondayOf, nextMonday, weekDates, weekPositionAt } from './dates.ts';
import { isVisible, missingRequired, type FormSchema } from './forms.ts';
import { bankIdFor, exerciseImages, searchBank, type BankEntry } from './bank.ts';
import { doneSets, summarizeLog, type LogData } from './log.ts';
import { estimate1Rm, formatClock, prettyDuration, formatKg, formatLoad, formatMinutes, fromUnit, normalizeLoad, parseCount, parseDuration, parseLoad, parseLoadKg, parsePct, parseRange, parseTempo, roundLoad, toUnit } from './parse.ts';
import { bumpLoads, contentSummary, emptyContent, formatText, lineSetCount, newBlock, newItem, newLine, newSetRow, plannedRounds, prescriptionText, setPlan, upgradeLogData, withRows, workoutContentSchema, type WorkoutContent } from './workout.ts';

test('séries', () => {
  assert.equal(parseCount('3'), 3);
  assert.equal(parseCount('1/bras'), 1);
  assert.equal(parseCount(''), 1);
  assert.equal(parseCount('x'), 1);
});

test('répétitions et RPE', () => {
  assert.deepEqual(parseRange('8 à 12'), { min: 8, max: 12 });
  assert.deepEqual(parseRange('8-10'), { min: 8, max: 10 });
  assert.deepEqual(parseRange('8'), { min: 8, max: 8 });
  assert.deepEqual(parseRange('8 par côté'), { min: 8, max: 8 });
  assert.deepEqual(parseRange('7 à 8'), { min: 7, max: 8 });
  assert.equal(parseRange('MAX'), null);
  assert.equal(parseRange(''), null);
});

test('charges', () => {
  assert.equal(parseLoadKg('90Kg'), 90);
  assert.equal(parseLoadKg('115 kg'), 115);
  assert.equal(parseLoadKg('92,5'), 92.5);
  assert.equal(parseLoadKg('+12,5 kg'), 12.5);
  assert.equal(parseLoadKg('Élastique'), null);
  assert.equal(parseLoadKg('2 x 20 kg'), null);
  assert.equal(parseLoadKg(''), null);
});

test('pourcentage du 1RM', () => {
  assert.equal(parsePct('~70%'), 70);
  assert.equal(parsePct('75 %'), 75);
  assert.equal(parsePct('75'), 75);
  assert.equal(parsePct('x'), null);
});

test('durées selon la légende du coach', () => {
  assert.deepEqual(parseDuration("1-3'"), { min: 60, max: 180 });
  assert.deepEqual(parseDuration("2-5'"), { min: 120, max: 300 });
  assert.deepEqual(parseDuration("3'"), { min: 180, max: 180 });
  assert.deepEqual(parseDuration("5'"), { min: 300, max: 300 });
  assert.deepEqual(parseDuration("2''"), { min: 2, max: 2 });
  assert.deepEqual(parseDuration('2‘’'), { min: 2, max: 2 });
  assert.deepEqual(parseDuration('20" par côté'), { min: 20, max: 20 });
  assert.deepEqual(parseDuration("1'30"), { min: 90, max: 90 });
  assert.deepEqual(parseDuration('90'), { min: 90, max: 90 });
  assert.deepEqual(parseDuration('2'), { min: 120, max: 120 });
  assert.deepEqual(parseDuration('2 min'), { min: 120, max: 120 });
  assert.deepEqual(parseDuration('45 s'), { min: 45, max: 45 });
  assert.deepEqual(parseDuration('30-45"'), { min: 30, max: 45 });
  assert.deepEqual(parseDuration('1 min 30'), { min: 90, max: 90 });
  assert.equal(parseDuration('x'), null);
  assert.equal(parseDuration(''), null);
});

test('tempo', () => {
  assert.deepEqual(parseTempo('3010'), [3, 0, 1, 0]);
  assert.deepEqual(parseTempo('30X0'), [3, 0, 0, 0]);
  assert.deepEqual(parseTempo('3-0-1-0'), [3, 0, 1, 0]);
  assert.equal(parseTempo('x'), null);
  assert.equal(parseTempo('301'), null);
});

test('1RM estimé : les exemples de la fiche du coach', () => {
  assert.equal(estimate1Rm(130, 8), 161);
  assert.equal(estimate1Rm(100, 5), 113);
  assert.equal(estimate1Rm(140, 10), 187);
  assert.equal(estimate1Rm(30, 10), 40);
  assert.equal(estimate1Rm(100, 1), 100);
  assert.equal(estimate1Rm(100, 20), null);
  assert.equal(estimate1Rm(0, 5), null);
});

test('arrondis et formats', () => {
  assert.equal(roundLoad(0.75 * 40), 30);
  assert.equal(roundLoad(86.2), 85);
  assert.equal(roundLoad(86.3), 87.5);
  assert.equal(roundLoad(13.4), 13);
  assert.equal(formatKg(92.5), '92,5 kg');
  assert.equal(formatKg(90), '90 kg');
  assert.equal(formatClock(95), '1:35');
  assert.equal(formatClock(3725), '1:02:05');
  assert.equal(formatMinutes(3480), '58 min');
  assert.equal(formatMinutes(4500), '1 h 15');
});

test('dates et semaines de programme', () => {
  assert.equal(addDays('2026-11-09', 6), '2026-11-15');
  assert.equal(addDays('2026-12-28', 6), '2027-01-03');
  assert.equal(mondayOf('2026-11-13'), '2026-11-09');
  assert.equal(nextMonday('2026-11-13'), '2026-11-16');
  assert.equal(nextMonday('2026-11-09'), '2026-11-09');
  assert.equal(weekPositionAt('2026-11-09', '2026-11-13', 8), 1);
  assert.equal(weekPositionAt('2026-11-09', '2026-11-16', 8), 2);
  assert.equal(weekPositionAt('2026-11-09', '2026-11-01', 8), 1);
  assert.equal(weekPositionAt('2026-11-09', '2027-06-01', 8), 8);
  assert.deepEqual(weekDates('2026-11-09', 8), { from: '2026-12-28', to: '2027-01-03' });
});

const mainItems = (content: WorkoutContent) => content.blocks.find((b) => b.kind === 'main')!.items;

test('progression des charges et résumé de prescription', () => {
  const content = emptyContent();
  const presse = newItem({ sets: '3', rest: "1-3'", lines: [newLine({ name: 'Presse', reps: '8 à 12', rpe: '8', rir: '2', load: '115Kg', pctRm: '~75%', tempo: '3010' })] });
  const curl = newItem({ sets: '3', lines: [newLine({ name: 'Leg curl', reps: '8 à 12', load: 'Élastique' })] });
  const top = newItem({ lines: [newLine({ name: 'Squat', rows: [newSetRow({ tag: 'top', reps: '3', load: '140 kg', rpe: '9' }), newSetRow({ tag: 'backoff', reps: '6', load: '120 kg' }), newSetRow({ tag: 'drop', reps: 'MAX', load: '200 lbs' })] })] });
  mainItems(content).push(presse, curl, top);
  const next = bumpLoads(content, 2.5);
  assert.equal(mainItems(next)[0].lines[0].load, '117,5 kg');
  assert.equal(mainItems(next)[1].lines[0].load, 'Élastique');
  assert.deepEqual(mainItems(next)[2].lines[0].rows!.map((r) => r.load), ['142,5 kg', '122,5 kg', '200 lbs']);
  assert.equal(mainItems(content)[0].lines[0].load, '115Kg');
  assert.equal(prescriptionText(presse, presse.lines[0]), '3 × 8 à 12 · RPE 8 · RIR 2 · 115Kg · ~75 %1RM · tempo 3010');
  assert.equal(prescriptionText(top, top.lines[0]), 'S1 top set : 3 rép. · 140 kg · RPE 9 / S2 back off : 6 rép. · 120 kg / S3 dégressive : MAX · 200 lbs');
  assert.equal(contentSummary(content), 'Presse, Leg curl, Squat');
});

test('charges en kg ou en livres', () => {
  assert.deepEqual(parseLoad('200 lbs'), { value: 200, unit: 'lb' });
  assert.deepEqual(parseLoad('92,5'), { value: 92.5, unit: 'kg' });
  assert.equal(Math.round(parseLoadKg('200 lb')! * 10) / 10, 90.7);
  assert.equal(normalizeLoad('90'), '90 kg');
  assert.equal(normalizeLoad('200lbs'), '200 lb');
  assert.equal(normalizeLoad('45', 'lb'), '45 lb');
  assert.equal(normalizeLoad('élastique'), 'élastique');
  assert.equal(toUnit(fromUnit(225, 'lb'), 'lb'), 225);
  assert.equal(formatLoad(100, 'lb'), '220,5 lb');
});

test('journal : séries faites, volume et écart de RPE', () => {
  const content = emptyContent();
  const line = newLine({ name: 'Deadlift', reps: '8', rpe: '7 à 8', load: '90 kg' });
  const item = newItem({ sets: '4', lines: [line] });
  mainItems(content).push(item);
  const set = (reps: number, rpe: number, done = true) => ({ done, load: 90, reps, rpe, dropLoad: null, dropReps: null });
  const data: LogData = { items: { [item.id]: { skipped: false, lines: { [line.id]: { sets: [set(8, 8), set(8, 8), set(8, 9), set(7, 10, false)] } } } } };
  const sets = doneSets(content, data);
  assert.equal(sets.length, 3);
  assert.equal(sets[0].e1rm, 112);
  const summary = summarizeLog(content, data);
  assert.equal(summary.setsDone, 3);
  assert.equal(summary.setsPlanned, 4);
  assert.equal(summary.volumeKg, 90 * 24);
  assert.equal(summary.rpeDelta, 0.3);
});

test('séries détaillées : top set, back off, dégressive à part', () => {
  const content = emptyContent();
  const line = newLine({ name: 'Bench', rows: [newSetRow({ tag: 'top', reps: '3', rpe: '9' }), newSetRow({ tag: 'backoff', reps: '8', rpe: '8' }), newSetRow({ tag: 'drop', reps: 'MAX' })] });
  const item = newItem({ sets: '5', lines: [line] });
  mainItems(content).push(item);
  assert.equal(lineSetCount(item, line), 3, 'le nombre de séries vient des séries détaillées');
  const s = (load: number, reps: number, rpe: number | null) => ({ done: true, load, reps, rpe, dropLoad: null, dropReps: null });
  const data: LogData = { items: { [item.id]: { skipped: false, lines: { [line.id]: { sets: [s(100, 3, 9), s(85, 8, 9), s(60, 12, null)] } } } } };
  const sets = doneSets(content, data);
  assert.deepEqual(sets.map((x) => x.isDrop), [false, false, true]);
  assert.equal(sets[2].e1rm, null);
  const summary = summarizeLog(content, data);
  assert.equal(summary.setsDone, 2);
  assert.equal(summary.setsPlanned, 2);
  assert.equal(summary.rpeDelta, 0.5);
  assert.equal(setPlan(item, line, 1).tag, 'backoff');
});

test('blocs circuits : tours prévus', () => {
  const amrap = newBlock('main', { format: 'amrap', duration: '12 min' });
  const emom = newBlock('main', { format: 'emom', duration: '10 min', every: '2 min' });
  const intervals = newBlock('main', { format: 'intervals', rounds: '8', work: '30 s', rest: '15 s' });
  const item = newItem({ sets: '4', lines: [newLine({ name: 'Burpees', reps: '10' })] });
  assert.equal(plannedRounds(amrap, item), 0);
  assert.equal(plannedRounds(emom, item), 5);
  assert.equal(plannedRounds(intervals, item), 8);
  assert.equal(formatText(intervals), "8 tours · 30 s d'effort · 15 s de récup");
  const fortime = newBlock('main', { format: 'fortime', rounds: '3', duration: '12 min' });
  assert.equal(plannedRounds(fortime, item), 3);
  assert.equal(formatText(fortime), '3 tours · le plus vite possible · max 12 min');
  assert.equal(formatText(newBlock('main', { format: 'intervals', rounds: '4', work: '30 s', rest: '15 s', restRounds: '1 min' })), "4 tours · 30 s d'effort · 15 s de récup · 1 min entre les tours");
});

test('anciennes séances : trois blocs fixes et dégressive deviennent blocs et séries détaillées', () => {
  const old = {
    warmup: [{ id: 'w1', sets: '1', rest: '', note: '', lines: [{ id: 'l1', name: 'Vélo', time: '5 min' }] }],
    main: [{ id: 'm1', sets: '2', rest: '2 min', note: '', lines: [{ id: 'l2', name: 'Presse', reps: '10', load: '100 kg' }], drop: { reps: 'MAX', rpe: '10', load: '70 kg', pctRm: '' } }],
    cooldown: [],
  };
  const upgraded = workoutContentSchema.parse(old);
  assert.deepEqual(upgraded.blocks.map((b) => [b.kind, b.items.length]), [['warmup', 1], ['main', 1], ['cooldown', 0]]);
  const presse = upgraded.blocks[1].items[0];
  assert.equal(presse.id, 'm1');
  assert.equal(presse.lines[0].id, 'l2');
  assert.deepEqual(presse.lines[0].rows!.map((r) => [r.tag, r.load, r.rest]), [[null, '100 kg', ''], ['drop', '70 kg', '2 min'], [null, '100 kg', ''], ['drop', '70 kg', '2 min']]);
  assert.deepEqual(workoutContentSchema.parse(upgraded), upgraded, 'sans effet la deuxième fois');
  const data = upgradeLogData(old, { items: { m1: { skipped: false, lines: { l2: { sets: [{ done: true, load: 100, reps: 10, rpe: 8, dropLoad: 70, dropReps: 12 }, { done: true, load: 100, reps: 9, rpe: 9, dropLoad: null, dropReps: null }] } } } } }) as LogData;
  const sets = data.items.m1.lines.l2.sets;
  assert.deepEqual(sets.map((x) => [x.done, x.load, x.reps]), [[true, 100, 10], [true, 70, 12], [true, 100, 9], [false, null, null]]);
});

test('formulaire : questions conditionnelles et obligatoires', () => {
  const schema: FormSchema = {
    sections: [
      {
        id: 's1',
        title: 'Objectif',
        questions: [
          { id: 'obj', label: 'Objectif', help: '', type: 'single', required: true, options: ['Force', 'Perte de poids'], unit: '', showIf: null, maps: 'goal' },
          { id: 'mvt', label: 'Mouvements', help: '', type: 'multi', required: true, options: ['Squat', 'Bench'], unit: '', showIf: { questionId: 'obj', equals: 'Force' }, maps: null },
          { id: 'rec', label: 'Records', help: '', type: 'short', required: true, options: [], unit: '', showIf: { questionId: 'mvt', equals: 'Squat' }, maps: null },
        ],
      },
    ],
  };
  const byId = new Map(schema.sections[0].questions.map((q) => [q.id, q]));
  assert.equal(isVisible(byId.get('mvt')!, { obj: 'Perte de poids' }, byId), false);
  assert.equal(isVisible(byId.get('rec')!, { obj: 'Perte de poids', mvt: ['Squat'] }, byId), false);
  assert.deepEqual(missingRequired(schema, {}).map((q) => q.id), ['obj']);
  assert.deepEqual(missingRequired(schema, { obj: 'Force' }).map((q) => q.id), ['mvt']);
  assert.deepEqual(missingRequired(schema, { obj: 'Force', mvt: ['Squat'] }).map((q) => q.id), ['rec']);
  assert.deepEqual(missingRequired(schema, { obj: 'Perte de poids' }), []);
});

test('durées écrites en mots, et relues à l’identique', () => {
  const cases: Record<string, string> = {
    "2''": '2 s',
    "1-3'": '1 à 3 min',
    "3'": '3 min',
    "1'30": '1 min 30',
    '30-45"': '30 à 45 s',
    '20" par côté': '20 s par côté',
    '2 min': '2 min',
    '90 s': '90 s',
    '45 sec': '45 s',
    "30''-1'": '30 s à 1 min',
    'Élastique': 'Élastique',
    '': '',
  };
  for (const [raw, pretty] of Object.entries(cases)) {
    assert.equal(prettyDuration(raw), pretty, raw);
    assert.deepEqual(parseDuration(pretty), parseDuration(raw), `même durée pour ${raw}`);
  }
});

test("banque d'images : noms connus et recherche en français", () => {
  assert.equal(bankIdFor('  hip THRUST '), 'Barbell_Hip_Thrust');
  assert.equal(bankIdFor('Zercher squat'), null);
  assert.deepEqual(exerciseImages({ imageUrl: '', bankId: 'Plank' }), ['/banque/Plank/0.webp', '/banque/Plank/1.webp']);
  assert.deepEqual(exerciseImages({ imageUrl: '/api/exercise-images/x?v=1', bankId: 'Plank' }), ['/api/exercise-images/x?v=1']);
  const index: BankEntry[] = [
    { id: 'Hammer_Curls', n: 'Hammer Curls', f: 'Curl marteau', m: 'biceps', e: 'haltères', k: 'musculation', i: 2 },
    { id: 'Dumbbell_Bench_Press', n: 'Dumbbell Bench Press', f: '', m: 'pectoraux', e: 'haltères', k: 'musculation', i: 2 },
    { id: 'Barbell_Squat', n: 'Barbell Squat', f: 'Squat', m: 'quadriceps', e: 'barre', k: 'musculation', i: 2 },
  ];
  assert.deepEqual(searchBank(index, 'développé couché haltères').map((e) => e.id), ['Dumbbell_Bench_Press']);
  assert.deepEqual(searchBank(index, 'marteau').map((e) => e.id), ['Hammer_Curls']);
  assert.deepEqual(searchBank(index, 'SQUAT barre').map((e) => e.id), ['Barbell_Squat']);
});

test('éditeur : chaque série écrite en entier', () => {
  const content = emptyContent();
  const item = newItem({ sets: '3', rest: '2 min', lines: [newLine({ name: 'Squat', reps: '8', load: '100 kg' })] });
  mainItems(content).push(item);
  const rows = mainItems(withRows(content))[0].lines[0].rows!;
  assert.equal(rows.length, 3);
  assert.deepEqual([rows[2].reps, rows[2].load, rows[2].rest], ['8', '100 kg', '2 min']);
  assert.equal(mainItems(content)[0].lines[0].rows, null, 'la séance d’origine ne change pas');
});
