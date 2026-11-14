import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, mondayOf, nextMonday, weekDates, weekPositionAt } from './dates.ts';
import { isVisible, missingRequired, type FormSchema } from './forms.ts';
import { doneSets, summarizeLog, type LogData } from './log.ts';
import { estimate1Rm, formatClock, prettyDuration, formatKg, formatMinutes, parseCount, parseDuration, parseLoadKg, parsePct, parseRange, parseTempo, roundLoad } from './parse.ts';
import { bumpLoads, contentSummary, emptyContent, newItem, newLine, prescriptionText } from './workout.ts';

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

test('progression des charges et résumé de prescription', () => {
  const content = emptyContent();
  const presse = newItem({ sets: '3', rest: "1-3'", lines: [newLine({ name: 'Presse', reps: '8 à 12', rpe: '8', load: '115Kg', pctRm: '~75%', tempo: '3010' })], drop: { reps: 'MAX', rpe: '10', load: '90', pctRm: '' } });
  const curl = newItem({ sets: '3', lines: [newLine({ name: 'Leg curl', reps: '8 à 12', load: 'Élastique' })] });
  content.main.push(presse, curl);
  const next = bumpLoads(content, 2.5);
  assert.equal(next.main[0].lines[0].load, '117,5 kg');
  assert.equal(next.main[0].drop?.load, '92,5 kg');
  assert.equal(next.main[1].lines[0].load, 'Élastique');
  assert.equal(content.main[0].lines[0].load, '115Kg');
  assert.equal(prescriptionText(presse, presse.lines[0]), '3 × 8 à 12 · RPE 8 · 115Kg · ~75 % · tempo 3010');
  assert.equal(contentSummary(content), 'Presse, Leg curl');
});

test('journal : séries faites, volume et écart de RPE', () => {
  const content = emptyContent();
  const line = newLine({ name: 'Deadlift', reps: '8', rpe: '7 à 8', load: '90 kg' });
  const item = newItem({ sets: '4', lines: [line], drop: { reps: 'MAX', rpe: '10', load: '', pctRm: '' } });
  content.main.push(item);
  const set = (reps: number, rpe: number, done = true) => ({ done, load: 90, reps, rpe, dropLoad: 60, dropReps: done ? 10 : null });
  const data: LogData = { items: { [item.id]: { skipped: false, lines: { [line.id]: { sets: [set(8, 8), set(8, 8), set(8, 9), set(7, 10, false)] } } } } };
  const sets = doneSets(content, data);
  assert.equal(sets.length, 6);
  assert.equal(sets.filter((s) => s.isDrop).length, 3);
  assert.equal(sets[0].e1rm, 112);
  const summary = summarizeLog(content, data);
  assert.equal(summary.setsDone, 3);
  assert.equal(summary.setsPlanned, 4);
  assert.equal(summary.volumeKg, 90 * 24 + 60 * 30);
  assert.equal(summary.rpeDelta, 0.3);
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
