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

  // L'accueil : semaines d'affilée et records (réels ou estimés).
  assert.ok(home.insights.streakWeeks >= 1);
  assert.ok(home.insights.records.length >= 1);
  assert.ok(home.insights.records.every((r: any) => ['real', 'estimated'].includes(r.kind) && r.valueKg > 0));

  // L'historique : seulement les séances faites, chaque exercice comparé à la fois d'avant.
  const history = (await client.get('/api/me/history')).body;
  assert.ok(history.length >= 10);
  assert.ok(history.flatMap((h: any) => h.exercises).some((e: any) => e.trend === 'up'));

  // Le planning : jours fixes, puis une séance déplacée avec les suivantes.
  const week = home.program.weeks[0];
  assert.equal((await client.put('/api/me/schedule', { startDate: week.from, schedule: { mode: 'fixed', days: [1, 3, 5, 6, 7] } })).status, 200);
  const todo = week.workouts.filter((w: any) => w.itemCount > 0 && w.log?.status !== 'done');
  const moved = todo[0];
  const res = await client.put(`/api/me/workouts/${moved.id}/date`, { date: week.to, shiftFollowing: true });
  assert.equal(res.status, 200);
  const after = (await client.get('/api/me/home')).body;
  assert.equal(after.program.schedule.mode, 'fixed');
  assert.equal(after.program.schedule.moves[moved.id], week.to);
  assert.ok(Object.keys(after.program.schedule.moves).length >= Math.min(2, todo.length));
});

test('apprendre, défis, photos et vidéos', async () => {
  const coach = new Agent(app);
  assert.equal((await coach.post('/api/auth/login', { email: 'coach@demo.test', password: 'mot-de-passe-demo' })).status, 200);
  const client = new Agent(app);
  assert.equal((await client.post('/api/auth/login', { email: 'client@demo.test', password: 'mot-de-passe-demo' })).status, 200);

  // Les leçons de départ arrivent une seule fois ; le coach les modifie, le client les lit.
  const lessons = (await client.get('/api/me/lessons')).body;
  assert.ok(lessons.length >= 5);
  const coachLessons = (await coach.get('/api/coach/lessons')).body;
  assert.equal(coachLessons.length, lessons.length);
  const first = coachLessons[0];
  assert.equal((await coach.put(`/api/coach/lessons/${first.id}`, { ...first, title: 'Le RPE en 2 minutes' })).status, 200);
  assert.equal((await coach.del(`/api/coach/lessons/${coachLessons[1].id}`)).status, 200);
  assert.equal((await client.put(`/api/me/lessons/${first.id}/read`, {})).status, 200);
  const after = (await client.get('/api/me/lessons')).body;
  assert.equal(after.length, lessons.length - 1, 'une leçon supprimée ne revient pas');
  assert.equal(after[0].title, 'Le RPE en 2 minutes');
  assert.equal(after[0].read, true);

  // Un défi : le client le rejoint et coche un jour.
  const today = new Date().toISOString().slice(0, 10);
  const challenge = (await coach.post('/api/coach/challenges', { title: 'Mois sans sucre', icon: 'candy-off', startsOn: today, endsOn: today })).body;
  assert.equal((await client.put(`/api/me/challenges/${challenge.id}/join`, { joined: true })).status, 200);
  assert.equal((await client.put(`/api/me/challenges/${challenge.id}/days/${today}`, { done: true })).status, 200);
  const mine = (await client.get('/api/me/challenges')).body.find((c: any) => c.id === challenge.id);
  assert.equal(mine.joined, true);
  assert.deepEqual(mine.days, [today]);
  assert.equal(mine.members, 1);

  // Une vidéo : privée tant qu'elle n'est pas partagée, lisible par morceaux.
  const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));
  const up = await client.raw('POST', `/api/me/media?on=${today}&caption=Squat`, bytes, 'video/mp4');
  assert.equal(up.status, 200);
  const media = JSON.parse(up.bytes.toString());
  const part = await client.raw('GET', media.url, undefined, undefined, { range: 'bytes=10-19' });
  assert.equal(part.status, 206);
  assert.deepEqual([...part.bytes], [...bytes.subarray(10, 20)]);
  const clientId = (await client.get('/api/auth/state')).body.user.id;
  assert.equal((await coach.raw('GET', media.url)).status, 404, 'le coach ne voit pas une vidéo non partagée');
  assert.equal((await client.patch(`/api/me/media/${media.id}`, { shared: true })).status, 200);
  assert.equal((await coach.raw('GET', media.url)).status, 200);
  assert.equal((await coach.get(`/api/coach/clients/${clientId}/media`)).body.length, 1);
});

