// La séance sans réseau, dans un vrai Chrome : le serveur est coupé pour de bon, puis rallumé.
// Usage : node scripts/audit/hors-ligne.mjs <dossier> [projet docker compose]
import { execSync } from 'node:child_process';
import path from 'node:path';
import { PHONE, env, open, sleep } from './chrome.mjs';

const out = path.resolve(process.argv[2] ?? 'hors-ligne');
const project = process.argv[3] ?? process.env.PROJET ?? 'niikao-perfection';
const docker = (cmd) => execSync(`docker compose -p ${project} ${cmd}`, { stdio: 'ignore', cwd: path.resolve(import.meta.dirname, '../..') });
const c = await open({ out });
let bad = 0;
const check = (name, ok, detail = '') => {
  if (!ok) bad++;
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const text = () => c.ev(() => document.body.innerText);
const PNG = async () => c.ev(async () => {
  const k = document.createElement('canvas');
  k.width = 300;
  k.height = 100;
  const x = k.getContext('2d');
  x.fillStyle = '#2f55d4';
  x.fillRect(10, 10, 280, 80);
  return k.toDataURL('image/png').split(',')[1];
});
try {
  await c.size(PHONE);
  await c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
  const png = await PNG();
  await c.api('PUT', '/coach/brand', { name: 'Martins Coaching', color: '#2f55d4', titles: 'moderne' });
  await c.api('PUT', '/coach/brand/logo', { logo: png, icon: png, light: false });
  await c.login(env('DEMO_CLIENT_EMAIL'), env('DEMO_PASSWORD'));
  await c.go('/accueil', 3000);
  check('service worker actif', (await c.ev(() => navigator.serviceWorker.ready.then((r) => r.active.state))).startsWith('activ'));
  await c.go('/accueil', 2500);
  const home = (await c.api('GET', '/me/home')).body;
  const session = home.program.weeks.flatMap((w) => w.workouts).find((w) => w.itemCount > 0 && w.log?.status !== 'done');
  for (const p of ['/progres', '/apprendre', '/accueil']) await c.go(p, 1800);

  docker('stop app');
  await sleep(1500);
  await c.go('/accueil', 3500);
  check("l'accueil s'ouvre", /Salut Jorian/i.test(await text()));
  check('la marque du coach est gardée (couleur et logo)', await c.ev(() => getComputedStyle(document.documentElement).getPropertyValue('--color-brand').trim() === '#2f55d4' && (document.querySelector('img[alt="Martins Coaching"]')?.naturalWidth ?? 0) > 0));
  await c.shot('accueil');
  await c.go('/programme', 3000);
  check('le programme se consulte', /Semaine \d/i.test(await text()));
  await c.go(`/seance/${session.id}/go`, 3500);
  check('la séance se lance', /suivant|Terminer/i.test(await text()));
  await c.click('Corps de séance');
  const clicked = await c.ev(() => {
    const b = [...document.querySelectorAll('#seance-contenu button')].find((x) => /^(Valider la série|Fait)/.test(x.innerText.trim()));
    b?.click();
    return b?.innerText.trim();
  });
  await sleep(1500);
  const local = () => c.ev((id) => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith(id)))), session.id);
  check('la série notée est gardée sur le téléphone', (await local())?.dirty === true, clicked);
  const warned = async () => /attente d'envoi|Pas de réseau/i.test(await text());
  for (let i = 0; i < 20 && !(await warned()); i++) await sleep(500);
  check('un bandeau prévient', await warned());
  const photos = await c.ev(() => [...document.querySelectorAll('button img')].map((i) => i.naturalWidth > 0));
  check('les photos des exercices sont là, même jamais ouvertes', photos.length > 2 && photos.every(Boolean), `${photos.filter(Boolean).length} / ${photos.length}`);
  await c.shot('seance');
  // Le téléphone a gardé les données d'une version d'avant (exercices sans nom) : remplacer un exercice ne plante pas.
  await c.ev(async () => {
    const cache = await caches.open('api-v1');
    const old = await (await cache.match('/api/me/home')).json();
    for (const e of Object.values(old.exercises)) for (const k of ['name', 'category', 'archived']) delete e[k];
    await cache.put('/api/me/home', new Response(JSON.stringify(old), { headers: { 'Content-Type': 'application/json' } }));
  });
  await c.go(`/seance/${session.id}/go`, 3500);
  await c.click('Corps de séance');
  await c.click('Remplacer', '#seance-contenu button');
  await sleep(1500);
  check("données d'une ancienne version : remplacer ne plante pas", /Faire à la place/i.test(await text()) && /suivant|Terminer/i.test(await text()));
  await c.shot('ancienne-version');
  for (const [name, p, re] of [['les progrès', '/progres', /Records/i], ['les leçons', '/apprendre', /RPE/]]) {
    await c.go(p, 3000);
    check(`${name} restent consultables`, re.test(await text()));
  }

  docker('start app');
  for (let i = 0; i < 40; i++) {
    if (await fetch(`${process.env.BASE ?? 'http://localhost:8083'}/api/health`).then((r) => r.ok, () => false)) break;
    await sleep(1000);
  }
  let sent = false;
  for (let i = 0; i < 60 && !sent; i++) {
    await sleep(1000);
    sent = (await local())?.dirty === false;
  }
  check('au retour du réseau, la séance part toute seule', sent);
} catch (err) {
  check('déroulé complet', false, err.stack);
} finally {
  docker('start app');
  await sleep(6000);
  await c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD')).catch(() => undefined);
  await c.api('DELETE', '/coach/brand/logo');
  await c.api('PUT', '/coach/brand', {});
  console.log(bad ? `${bad} points ont échoué` : 'Tout est bon');
  c.close();
  process.exit(bad ? 1 : 0);
}
