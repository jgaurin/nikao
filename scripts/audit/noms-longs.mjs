// Le coach écrit ce qu'il veut : noms et consignes très longs. Rien ne doit être coupé ni déborder. Tout est remis à la fin.
// Usage : node scripts/audit/noms-longs.mjs <dossier de sortie>
import path from 'node:path';
import { PC, SMALL_PHONE, env, measure, open, sleep } from './chrome.mjs';

const c = await open({ out: path.resolve(process.argv[2] ?? 'audit') });
const coach = () => c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
const client = () => c.login(env('DEMO_CLIENT_EMAIL'), env('DEMO_PASSWORD'));
const PROGRAM = 'Préparation générale hypertrophie haut du corps bloc numéro 2';
const SESSION = 'Haut du corps lourd et rappel jambes explosif';
const EXERCISE = 'Développé couché haltères prise neutre sur banc incliné à 30 degrés';
const NOTE = 'Garde les omoplates serrées et les pieds au sol, descends lentement jusqu’à la poitrine, marque un vrai temps d’arrêt, puis remonte sans verrouiller les coudes.';

let bad = 0;
const look = async (name, url, min, act) => {
  await c.go(url, 2400);
  await act?.();
  await sleep(300);
  const problems = (await c.ev(measure, min))?.problems ?? ['mesure impossible'];
  await c.shot(name);
  bad += problems.length;
  console.log(`${problems.length ? '✗' : '✓'} ${name}${problems.length ? `\n    ${problems.join('\n    ')}` : ''}`);
};

let undo = async () => undefined;
try {
  await c.size(SMALL_PHONE);
  await client();
  const { program } = (await c.api('GET', '/me/home')).body;
  const todo = program.weeks.flatMap((w) => w.workouts).find((w) => w.log?.status !== 'done' && JSON.stringify(w.content).includes('"exerciseId"'));
  if (!todo) throw new Error('aucune séance à faire avec des exercices');
  const long = structuredClone(todo.content);
  let n = 0;
  const rename = (o) => {
    if (Array.isArray(o)) return o.forEach(rename);
    if (!o || typeof o !== 'object') return;
    if (typeof o.note === 'string' && Array.isArray(o.lines)) o.note = NOTE;
    if (typeof o.name === 'string' && 'exerciseId' in o && ++n) o.name = `${EXERCISE} ${n}`;
    Object.values(o).forEach(rename);
  };
  rename(long);
  await coach();
  undo = async () => {
    await coach();
    const a = await c.api('PATCH', `/coach/programs/${program.id}`, { title: program.title });
    const b = await c.api('PUT', `/coach/workouts/${todo.id}`, { title: todo.title ?? '', content: todo.content });
    if (a.status !== 200 || b.status !== 200) console.log('ÉCHEC : noms pas remis');
  };
  const a = await c.api('PATCH', `/coach/programs/${program.id}`, { title: PROGRAM });
  const b = await c.api('PUT', `/coach/workouts/${todo.id}`, { title: SESSION, content: long });
  if (a.status !== 200 || b.status !== 200 || !n) throw new Error(`renommage impossible (${a.status}, ${b.status}, ${n})`);

  await client();
  await look('client-accueil', '/accueil', 44);
  await look('client-programme', `/programme?seance=${todo.id}`, 44, () => c.click('récup', 'main button[aria-expanded]'));
  await look('client-planning', '/planning', 44);
  await look('client-seance', `/seance/${todo.id}/go`, 44, () => c.click('Corps de séance'));
  await coach();
  const week = program.weeks.find((w) => w.workouts.some((x) => x.id === todo.id));
  for (const [suffix, size, min] of [['', PC, 32], ['-tel', SMALL_PHONE, 44]]) {
    await c.size(size);
    await look(`coach-accueil${suffix}`, '/coach', min);
    await look(`coach-programme${suffix}`, `/coach/programmes/${program.id}`, min, async () => {
      await c.click(`Semaine ${week.position}`, 'button');
      await c.ev((t) => [...document.querySelectorAll('[role=tab], button')].find((e) => e.innerText?.includes(t) || e.getAttribute('aria-label')?.includes(t))?.click(), SESSION);
      await sleep(400);
      await c.click('', 'section[aria-label="Corps de séance"] [role=button]');
    });
    await look(`coach-donner${suffix}`, `/coach/programmes/${program.id}`, min, () => c.click('Donner'));
  }
} catch (err) {
  bad++;
  console.log('ÉCHEC', err.stack);
} finally {
  await undo().catch((err) => console.log('ÉCHEC : noms pas remis', err.message));
  const errors = [...new Set(c.errors)];
  console.log(`\nNoms longs : ${bad} problèmes, erreurs : ${JSON.stringify(errors)}`);
  c.close();
  process.exit(bad ? 1 : 0);
}
