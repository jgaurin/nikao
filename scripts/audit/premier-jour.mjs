// Le tout premier jour : un client qui reçoit son invitation, et un coach qui n'a encore rien.
// Usage : node scripts/audit/premier-jour.mjs <dossier> [projet docker compose]
import { execSync } from 'node:child_process';
import path from 'node:path';
import { PC, PHONE, SMALL_PHONE, env, measure, open, sleep } from './chrome.mjs';

const out = path.resolve(process.argv[2] ?? 'premier-jour');
const project = process.argv[3] ?? process.env.PROJET ?? 'niikao-perfection';
const c = await open({ out });
let bad = 0;
const screen = async (name, min = 44) => {
  const m = await c.ev(measure, min);
  await c.shot(name);
  bad += m.problems.length;
  console.log(`${m.problems.length ? '✗' : '✓'} ${name} (${m.words} mots) ${m.problems.slice(0, 6).join(' | ')}`);
};
const stamp = Date.now();
let clientId;
try {
  await c.size(PC);
  await c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
  const jorian = (await c.api('GET', '/coach/overview')).body.clients.find((x) => x.firstName === 'Jorian');
  const made = (await c.api('POST', '/coach/clients', { firstName: 'Nina', sourceProgramId: jorian.program.id, startDate: new Date().toISOString().slice(0, 10) })).body;
  clientId = made.id;

  await c.size(SMALL_PHONE);
  await c.send('Network.clearBrowserCookies');
  await c.go(made.link.path, 2000);
  await screen('1-invitation');
  await c.fill('input[type=email]', `nina-${stamp}@demo.test`);
  await c.fill('input[type=password]', 'mot-de-passe-de-test');
  await c.click('', 'input[type=checkbox]');
  await c.click('Créer mon compte');
  await sleep(2500);
  await c.size(PHONE);
  await screen('2-accueil');
  for (const [name, url] of [['3-programme', '/programme'], ['4-progres', '/progres'], ['5-seances', '/progres?onglet=seances'], ['6-corps', '/progres?onglet=corps'], ['7-apprendre', '/apprendre'], ['8-planning', '/planning']]) {
    await c.go(url);
    await screen(name);
  }
  await c.go('/accueil');
  await c.click('À remplir', 'a');
  await sleep(1200);
  await screen('9-bilan');

  const email = `coach-${stamp}@demo.test`;
  const res = execSync(`docker compose -p ${project} exec -T app node server/src/cli.ts creer-coach Paul Durand ${email}`, { encoding: 'utf8', cwd: path.resolve(import.meta.dirname, '../..'), env: { DB_PORT: '5442', APP_PORT: '8083', ...process.env } });
  const link = /\/nouveau-mot-de-passe\/\S+|\/invitation\/\S+/.exec(res)?.[0];
  await c.size(PC);
  await c.send('Network.clearBrowserCookies');
  if (!link) throw new Error(`pas de lien dans : ${res.slice(0, 200)}`);
  await c.go(link, 2000);
  await c.fill('input[type=password]', 'mot-de-passe-de-test');
  await c.click('Enregistrer', 'button');
  await sleep(2500);
  await screen('10-coach-vide', 32);
  for (const [name, url] of [['11-coach-modeles', '/coach/modeles'], ['12-coach-exercices', '/coach/exercices'], ['13-coach-marque', '/coach/marque']]) {
    await c.go(url, 2200);
    await screen(name, 32);
  }
} catch (err) {
  bad++;
  console.log('ÉCHEC', err.stack);
  await c.shot('echec');
} finally {
  if (clientId) {
    await c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
    await c.api('DELETE', `/coach/clients/${clientId}`);
  }
  console.log(`${bad} problèmes, erreurs : ${JSON.stringify([...new Set(c.errors)])}`);
  c.close();
  process.exit(bad ? 1 : 0);
}
