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

test('copies : indépendantes, et rien n’est jamais écrasé', async () => {
  const coach = new Agent(app);
  assert.equal((await coach.post('/api/auth/login', { email: 'coach@demo.test', password: 'mot-de-passe-demo' })).status, 200);
  const overview = (await coach.get('/api/coach/overview')).body;
  const jorian = overview.clients.find((c: any) => c.firstName === 'Jorian');
  const sarah = overview.clients.find((c: any) => c.firstName === 'Sarah');
  const source = (await coach.get(`/api/coach/programs/${jorian.program.id}`)).body;

  // Donner le programme de Jorian à Sarah : une copie à elle, première semaine envoyée.
  const given = await coach.post(`/api/coach/programs/${source.id}/give`, { clientIds: [sarah.id], startDate: '2027-01-04', publish: true });
  assert.equal(given.status, 200);
  const copy = (await coach.get(`/api/coach/programs/${given.body[0].programId}`)).body;
  assert.equal(copy.clientId, sarah.id);
  assert.equal(copy.weeks.length, source.weeks.length);
  assert.ok(copy.weeks[0].publishedAt);
  assert.equal(copy.weeks[1].publishedAt, null);
  const target = copy.weeks[0].workouts[0];
  const changed = structuredClone(target.content);
  changed.blocks[1].items[0].lines[0].name = 'Exercice de Sarah';
  assert.equal((await coach.put(`/api/coach/workouts/${target.id}`, { title: 'À elle', content: changed })).status, 200);
  const again = (await coach.get(`/api/coach/programs/${source.id}`)).body;
  assert.deepEqual(again.weeks[0].workouts[0].content, source.weeks[0].workouts[0].content, 'l’original n’a pas bougé');

  // Copier une séance vers deux semaines : elle prend une place vide, puis s'ajoute à la fin.
  const session = copy.weeks[0].workouts[1];
  const weeks = [copy.weeks[1].id, copy.weeks[2].id];
  const first = await coach.post(`/api/coach/workouts/${session.id}/copy`, { weekIds: weeks });
  assert.equal(first.status, 200);
  assert.ok(first.body.every((r: any) => r.position === session.position), 'la place du même numéro d’abord');
  let after = (await coach.get(`/api/coach/programs/${copy.id}`)).body;
  const slots = after.weeks[1].workouts.length;
  for (let i = 0; i < slots; i++) await coach.post(`/api/coach/workouts/${session.id}/copy`, { weekIds: [weeks[0]] });
  after = (await coach.get(`/api/coach/programs/${copy.id}`)).body;
  assert.equal(after.weeks[1].workouts.length, slots + 1, 'plus de place vide : elle s’ajoute');
  assert.ok(after.weeks[1].workouts.every((w: any) => w.itemCount > 0));
  const ids = after.weeks.flatMap((w: any) => w.workouts).flatMap((w: any) => w.content.blocks).map((b: any) => b.id);
  assert.ok(ids.length > 0);

  // Copier une semaine entière, avec +2,5 kg chaque semaine : tout d'un coup, et l'échauffement ne bouge pas.
  const loads = (w: any, kind: string) => w.workouts.map((x: any) => x.content.blocks.filter((b: any) => b.kind === kind).flatMap((b: any) => b.items).flatMap((i: any) => i.lines).flatMap((l: any) => (l.rows ?? [l]).map((r: any) => Number.parseFloat(r.load.replace(',', '.')))).filter(Number.isFinite));
  after = (await coach.get(`/api/coach/programs/${copy.id}`)).body;
  const [from] = after.weeks;
  const copied = await coach.post(`/api/coach/weeks/${from.id}/copy`, { weekIds: [after.weeks[1].id, after.weeks[3].id], addNew: true, progress: { by: 'load', amount: 2.5 } });
  assert.equal(copied.status, 200);
  assert.deepEqual(copied.body.positions, [2, 4, after.weeks.length + 1]);
  const grown = (await coach.get(`/api/coach/programs/${copy.id}`)).body;
  const base = loads(from, 'main');
  assert.ok(base.flat().length > 5);
  for (const [i, steps] of [[0, 0], [1, 1], [3, 2], [grown.weeks.length - 1, 3]]) {
    const got = loads(grown.weeks[i], 'main').slice(0, base.length);
    assert.deepEqual(got, base.map((w: number[]) => w.map((kg) => kg + steps * 2.5)), `semaine ${i + 1}`);
    assert.deepEqual(loads(grown.weeks[i], 'warmup').slice(0, base.length), loads(from, 'warmup'));
  }
  const blockIds = [0, 1, 3].flatMap((i) => grown.weeks[i].workouts.slice(0, base.length).flatMap((w: any) => w.content.blocks.map((b: any) => b.id)));
  assert.equal(new Set(blockIds).size, blockIds.length, 'chaque copie est indépendante');
  assert.equal((await coach.post(`/api/coach/weeks/${from.id}/copy`, {})).status, 400);
  assert.equal((await coach.post(`/api/coach/weeks/${from.id}/copy`, { weekIds: [source.weeks[0].id] })).status, 404, 'pas dans un autre programme');
  const started = source.weeks.find((w: any) => w.workouts.some((x: any) => x.logStatus));
  const other = source.weeks.find((w: any) => w.id !== started.id);
  assert.equal((await coach.post(`/api/coach/weeks/${other.id}/copy`, { weekIds: [started.id] })).status, 409, 'jamais par-dessus une semaine commencée');
  // Le coach voit ce que son client a fait la dernière fois, jamais ce qu'un autre a fait.
  assert.ok(Object.values(source.previous).some((p: any) => p.sets.length > 0));
  assert.notDeepEqual(grown.previous, source.previous);

  // Un nouveau client qui démarre avec un programme déjà prêt.
  const created = await coach.post('/api/coach/clients', { firstName: 'Nina', sourceProgramId: source.id });
  assert.equal(created.status, 200);
  const nina = (await coach.get(`/api/coach/clients/${created.body.id}`)).body;
  assert.equal(nina.program.title, source.title);
  assert.equal((await coach.post('/api/coach/clients', { firstName: 'X', sourceProgramId: '00000000-0000-4000-8000-000000000000' })).status, 404);
});

test('la marque du coach : pour ses clients seulement', async () => {
  const coach = new Agent(app);
  await coach.post('/api/auth/login', { email: 'coach@demo.test', password: 'mot-de-passe-demo' });
  const client = new Agent(app);
  await client.post('/api/auth/login', { email: 'client@demo.test', password: 'mot-de-passe-demo' });
  assert.equal((await client.get('/api/auth/state')).body.user.brand.color, null);

  assert.equal((await coach.put('/api/coach/brand', { name: 'Martins Coaching', color: '#2F55D4', titles: 'moderne', background: 'gris' })).status, 200);
  assert.equal((await coach.put('/api/coach/brand', { color: 'rouge' })).status, 400);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 7)]).toString('base64');
  const saved = await coach.put('/api/coach/brand/logo', { logo: png, icon: png, light: true });
  assert.equal(saved.status, 200);
  assert.equal((await coach.put('/api/coach/brand/logo', { logo: Buffer.from('<svg onload=alert(1)>'.repeat(9)).toString('base64'), icon: png, light: false })).status, 400, 'seulement de vraies images PNG');

  const brand = (await client.get('/api/auth/state')).body.user.brand;
  assert.deepEqual([brand.name, brand.color, brand.titles, brand.background, brand.logoLight], ['Martins Coaching', '#2f55d4', 'moderne', 'gris', true]);
  // Le logo se voit sans être connecté (page d'invitation) ; l'app installée porte le nom du coach.
  const visitor = new Agent(app);
  assert.equal((await visitor.raw('GET', brand.logoUrl)).type, 'image/png');
  assert.equal((await client.get('/manifest.webmanifest')).body.name, 'Martins Coaching');
  assert.notEqual((await visitor.get('/manifest.webmanifest')).body.name, 'Martins Coaching');
  assert.equal((await coach.get('/api/auth/state')).body.user.brand, null, 'l’espace du coach garde le style de l’app');

  // Un client ne peut pas changer la marque ; retirer le logo le retire partout.
  assert.equal((await client.put('/api/coach/brand', { name: 'Pirate' })).status, 403);
  assert.equal((await coach.del('/api/coach/brand/logo')).status, 200);
  assert.equal((await client.get('/api/auth/state')).body.user.brand.logoUrl, null);
  assert.equal((await visitor.raw('GET', brand.logoUrl)).status, 404);
});

test('historique : plus lourd est toujours un progrès', async () => {
  const { compareTops } = await import('../src/services/stats.ts');
  const t = (load: number | null, reps: number) => ({ loadKg: load, reps });
  assert.equal(compareTops(t(130, 7), t(112.5, 12)), 'up', 'plus lourd, moins de répétitions');
  assert.equal(compareTops(t(90, 8), t(92.5, 8)), 'down');
  assert.equal(compareTops(t(90, 12), t(92.5, 6)), 'up', 'un peu moins lourd, beaucoup plus de répétitions');
  assert.equal(compareTops(t(null, 12), t(30, 12)), 'same', 'charge pas notée : on ne juge pas');
  assert.equal(compareTops(t(null, 12), t(null, 10)), 'up');
  assert.equal(compareTops(t(50, 8), t(50, 8)), 'same');
});


test('premier jour : le bilan initial, mais pas encore le bilan de la semaine', async () => {
  const coach = new Agent(app);
  await coach.post('/api/auth/login', { email: 'coach@demo.test', password: 'mot-de-passe-demo' });
  const weekly = (await coach.get('/api/coach/forms')).body.find((f: any) => f.autoAssign === 'weekly');
  const full = (await coach.get(`/api/coach/forms/${weekly.id}`)).body;
  assert.equal((await coach.put(`/api/coach/forms/${weekly.id}`, { name: full.name, description: full.description, schema: full.schema, autoAssign: 'weekly', weeklyDay: 1 })).status, 200);
  const { link } = (await coach.post('/api/coach/clients', { firstName: 'Paul' })).body;
  const paul = new Agent(app);
  const token = link.path.split('/').pop();
  assert.equal((await paul.post(`/api/auth/access/${token}`, { email: 'paul@demo.test', password: 'mot-de-passe-paul', consent: true })).status, 200);
  const forms = (await paul.get('/api/me/home')).body.pendingForms;
  assert.equal(forms.length, 1);
  assert.notEqual(forms[0].name, full.name);
});

test('fermer les messages de l’accueil : ils ne reviennent pas, et rien n’est perdu', async () => {
  const jorian = new Agent(app);
  await jorian.post('/api/auth/login', { email: 'client@demo.test', password: 'mot-de-passe-demo' });
  const home = (await jorian.get('/api/me/home')).body;
  assert.ok(home.pendingForms.length >= 1 && home.replies.length >= 1, 'la démo a un bilan et une réponse');
  const [form] = home.pendingForms;
  const { logId } = home.replies[0];
  assert.equal((await jorian.post('/api/me/notices/close', { kind: 'form', id: form.id })).status, 200);
  assert.equal((await jorian.post('/api/me/notices/close', { kind: 'reply', id: logId })).status, 200);
  assert.equal((await jorian.post('/api/me/notices/close', { kind: 'days', id: home.program.id })).status, 200);
  const after = (await jorian.get('/api/me/home')).body;
  assert.ok(!after.pendingForms.some((f: any) => f.id === form.id));
  assert.ok(!after.replies.some((r: any) => r.logId === logId));
  assert.equal(after.askDays, false);
  assert.equal(after.unit, home.unit, 'les autres réglages restent');
  // Le bilan est toujours à remplir dans le profil, et la réponse toujours sous la séance.
  assert.ok((await jorian.get('/api/me/forms')).body.some((f: any) => f.id === form.id && f.status === 'pending'));
  assert.ok((await jorian.get(`/api/me/logs/${logId}`)).body.comments.length >= 1);
  // On ne ferme pas la réponse d'un autre : aucune erreur, aucun effet.
  assert.equal((await jorian.post('/api/me/notices/close', { kind: 'reply', id: form.id })).status, 200);
  assert.equal((await jorian.post('/api/me/notices/close', { kind: 'autre', id: form.id })).status, 400);
});

test('à traiter : le coach ferme une ligne ou tout, et peut annuler', async () => {
  const coach = new Agent(app);
  await coach.post('/api/auth/login', { email: 'coach@demo.test', password: 'mot-de-passe-demo' });
  const inbox = async () => (await coach.get('/api/coach/overview')).body.inbox as any[];
  const before = await inbox();
  assert.ok(before.length >= 1, 'la démo a au moins une séance à voir');
  const keys = before.map((i) => ({ kind: i.kind, id: i.id }));
  assert.equal((await coach.post('/api/coach/inbox/seen', { items: keys.slice(0, 1), seen: true })).status, 200);
  assert.equal((await inbox()).length, before.length - 1);
  assert.equal((await coach.post('/api/coach/inbox/seen', { items: keys, seen: true })).status, 200);
  assert.equal((await inbox()).length, 0);
  assert.equal((await coach.post('/api/coach/inbox/seen', { items: keys, seen: false })).status, 200);
  assert.deepEqual((await inbox()).map((i) => i.id).sort(), before.map((i) => i.id).sort(), 'annuler remet tout');

  const jorian = new Agent(app);
  await jorian.post('/api/auth/login', { email: 'client@demo.test', password: 'mot-de-passe-demo' });
  assert.equal((await jorian.post('/api/coach/inbox/seen', { items: keys, seen: true })).status, 403);
  assert.equal((await coach.post('/api/coach/inbox/seen', { items: [], seen: true })).status, 400);
});

test('un exercice remplacé en séance : statistiques, dernière fois et coach suivent le vrai exercice', async () => {
  const jorian = new Agent(app);
  await jorian.post('/api/auth/login', { email: 'client@demo.test', password: 'mot-de-passe-demo' });
  const home = (await jorian.get('/api/me/home')).body;
  const byName = (name: string) => Object.entries<any>(home.exercises).find(([, e]) => e.name === name)![0];
  const workout = home.program.weeks[0].workouts.find((w: any) => w.itemCount > 0 && !w.log);
  const items = workout.content.blocks.filter((b: any) => b.kind === 'main').flatMap((b: any) => b.items);
  const [first, second] = items;
  const set = (load: number) => ({ done: true, load, reps: 8, rpe: 8, dropLoad: null, dropReps: null });
  const squat = byName('Hack squat');
  const data = {
    items: {
      [first.id]: { skipped: false, lines: { [first.lines[0].id]: { sets: [set(50), set(60)], swaps: [{ from: 1, exerciseId: squat, name: 'nom écrit par le téléphone' }] } } },
      // Un exercice supprimé entre-temps (ou inventé) : la séance arrive quand même, sans lien.
      [second.id]: { skipped: false, lines: { [second.lines[0].id]: { sets: [set(12)], swaps: [{ from: 0, exerciseId: '99999999-9999-4999-8999-999999999999', name: 'Exercice disparu' }] } } },
    },
  };
  const now = new Date().toISOString();
  const sent = await jorian.put(`/api/me/workouts/${workout.id}/log`, { status: 'done', startedAt: now, finishedAt: now, durationS: 1200, sessionRpe: 7, clientNote: '', data, clientUpdatedAt: Date.now() + 5000 });
  assert.equal(sent.status, 200);
  const after = (await jorian.get('/api/me/home')).body;
  assert.deepEqual(after.previous[squat].sets.map((s: any) => s.loadKg), [60]);
  const history = (await jorian.get('/api/me/history')).body.find((h: any) => h.logId === sent.body.id);
  assert.deepEqual(history.exercises.map((e: any) => [e.name, e.loadKg]), [[first.lines[0].name, 50], ['Hack squat', 60], ['Exercice disparu', 12]]);

  const coach = new Agent(app);
  await coach.post('/api/auth/login', { email: 'coach@demo.test', password: 'mot-de-passe-demo' });
  const client = (await coach.get('/api/coach/overview')).body.clients.find((c: any) => c.firstName === 'Jorian');
  const seen = (await coach.get(`/api/coach/clients/${client.id}/logs/${sent.body.id}`)).body;
  assert.equal(seen.data.items[first.id].lines[first.lines[0].id].swaps[0].name, 'Hack squat', 'le nom vient de la bibliothèque');
  assert.equal(seen.content.blocks.flatMap((b: any) => b.items).find((i: any) => i.id === first.id).lines[0].name, first.lines[0].name, 'la séance prévue ne change pas');
});

test('bilans : le coach voit l’évolution de chaque chiffre, jamais les envois d’après', async () => {
  const coach = new Agent(app);
  await coach.post('/api/auth/login', { email: 'coach@demo.test', password: 'mot-de-passe-demo' });
  const client = (await coach.get('/api/coach/overview')).body.clients.find((c: any) => c.firstName === 'Jorian');
  const all = (await coach.get(`/api/coach/clients/${client.id}/forms`)).body.filter((f: any) => f.name === 'Bilan de la semaine' && f.status === 'submitted').sort((a: any, b: any) => a.submittedAt.localeCompare(b.submittedAt));
  assert.ok(all.length >= 6);
  const open = async (i: number) => (await coach.get(`/api/coach/form-assignments/${all[i].id}`)).body;
  const [first, third, last] = [await open(0), await open(2), await open(5)];
  const id = (label: string) => last.schema.sections.flatMap((s: any) => s.questions).find((q: any) => q.label === label).id;
  assert.deepEqual(first.history, {}, 'un premier bilan n’a pas d’évolution');
  assert.deepEqual(third.history[id('Ton poids ce matin')].map((p: any) => p.value), [74.2, 74.6, 75]);
  assert.deepEqual(last.history[id('Ton stress')].map((p: any) => p.value), [4, 4, 4, 3, 2, 2]);
  assert.equal(last.history[id('Comment se sont passées tes séances ?')], undefined, 'seulement les chiffres');
});
