import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { Agent, startTestApp } from './helpers.ts';

let app: FastifyInstance;
let close: () => Promise<void>;

before(async () => {
  ({ app, close } = await startTestApp());
});
after(async () => {
  await close();
});

test('les données de démonstration se créent une seule fois et donnent un tableau de bord vivant', async () => {
  const { seedDemo } = await import('../src/services/demo.ts');
  await seedDemo();
  await seedDemo();

  const coach = new Agent(app);
  assert.equal((await coach.post('/api/auth/login', { email: 'coach@demo.test', password: 'mot-de-passe-demo' })).status, 200);
  const overview = (await coach.get('/api/coach/overview')).body;
  assert.deepEqual(overview.clients.map((c: any) => c.firstName).sort(), ['Jorian', 'Mehdi', 'Sarah']);
  const byName = (name: string) => overview.clients.find((c: any) => c.firstName === name);
  assert.equal(byName('Jorian').program.title, 'Hypertrophie');
  assert.equal(byName('Jorian').week.planned, 3);
  assert.ok(byName('Sarah').flags.some((f: any) => f.kind === 'invite'));
  assert.ok(byName('Mehdi').flags.some((f: any) => f.kind === 'inactive'));

  const client = new Agent(app);
  assert.equal((await client.post('/api/auth/login', { email: 'client@demo.test', password: 'mot-de-passe-demo' })).status, 200);
  const home = (await client.get('/api/me/home')).body;
  assert.equal(home.program.weeks.length, 1);
  assert.equal(home.program.weeks[0].workouts.length, 5);
  const blocks = home.program.weeks[0].workouts[1].content.blocks;
  assert.deepEqual(blocks[1].items[1].lines[0].rows.map((r: any) => r.tag), ['ramp', 'top', 'backoff', 'backoff', 'drop']);
  assert.equal(blocks[2].format, 'amrap');
  const stats = (await client.get('/api/me/stats')).body;
  assert.ok(stats.totals.sessions >= 18);
  const deadlift = stats.exercises.find((e: any) => e.name === 'Deadlift');
  assert.ok(deadlift.series.length >= 6, 'une courbe de 1RM sur plusieurs semaines');
  assert.equal(home.oneRms[deadlift.exerciseId], 128);
});
