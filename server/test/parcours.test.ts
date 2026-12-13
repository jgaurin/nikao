import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { DEFAULT_BRAND } from '../../shared/brand.ts';
import type { FastifyInstance } from 'fastify';
import { addDays, mondayOf, todayIso } from '../../shared/dates.ts';
import { emptySet, type LogUpsert } from '../../shared/log.ts';
import { newItem, newLine, type WorkoutContent } from '../../shared/workout.ts';
import { Agent, startTestApp } from './helpers.ts';

/**
 * Le parcours complet, de bout en bout, contre une vraie base : installation, invitation,
 * programme, séance faite sur le téléphone, statistiques, messages, formulaires, sécurité.
 * Les étapes se suivent : chacune s'appuie sur la précédente.
 */

let app: FastifyInstance;
let close: () => Promise<void>;
let coach: Agent;
let client: Agent;
let visitor: Agent;

const S: Record<string, any> = {};
const PASSWORD = 'mot-de-passe-de-test';

before(async () => {
  ({ app, close } = await startTestApp());
  coach = new Agent(app);
  client = new Agent(app);
  visitor = new Agent(app);
});

after(async () => {
  await close();
});

test('installation : le premier compte coach demande le bon code', async () => {
  const state = await visitor.get('/api/auth/state');
  assert.equal(state.body.needsSetup, true);
  assert.equal(state.body.user, null);

  const wrong = await coach.post('/api/auth/setup', { code: 'faux', firstName: 'Lucas', lastName: 'Martins', email: 'lucas@test.fr', password: PASSWORD });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error, 'bad_code');

  const ok = await coach.post('/api/auth/setup', { code: 'code-de-test', firstName: 'Lucas', lastName: 'Martins', email: 'Lucas@Test.fr', password: PASSWORD });
  assert.equal(ok.status, 200);
  const me = await coach.get('/api/auth/state');
  assert.equal(me.body.user.role, 'coach');
  assert.equal(me.body.user.email, 'lucas@test.fr');
  assert.equal(me.body.needsSetup, false);

  // Inscriptions fermées (réglage par défaut) : personne ne peut créer d'espace coach depuis la page d'accueil.
  assert.equal(state.body.signupOpen, false);
  assert.equal((await visitor.post('/api/auth/signup', { firstName: 'X', lastName: 'Y', email: 'x@test.fr', password: PASSWORD, terms: true })).status, 403);

  const again = await visitor.post('/api/auth/setup', { code: 'code-de-test', firstName: 'X', lastName: 'Y', email: 'x@test.fr', password: PASSWORD });
  assert.equal(again.status, 403);
});

test('un nouveau coach a sa bibliothèque et ses formulaires de base', async () => {
  const exercises = await coach.get('/api/coach/exercises');
  assert.ok(exercises.body.length > 60);
  assert.ok(exercises.body.some((e: any) => e.name === 'Deadlift' && e.category === 'Dos'));
  const forms = await coach.get('/api/coach/forms');
  assert.deepEqual(forms.body.map((f: any) => f.name), ['Bilan initial', 'Bilan de la semaine', 'Bilan de fin de programme']);
  assert.equal(forms.body[0].autoAssign, 'on_join');
  S.forms = forms.body;
});

test('invitation : le client crée son compte avec le lien', async () => {
  const created = await coach.post('/api/coach/clients', { firstName: 'Jorian', lastName: 'Gaurin' });
  assert.equal(created.status, 200);
  assert.match(created.body.link.path, /^\/invitation\/.+/);
  S.clientId = created.body.id;
  const token = created.body.link.path.split('/').pop();

  const info = await visitor.get(`/api/auth/access/${token}`);
  assert.deepEqual(info.body, { kind: 'invite', firstName: 'Jorian', coachFirstName: 'Lucas', email: null, brand: DEFAULT_BRAND });

  const noConsent = await client.post(`/api/auth/access/${token}`, { email: 'jorian@test.fr', password: PASSWORD });
  assert.equal(noConsent.body.error, 'consent');
  const taken = await client.post(`/api/auth/access/${token}`, { email: 'lucas@test.fr', password: PASSWORD, consent: true });
  assert.equal(taken.status, 409);
  const short = await client.post(`/api/auth/access/${token}`, { email: 'jorian@test.fr', password: 'court', consent: true });
  assert.equal(short.status, 400);

  const ok = await client.post(`/api/auth/access/${token}`, { email: 'jorian@test.fr', password: PASSWORD, consent: true });
  assert.equal(ok.status, 200);
  const me = await client.get('/api/auth/state');
  assert.equal(me.body.user.role, 'client');
  assert.equal(me.body.user.coachFirstName, 'Lucas');

  const reused = await visitor.get(`/api/auth/access/${token}`);
  assert.equal(reused.status, 404);

  const home = await client.get('/api/me/home');
  assert.equal(home.body.program, null);
  assert.deepEqual(home.body.pendingForms.map((f: any) => f.name), ['Bilan initial']);
  S.intakeId = home.body.pendingForms[0].id;
});

test('chacun chez soi : rôles et propriété des données', async () => {
  assert.equal((await visitor.get('/api/coach/overview')).status, 401);
  assert.equal((await client.get('/api/coach/overview')).status, 403);
  assert.equal((await coach.get('/api/me/home')).status, 403);
  const csrf = await coach.call('POST', '/api/coach/clients', { firstName: 'Pirate' }, { origin: 'https://ailleurs.example', host: 'localhost' });
  assert.equal(csrf.status, 403);

  const { createCoach } = await import('../src/services/accounts.ts');
  await createCoach({ firstName: 'Autre', lastName: 'Coach', email: 'autre@test.fr', password: PASSWORD });
  const other = new Agent(app);
  assert.equal((await other.post('/api/auth/login', { email: 'autre@test.fr', password: PASSWORD })).status, 200);
  assert.equal((await other.get(`/api/coach/clients/${S.clientId}`)).status, 404);
  assert.equal((await other.get('/api/coach/overview')).body.clients.length, 0);
  S.other = other;
});

/** Les exercices du corps de séance (premier bloc « main »). */
const mainOf = (content: WorkoutContent) => content.blocks.find((b) => b.kind === 'main')!.items;

/** Ancienne forme (avant les blocs) : une presse avec une série dégressive après chaque série. */
const presse = () => ({
  ...newItem({ sets: '3', rest: "1-3'", lines: [newLine({ name: 'Presse', reps: '8 à 12', rpe: '8', load: '115 kg', pctRm: '~75%', tempo: '3010' })] }),
  drop: { reps: 'MAX', rpe: '10', load: '90 kg', pctRm: '' },
});

test('programme : création, séance, exercice créé à la volée, envoi, copie avec progression', async () => {
  const monday = mondayOf(todayIso());
  const noDate = await coach.post('/api/coach/programs', { clientId: S.clientId, title: 'Hypertrophie' });
  assert.equal(noDate.status, 400);
  const created = await coach.post('/api/coach/programs', { clientId: S.clientId, title: 'Hypertrophie', startDate: monday, weeksCount: 8, workoutsPerWeek: 3 });
  assert.equal(created.status, 200);
  S.programId = created.body.id;

  let program = (await coach.get(`/api/coach/programs/${S.programId}`)).body;
  assert.equal(program.weeks.length, 8);
  assert.equal(program.weeks[0].workouts.length, 3);
  assert.equal(program.clientName, 'Jorian Gaurin');
  const [w1, w2] = program.weeks;
  S.week1 = w1.id;
  S.workout1 = w1.workouts[0].id;
  S.workout2 = w1.workouts[1].id;

  // Le coach envoie encore l'ancienne forme (un téléphone pas à jour) : elle est convertie en blocs.
  const content = {
    cooldown: [],
    warmup: [newItem({ sets: '1', lines: [newLine({ name: 'Vélo', time: "3'" })] })],
    main: [newItem({ sets: '4', rest: "1-3'", lines: [newLine({ name: 'deadlift', reps: '8', rpe: '7 à 8', load: '90 kg', pctRm: '~70%' })] }), presse(), newItem({ sets: '3', lines: [newLine({ name: 'Zercher squat', reps: '6' }), newLine({ name: '' })] })],
  };
  const saved = await coach.put(`/api/coach/workouts/${S.workout1}`, { title: 'Bas du corps', content });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.content.blocks.map((b: any) => b.kind), ['warmup', 'main', 'cooldown']);
  const lines = mainOf(saved.body.content).flatMap((i: any) => i.lines);
  assert.deepEqual(lines[1].rows.map((r: any) => r.tag), [null, 'drop', null, 'drop', null, 'drop'], 'la dégressive devient une série détaillée');
  assert.equal(lines[1].rows[1].load, '90 kg');
  assert.ok(lines[0].exerciseId, 'un exercice existant est retrouvé sans tenir compte des majuscules');
  assert.ok(lines[2].exerciseId, 'un exercice inconnu est créé');
  assert.equal(lines[3].exerciseId, null);
  S.content = saved.body.content;
  S.deadliftId = lines[0].exerciseId;
  const library = (await coach.get('/api/coach/exercises')).body;
  assert.ok(library.some((e: any) => e.name === 'Zercher squat'));
  assert.equal(library.filter((e: any) => e.name.toLowerCase() === 'deadlift').length, 1);

  // Tant que la semaine n'est pas envoyée, le client ne voit rien.
  assert.equal((await client.get('/api/me/home')).body.program.weeks.length, 0);
  assert.equal((await coach.patch(`/api/coach/weeks/${S.week1}`, { published: true })).status, 200);
  const home = (await client.get('/api/me/home')).body;
  assert.equal(home.program.weeks.length, 1);
  assert.equal(home.program.weeks[0].workouts[0].title, 'Bas du corps');
  assert.equal(home.program.weeks[0].from, monday);
  assert.equal(home.program.weeks[0].to, addDays(monday, 6));

  // « Importer une séance » : l'éditeur reprend le contenu d'une autre séance et l'enregistre.
  assert.equal((await coach.put(`/api/coach/workouts/${w2.workouts[0].id}`, { title: 'Bas du corps', content: S.content })).status, 200);
  program = (await coach.get(`/api/coach/programs/${S.programId}`)).body;
  const copy = program.weeks[1].workouts[0];
  assert.equal(mainOf(copy.content)[0].lines[0].load, '90 kg');
  assert.equal(copy.itemCount, 4);
  assert.equal(program.weeks[1].publishedAt, null);

  // « Tout envoyer » n'envoie que les semaines qui contiennent une séance préparée.
  await coach.patch(`/api/coach/programs/${S.programId}`, { publishAll: true });
  program = (await coach.get(`/api/coach/programs/${S.programId}`)).body;
  assert.deepEqual(program.weeks.map((w: any) => w.publishedAt !== null), [true, true, false, false, false, false, false, false]);
});

function logOf(content: WorkoutContent, patch: Partial<LogUpsert> = {}): LogUpsert {
  const [deadlift, press] = mainOf(content);
  const set = (load: number, reps: number, rpe: number | null = null) => ({ ...emptySet(), done: true, load, reps, rpe });
  const start = new Date(Date.now() - 3_600_000);
  return {
    status: 'in_progress',
    startedAt: start.toISOString(),
    finishedAt: null,
    durationS: null,
    sessionRpe: null,
    clientNote: '',
    clientUpdatedAt: Date.now(),
    data: {
      items: {
        [deadlift.id]: { skipped: false, lines: { [deadlift.lines[0].id]: { sets: [set(90, 8, 8), set(90, 8, 8), set(90, 8, 9), set(90, 7, 10)] } } },
        [press.id]: { skipped: false, lines: { [press.lines[0].id]: { sets: [set(115, 12, 8), set(90, 15), set(115, 11, 8), set(90, 12), { ...emptySet() }] } } },
      },
    },
    ...patch,
  };
}

test('séance : le téléphone envoie son journal, la version la plus récente gagne', async () => {
  const url = `/api/me/workouts/${S.workout1}/log`;
  const draft = await client.put(url, logOf(S.content));
  assert.equal(draft.status, 200);
  assert.equal(draft.body.status, 'in_progress');
  S.logId = draft.body.id;
  // Une séance en cours ne compte pas encore dans les statistiques, ni pour le coach.
  assert.equal((await client.get('/api/me/stats')).body.totals.sessions, 0);
  assert.equal((await coach.get('/api/coach/overview')).body.inbox.length, 0);

  const now = Date.now();
  const done = await client.put(url, logOf(S.content, { status: 'done', finishedAt: new Date().toISOString(), durationS: 3480, sessionRpe: 8, clientNote: 'La dernière série de deadlift était dure.', clientUpdatedAt: now + 1000 }));
  assert.equal(done.body.status, 'done');
  assert.equal(done.body.id, S.logId);

  const stale = await client.put(url, logOf(S.content, { clientUpdatedAt: now - 60_000 }));
  assert.equal(stale.body.status, 'done', 'un envoi plus ancien ne remplace pas la séance terminée');

  const home = (await client.get('/api/me/home')).body;
  assert.equal(home.program.weeks[0].workouts[0].log.status, 'done');
  assert.equal(home.previous[S.deadliftId].sets.length, 4);
  assert.equal(home.previous[S.deadliftId].sets[0].loadKg, 90);
  assert.equal(home.oneRms[S.deadliftId], 112, '90 kg × 8 → 1RM estimé 112 kg avec la formule du coach');

  const notMine = await client.put(`/api/me/workouts/${S.programId}/log`, logOf(S.content));
  assert.equal(notMine.status, 404);
});

test('statistiques : volume, 1RM estimé, assiduité', async () => {
  const stats = (await client.get('/api/me/stats')).body;
  assert.equal(stats.totals.sessions, 1);
  const volume = 90 * 31 + 115 * 23 + 90 * 27;
  assert.equal(stats.totals.volumeKg, volume);
  assert.equal(stats.weeks.length, 12);
  assert.equal(stats.weeks.at(-1).volumeKg, volume);
  assert.equal(stats.weeks.at(-1).sets, 6);
  const deadlift = stats.exercises.find((e: any) => e.name === 'Deadlift');
  assert.deepEqual(deadlift.best, { loadKg: 90, reps: 8, e1rm: 112, on: todayIso() });
  assert.equal(deadlift.series.at(-1).e1rm, 112);
  assert.deepEqual(stats.adherence, { done: 1, planned: 1 }, 'une seule séance préparée et envoyée cette semaine');
  const forCoach = (await coach.get(`/api/coach/clients/${S.clientId}/stats`)).body;
  assert.equal(forCoach.totals.volumeKg, volume);
});

test('suivi : le coach voit la séance, répond, le client lit la réponse', async () => {
  let overview = (await coach.get('/api/coach/overview')).body;
  const row = overview.clients.find((c: any) => c.id === S.clientId);
  assert.deepEqual(row.week, { done: 1, planned: 1 });
  assert.equal(row.program.weekPosition, 1);
  assert.ok(row.flags.some((f: any) => f.kind === 'log'));
  assert.ok(row.flags.some((f: any) => f.kind === 'harder'), 'RPE 9 et 10 pour un RPE prévu de 7 à 8');
  assert.equal(overview.inbox.length, 1);
  assert.equal(overview.inbox[0].title, 'Séance 1 · Bas du corps terminée');
  assert.match(overview.inbox[0].detail, /deadlift était dure/);

  const detail = (await coach.get(`/api/coach/clients/${S.clientId}/logs/${S.logId}`)).body;
  assert.equal(detail.setsDone, 6);
  assert.equal(detail.setsPlanned, 11);
  assert.equal(detail.rpeDelta, 0.5);
  overview = (await coach.get('/api/coach/overview')).body;
  assert.equal(overview.inbox.length, 0, 'ouvrir la séance la marque comme vue');

  const reply = await coach.post(`/api/coach/clients/${S.clientId}/logs/${S.logId}/comments`, { body: 'Garde 90 kg la semaine prochaine.' });
  assert.equal(reply.body.length, 1);
  assert.equal(reply.body[0].mine, true);

  let home = (await client.get('/api/me/home')).body;
  assert.equal(home.replies.length, 1);
  assert.equal(home.replies[0].body, 'Garde 90 kg la semaine prochaine.');
  const mine = (await client.get(`/api/me/logs/${S.logId}`)).body;
  assert.equal(mine.comments[0].mine, false);
  assert.equal(mine.comments[0].authorName, 'Lucas');
  home = (await client.get('/api/me/home')).body;
  assert.equal(home.replies.length, 0);

  await client.post(`/api/me/logs/${S.logId}/comments`, { body: 'Ok, merci !' });
  overview = (await coach.get('/api/coach/overview')).body;
  assert.equal(overview.inbox[0].kind, 'comment');
  assert.equal((await coach.get(`/api/coach/clients/${S.clientId}/logs`)).body[0].unread, 1);

  // Fermer la ligne sans l'ouvrir : un autre coach n'y peut rien, le sien oui, et il peut annuler.
  const message = { kind: 'comment', id: overview.inbox[0].id };
  const log = { kind: 'log', id: S.logId };
  const size = async () => (await coach.get('/api/coach/overview')).body.inbox.length;
  const had = await size();
  await S.other.post('/api/coach/inbox/seen', { items: [message], seen: true });
  assert.equal(await size(), had);
  await coach.post('/api/coach/inbox/seen', { items: [message], seen: true });
  assert.equal(await size(), had - 1);
  await S.other.post('/api/coach/inbox/seen', { items: [message, log], seen: false });
  assert.equal(await size(), had - 1);
  await coach.post('/api/coach/inbox/seen', { items: [message], seen: false });
  assert.equal(await size(), had);
});

test('une séance faite est protégée, et garde sa prescription du jour', async () => {
  assert.equal((await coach.del(`/api/coach/workouts/${S.workout1}`)).status, 409);
  assert.equal((await client.del(`/api/me/workouts/${S.workout1}/log`)).status, 409);
  const changed = structuredClone(S.content) as WorkoutContent;
  mainOf(changed)[0].lines[0].load = '100 kg';
  await coach.put(`/api/coach/workouts/${S.workout1}`, { title: 'Bas du corps', content: changed });
  const detail = (await client.get(`/api/me/logs/${S.logId}`)).body;
  assert.equal(mainOf(detail.content)[0].lines[0].load, '90 kg');
});

test('charges de référence : le test du coach passe avant les estimations', async () => {
  const added = await coach.post(`/api/coach/clients/${S.clientId}/one-rms`, { exerciseId: S.deadliftId, loadKg: 110, reps: 6 });
  assert.equal(added.body[0].valueKg, 128);
  assert.equal((await client.get('/api/me/home')).body.oneRms[S.deadliftId], 128);
  const tooMany = await coach.post(`/api/coach/clients/${S.clientId}/one-rms`, { exerciseId: S.deadliftId, loadKg: 60, reps: 20 });
  assert.equal(tooMany.status, 400);
  const removed = await coach.del(`/api/coach/clients/${S.clientId}/one-rms/${added.body[0].id}`);
  assert.equal(removed.body.length, 0);
});

test('modèles : enregistrer un programme comme modèle, le réutiliser', async () => {
  const template = await coach.post(`/api/coach/programs/${S.programId}/template`, { title: 'Hypertrophie 8 semaines' });
  const list = (await coach.get('/api/coach/programs?status=template')).body;
  assert.equal(list.length, 1);
  assert.equal(list[0].clientId, null);
  assert.equal(list[0].weeksCount, 8);

  const second = (await coach.post('/api/coach/clients', { firstName: 'Sarah', email: 'sarah@test.fr' })).body;
  const created = await coach.post('/api/coach/programs', { clientId: second.id, title: 'Remise en route', startDate: todayIso(), sourceProgramId: template.body.id });
  const program = (await coach.get(`/api/coach/programs/${created.body.id}`)).body;
  assert.equal(program.weeks.length, 8);
  assert.equal(program.weeks[0].workouts[0].title, 'Bas du corps');
  assert.equal(program.weeks[0].publishedAt, null, 'une copie repart en brouillon');

  // Supprimer une semaine au milieu : les suivantes remontent d'un cran.
  const third = program.weeks[2];
  const fourthTitle = program.weeks[3].workouts[0].title;
  assert.equal((await coach.del(`/api/coach/weeks/${third.id}`)).status, 200);
  const shorter = (await coach.get(`/api/coach/programs/${created.body.id}`)).body;
  assert.deepEqual(shorter.weeks.map((w: any) => w.position), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(shorter.weeks[2].workouts[0].title, fourthTitle);
  // Une semaine dont le client a déjà fait une séance (ou une semaine d'avant) reste protégée.
  assert.equal((await coach.del(`/api/coach/weeks/${S.week1}`)).status, 409);

  // Un autre coach ne peut pas lire ce programme (donc ni l'importer).
  assert.equal((await S.other.get(`/api/coach/programs/${created.body.id}`)).status, 404);

  // Un nouveau programme pour le même client archive l'ancien, sans rien effacer.
  const next = await coach.post('/api/coach/programs', { clientId: second.id, title: 'Suite', startDate: todayIso(), weeksCount: 4, workoutsPerWeek: 2 });
  const detail = (await coach.get(`/api/coach/clients/${second.id}`)).body;
  assert.equal(detail.program.id, next.body.id);
  assert.equal(detail.pastPrograms.length, 1);
  S.secondId = second.id;
});

test("photo d'un exercice : le coach l'envoie, son client la voit, personne d'autre", async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
  assert.equal((await coach.raw('PUT', `/api/coach/exercises/${S.deadliftId}/image`, Buffer.from('pas une image'), 'text/plain')).status, 400);
  const sent = await coach.raw('PUT', `/api/coach/exercises/${S.deadliftId}/image`, jpeg, 'image/jpeg');
  assert.equal(sent.status, 200);
  const library = (await coach.get('/api/coach/exercises')).body;
  const imageUrl: string = library.find((e: any) => e.id === S.deadliftId).imageUrl;
  assert.match(imageUrl, /^\/api\/exercise-images\/.+\?v=\d+$/);
  const seen = await client.raw('GET', imageUrl);
  assert.equal(seen.status, 200);
  assert.equal(seen.type, 'image/jpeg');
  assert.deepEqual(seen.bytes, jpeg);
  assert.equal((await client.get('/api/me/home')).body.exercises[S.deadliftId].imageUrl, imageUrl);
  assert.equal((await S.other.raw('GET', imageUrl)).status, 404, "un autre coach ne voit pas la photo");
  assert.equal((await S.other.raw('PUT', `/api/coach/exercises/${S.deadliftId}/image`, jpeg, 'image/jpeg')).status, 404);
  assert.equal((await coach.del(`/api/coach/exercises/${S.deadliftId}/image`)).body.imageUrl, '');
  assert.equal((await client.raw('GET', imageUrl)).status, 404);

  // La bibliothèque de départ arrive avec les images de la banque ; le coach en change ou les retire.
  const squat = library.find((e: any) => e.name === 'Squat');
  assert.equal(squat.bankId, 'Barbell_Squat');
  assert.equal((await coach.patch(`/api/coach/exercises/${squat.id}`, { bankId: 'Front_Barbell_Squat' })).body.bankId, 'Front_Barbell_Squat');
  assert.equal((await coach.patch(`/api/coach/exercises/${squat.id}`, { bankId: '../etc' })).status, 400);
  assert.equal((await coach.patch(`/api/coach/exercises/${squat.id}`, { bankId: '' })).body.bankId, '');
});

test('renommer un exercice suit partout', async () => {
  const renamed = await coach.patch(`/api/coach/exercises/${S.deadliftId}`, { name: 'Soulevé de terre', videoUrl: 'https://exemple.fr/video' });
  assert.equal(renamed.status, 200);
  const program = (await coach.get(`/api/coach/programs/${S.programId}`)).body;
  assert.equal(mainOf(program.weeks[0].workouts[0].content)[0].lines[0].name, 'Soulevé de terre');
  const stats = (await client.get('/api/me/stats')).body;
  assert.ok(stats.exercises.some((e: any) => e.name === 'Soulevé de terre'));
  assert.equal((await client.get('/api/me/home')).body.exercises[S.deadliftId].videoUrl, 'https://exemple.fr/video');
  assert.equal((await coach.patch(`/api/coach/exercises/${S.deadliftId}`, { name: 'presse' })).status, 409);
  assert.equal((await coach.patch(`/api/coach/exercises/${S.deadliftId}`, { videoUrl: 'javascript:alert(1)' })).status, 400);
});

test('formulaires : brouillon, questions conditionnelles, envoi, objectif mis à jour', async () => {
  const form = (await client.get(`/api/me/forms/${S.intakeId}`)).body;
  const byLabel = (label: string) => form.schema.sections.flatMap((s: any) => s.questions).find((q: any) => q.label === label);
  const answers: Record<string, unknown> = { [byLabel('Ton objectif principal').id]: 'Force' };

  const draft = await client.put(`/api/me/forms/${S.intakeId}`, { answers });
  assert.equal(draft.body.status, 'pending');
  assert.equal(draft.body.started, true);
  const early = await client.put(`/api/me/forms/${S.intakeId}`, { answers, submit: true });
  assert.equal(early.status, 400);
  assert.equal(early.body.error, 'missing_answers');

  const fill: Record<string, unknown> = {
    'Date de naissance': '2000-05-14',
    Sexe: 'Homme',
    Taille: 180,
    Poids: 76.5,
    'Ton activité dans la journée': 'Assis la plupart du temps',
    'Sur quels mouvements veux-tu progresser ?': ['Squat'],
    "Pourquoi c'est important pour toi ?": 'Me sentir plus fort.',
    'Depuis quand fais-tu de la musculation ?': '6 mois à 2 ans',
    'As-tu déjà suivi un programme ?': 'Non',
    'Combien de séances par semaine ?': '3',
    'Combien de temps par séance ?': '1 h',
    "Où t'entraînes-tu ?": 'Salle de sport',
    'As-tu une douleur ou une blessure en ce moment ?': 'Non',
    'Un problème de santé à signaler (cœur, tension, asthme, diabète…) ?': 'Non',
    "Combien d'heures dors-tu par nuit ?": 7,
    'La qualité de ton sommeil': 4,
    'Ton niveau de stress': 2,
    // Réponse à une question masquée (objectif ≠ perte de poids) : elle ne doit pas être gardée.
    'Poids visé': 70,
  };
  for (const [label, value] of Object.entries(fill)) answers[byLabel(label).id] = value;
  const sent = await client.put(`/api/me/forms/${S.intakeId}`, { answers, submit: true });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.status, 'submitted');
  assert.equal(byLabel('Poids visé').id in sent.body.answers, false);
  assert.equal((await client.put(`/api/me/forms/${S.intakeId}`, { answers })).status, 409);

  const detail = (await coach.get(`/api/coach/clients/${S.clientId}`)).body;
  assert.equal(detail.goal, 'Force');
  assert.deepEqual((await client.get('/api/me/stats')).body.weights, [{ on: todayIso(), kg: 76.5 }]);

  const overview = (await coach.get('/api/coach/overview')).body;
  const item = overview.inbox.find((i: any) => i.kind === 'form');
  assert.equal(item.title, 'Bilan initial');
  for (const [who, seen, left] of [[S.other, true, 1], [coach, true, 0], [S.other, false, 0], [coach, false, 1]] as const) {
    await who.post('/api/coach/inbox/seen', { items: [{ kind: 'form', id: item.id }], seen });
    assert.equal((await coach.get('/api/coach/overview')).body.inbox.filter((i: any) => i.kind === 'form').length, left);
  }
  const read = (await coach.get(`/api/coach/form-assignments/${S.intakeId}`)).body;
  assert.equal(read.coachSeen, true);
  assert.equal((await S.other.get(`/api/coach/form-assignments/${S.intakeId}`)).status, 404);
});

test('formulaires : le coach modifie son modèle, l’envoie, et les envois gardent leur version', async () => {
  const weekly = S.forms.find((f: any) => f.name === 'Bilan de la semaine');
  const schema = structuredClone(weekly.schema);
  schema.sections[0].questions[0].label = '';
  schema.sections[0].questions.push({ id: 'nouvelle', label: 'Ton humeur', help: '', type: 'scale', required: false, options: [], unit: '', showIf: null, maps: null });
  const saved = await coach.put(`/api/coach/forms/${weekly.id}`, { name: 'Bilan du dimanche', description: '', schema, autoAssign: 'none', weeklyDay: 7 });
  assert.equal(saved.status, 200, 'un libellé vide ne bloque pas l’enregistrement');

  const sent = await coach.post(`/api/coach/forms/${weekly.id}/send`, { clientIds: [S.clientId, S.secondId], message: 'À remplir ce soir.' });
  assert.equal(sent.body.sent, 2);
  const pending = (await client.get('/api/me/home')).body.pendingForms;
  assert.deepEqual(pending.map((f: any) => f.name), ['Bilan du dimanche']);

  schema.sections[0].questions.pop();
  await coach.put(`/api/coach/forms/${weekly.id}`, { name: 'Bilan du dimanche', description: '', schema, autoAssign: 'weekly', weeklyDay: 1 });
  const mine = (await client.get(`/api/me/forms/${pending[0].id}`)).body;
  assert.ok(mine.schema.sections[0].questions.some((q: any) => q.id === 'nouvelle'), 'le formulaire déjà envoyé garde ses questions');
  assert.equal(mine.message, 'À remplir ce soir.');

  // Envoi hebdomadaire automatique (jour 1 = lundi : toujours dû) : un seul par semaine, même si l'app est ouverte dix fois.
  await client.get('/api/me/home');
  const again = (await client.get('/api/me/home')).body.pendingForms;
  assert.equal(again.length, 2);

  const list = (await coach.get('/api/coach/forms')).body;
  assert.equal(list.find((f: any) => f.id === weekly.id).pending, 3);
  const copy = await coach.post('/api/coach/forms', { sourceId: weekly.id });
  assert.equal((await coach.get(`/api/coach/forms/${copy.body.id}`)).body.name, 'Bilan du dimanche (copie)');
  assert.equal((await coach.del(`/api/coach/forms/${copy.body.id}`)).status, 200);
  assert.equal((await coach.get(`/api/coach/forms/${copy.body.id}`)).status, 404);
});

test('comptes : mot de passe, lien de secours, archivage, export, suppression', async () => {
  const wrong = await client.post('/api/auth/password', { current: 'pas-le-bon', next: 'un-nouveau-mot-de-passe' });
  assert.equal(wrong.status, 400);
  assert.equal((await client.post('/api/auth/password', { current: PASSWORD, next: 'un-nouveau-mot-de-passe' })).status, 200);
  assert.equal((await client.get('/api/me/home')).status, 200, 'la session courante reste ouverte');

  const phone = new Agent(app);
  assert.equal((await phone.post('/api/auth/login', { email: 'JORIAN@test.fr', password: PASSWORD })).status, 400);
  assert.equal((await phone.post('/api/auth/login', { email: 'JORIAN@test.fr', password: 'un-nouveau-mot-de-passe' })).status, 200);

  const link = (await coach.post(`/api/coach/clients/${S.clientId}/access-link`)).body;
  assert.equal(link.kind, 'reset');
  const token = link.path.split('/').pop();
  assert.equal((await visitor.post(`/api/auth/access/${token}`, { password: 'encore-un-autre-mot' })).status, 200);
  assert.equal((await phone.get('/api/me/home')).status, 401, 'un nouveau mot de passe déconnecte les autres appareils');
  assert.equal((await visitor.get('/api/me/home')).status, 200);

  await coach.patch(`/api/coach/clients/${S.clientId}`, { archived: true });
  assert.equal((await visitor.get('/api/me/home')).status, 401);
  assert.equal((await phone.post('/api/auth/login', { email: 'jorian@test.fr', password: 'encore-un-autre-mot' })).status, 403);
  await coach.patch(`/api/coach/clients/${S.clientId}`, { archived: false, privateNotes: 'Épaule droite fragile.' });
  assert.equal((await coach.get(`/api/coach/clients/${S.clientId}`)).body.status, 'active');
  assert.equal((await phone.post('/api/auth/login', { email: 'jorian@test.fr', password: 'encore-un-autre-mot' })).status, 200);

  const exported = (await phone.get('/api/me/export')).body;
  assert.equal(exported.seances.length, 1);
  assert.equal(exported.formulaires.length, 3);
  assert.equal(JSON.stringify(exported).includes('Épaule droite'), false, 'les notes privées du coach ne sont pas exportées');

  assert.equal((await phone.post('/api/me/delete-account', { password: 'faux' })).status, 400);
  assert.equal((await phone.post('/api/me/delete-account', { password: 'encore-un-autre-mot' })).status, 200);
  assert.equal((await coach.get(`/api/coach/clients/${S.clientId}`)).status, 404);
  assert.equal((await coach.get('/api/coach/overview')).body.clients.length, 1);

  assert.equal((await coach.post('/api/auth/logout')).status, 200);
  assert.equal((await coach.get('/api/coach/overview')).status, 401);
});
