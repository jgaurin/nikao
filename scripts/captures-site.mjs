// Refait les captures de la page d'accueil (web/public/landing), sur une démo aux noms inventés, dans une copie jetable :
//   DEMO_FICTIONAL=true SEED_DEMO=true APP_PORT=8084 DB_PORT=5443 docker compose -p niikao-site up -d --build
//   node scripts/captures-site.mjs        puis reconstruire et :  node scripts/captures-site.mjs og
//   docker compose -p niikao-site down -v (UNIQUEMENT ce projet)
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PHONE, env, open, sleep } from './audit/chrome.mjs';

const base = process.env.BASE ?? 'http://localhost:8084';
const tmp = mkdtempSync(path.join(tmpdir(), 'captures-'));
const dest = path.resolve(import.meta.dirname, '../web/public/landing');
const DESK = { width: 1280, height: 800, deviceScaleFactor: 1.5, mobile: false };
const c = await open({ base, out: tmp });
const save = async (name) => {
  await c.ev(() => document.fonts.ready.then(() => true));
  await sleep(500);
  await c.shot(name);
  execFileSync('python', ['-c', 'import sys;from PIL import Image;Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2],quality=86,method=6)', path.join(tmp, `${name}.png`), path.join(dest, `${name}.webp`)]);
  // Le haut de la page d'accueil, en petit pour les téléphones.
  if (['coach-dashboard', 'client-seance'].includes(name)) execFileSync('python', ['-c', 'import sys;from PIL import Image;i=Image.open(sys.argv[1]).convert("RGB");w=int(sys.argv[3]);i.resize((w,round(i.height*w/i.width)),Image.LANCZOS).save(sys.argv[2],quality=80,method=6)', path.join(tmp, `${name}.png`), path.join(dest, `${name}-petit.webp`), name === 'client-seance' ? '440' : '800']);
  console.log('✓', name);
};

if (process.argv[2] === 'og') {
  // L'image des liens partagés : le haut du site lui-même.
  await c.size({ width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  await c.go('/', 3500);
  await c.ev(() => document.querySelector('a[aria-label="Voir la suite"]')?.remove());
  await c.shot('og');
  execFileSync('python', ['-c', 'import sys;from PIL import Image;Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2],optimize=True)', path.join(tmp, 'og.png'), path.join(dest, 'og.png')]);
  process.exit(0);
}

/* ── Le client d'abord : sa séance en cours apparaît ensuite chez le coach ── */
await c.size(PHONE);
await c.login(env('DEMO_CLIENT_EMAIL'), env('DEMO_PASSWORD'));
const home = (await c.api('GET', '/me/home')).body;
if (home.coachFirstName !== 'Alex') throw new Error("Ce n'est pas la démo fictive : aucune vraie personne sur le site.");
await c.go('/accueil', 2500);
await save('client-accueil');
await c.go('/progres', 2500);
await c.ev(() => document.querySelector('main button[aria-expanded="false"]')?.click());
await sleep(900);
await save('client-progres');
const next = home.program.weeks.flatMap((w) => w.workouts).find((w) => w.log?.status !== 'done' && w.content.blocks.some((b) => b.items.length));
await c.go(`/seance/${next.id}/go`, 2500);
await c.click('Corps de séance');
await sleep(400);
await c.click('Valider la série 1', '#seance-contenu button');
await sleep(600);
await c.click('Passer', 'button');
await sleep(500);
await c.ev(() => document.querySelector('[aria-label^="Série 1 :"]')?.scrollIntoView({ block: 'start' }));
await save('client-seance');

/* ── Le coach ── */
await c.size(DESK);
await c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
const clients = (await c.api('GET', '/coach/overview')).body.clients;
const lea = clients.find((x) => x.firstName === 'Léa');
await c.go('/coach', 2500);
await save('coach-dashboard');
await c.go(`/coach/programmes/${lea.program.id}`, 3000);
// Une séance à venir, avec un exercice ouvert sur ses séries.
await c.click('Séance 3');
await sleep(900);
await c.ev(() => document.querySelectorAll('section button[aria-expanded="false"]')[2]?.click());
await sleep(900);
await save('coach-programme');
const logs = (await c.api('GET', `/coach/clients/${lea.id}/logs`)).body;
const log = (logs.logs ?? logs).find?.((l) => l.status === 'done');
await c.go(log ? `/coach/clients/${lea.id}/seances/${log.id}` : `/coach/clients/${lea.id}/seances`, 2500);
await save('coach-suivi');
const form = (await c.api('GET', '/coach/forms')).body;
await c.go(`/coach/formulaires/${(form.forms ?? form)[0].id}`, 2500);
await save('coach-formulaire');
await c.api('PUT', '/coach/brand', { name: 'Morel Coaching', color: '#7a2fd0', titles: 'moderne', background: 'blanc' });
await c.go('/coach/marque', 2500);
await save('coach-marque');
await c.api('PUT', '/coach/brand', { name: '', color: null, titles: 'sport', background: 'creme' });

/* ── Sa page publique (le modèle « Muscle et force », tel quel) ── */
await c.go('/coach/page', 2500);
await c.click('Muscle et force');
await sleep(600);
await c.click('Mettre en ligne');
await sleep(1200);
const { slug } = (await c.api('GET', '/coach/site')).body;
await c.go(`/c/${slug}`, 2500);
await save('page-coach');
await c.size(PHONE);
await c.go(`/c/${slug}`, 2500);
await save('page-coach-tel');
process.exit(0);
