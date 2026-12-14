import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULT_EXERCISES } from '../server/src/services/defaults.ts';
import { BANK_DEFAULTS, type BankEntry } from './bank.ts';
import { substituteRank } from './substitutes.ts';

const bank = new Map((JSON.parse(readFileSync(new URL('../web/public/banque/index.json', import.meta.url), 'utf8')) as BankEntry[]).map((b) => [b.id, b]));
const library = Object.entries(DEFAULT_EXERCISES).flatMap(([category, names]) => names.map((name) => ({ name, category, bankId: BANK_DEFAULTS[name] ?? '' })));
const find = (name: string) => library.find((e) => e.name === name)!;
const best = (name: string, rank: number) => library.filter((e) => e.name !== name && substituteRank(find(name), e, bank) === rank).map((e) => e.name);

test('remplaçants : le même muscle d’abord, puis les muscles voisins, jamais un étirement', () => {
  assert.deepEqual(best('Deadlift', 0), ['Extensions lombaires']);
  assert.ok(best('Deadlift', 1).includes('Soulevé de terre roumain'));
  assert.ok(best('Squat', 0).includes('Presse') && !best('Squat', 0).includes('Vélo'));
  assert.ok(best('Développé couché', 0).includes('Bench haltère'));
  for (const e of library.filter((x) => x.category !== 'Mobilité' && x.category !== 'Cardio'))
    for (const o of library.filter((x) => x.category === 'Mobilité' || x.category === 'Cardio')) assert.equal(substituteRank(e, o, bank), null, `${e.name} → ${o.name}`);
});

test('chaque exercice de départ a au moins un remplaçant', () => {
  for (const e of library) assert.ok(library.some((o) => o !== e && substituteRank(e, o, bank) !== null), e.name);
});
