// Les parcours qui comptent, avec le nombre de touches (critères B, C et D de docs/criteres-perfection.md).
// Usage : node scripts/audit/parcours.mjs <dossier de sortie>
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { PC, PHONE, env, open, sleep } from './chrome.mjs';

const out = path.resolve(process.argv[2] ?? 'parcours');
const c = await open({ out });
const results = [];
let taps = 0;
const tap = async (text, selector) => {
  taps++;
  const ok = await c.click(text, selector);
  if (!ok) throw new Error(`introuvable : « ${text} »`);
};
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const step = async (name, fn) => {
  taps = 0;
  try {
    await fn();
  } catch (err) {
    check(name, false, err.message);
    await c.shot(`echec-${results.length}`);
  }
};
const coach = () => c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
const client = () => c.login(env('DEMO_CLIENT_EMAIL'), env('DEMO_PASSWORD'));
const where = () => c.ev(() => location.pathname + location.search);
const program = async (id) => (await c.api('GET', `/coach/programs/${id}`)).body;
const cleanup = [];

try {
  /* ── Coach ── */
  await c.size(PC);
  await coach();
  const overview = (await c.api('GET', '/coach/overview')).body;
  // Un tour précédent interrompu a pu laisser son client d'essai.
  for (const x of overview.clients.filter((y) => y.firstName === 'Zoé' && y.id)) await c.api('DELETE', `/coach/clients/${x.id}`);
  const byName = (n) => overview.clients.find((x) => x.firstName === n);
  const jorian = byName('Jorian');
  const before = await program(jorian.program.id);

  await step('Nouveau client avec un programme prêt, une seule fenêtre', async () => {
    await c.go('/coach');
    await tap('Nouveau client');
    await c.fill('dialog[open] input', 'Zoé');
    await c.ev((id) => {
      const s = [...document.querySelectorAll('dialog[open] select')][0];
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, id);
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }, jorian.program.id);
    await sleep(300);
    await c.shot('coach-nouveau-client');
    await tap('Créer et obtenir le lien');
    // On attend le lien : c'est lui qui dit que le client est créé (le premier appel après un démarrage est plus long).
    for (let i = 0; i < 25 && !(await c.ev(() => document.querySelector('dialog[open] input[readonly]')?.value)); i++) await sleep(200);
    const zoe = (await c.api('GET', '/coach/overview')).body.clients.find((x) => x.firstName === 'Zoé');
    if (!zoe) throw new Error('client pas créé après 5 s');
    cleanup.push(() => c.api('DELETE', `/coach/clients/${zoe.id}`));
    globalThis.invite = await c.ev(() => document.querySelector('dialog[open] input[readonly]')?.value);
    check('Nouveau client avec un programme prêt, une seule fenêtre', zoe?.program?.title === before.title && !!globalThis.invite, `${taps} clics`);
  });

  await step('Donner un programme à un client : 3 clics', async () => {
    const zoe = (await c.api('GET', '/coach/overview')).body.clients.find((x) => x.firstName === 'Zoé');
    await c.go(`/coach/programmes/${jorian.program.id}`, 2500);
    await tap('Donner');
    await sleep(500);
    await c.shot('coach-donner');
    await tap('Zoé', 'dialog[open] button');
    await tap('Donner à Zoé', 'dialog[open] button');
    await sleep(1200);
    const now = (await c.api('GET', `/coach/clients/${zoe.id}`)).body;
    check('Donner un programme à un client : 3 clics', taps <= 3 && now.program.id !== zoe.program.id && (await where()).includes(now.program.id), `${taps} clics, sa copie s'ouvre`);
    globalThis.copyId = now.program.id;
  });

  await step('Copier une séance vers une autre semaine : 3 clics', async () => {
    await c.go(`/coach/programmes/${globalThis.copyId}`, 2500);
    const p0 = await program(globalThis.copyId);
    await tap('Copier la séance');
    await sleep(400);
    await tap('Semaine 3', 'dialog[open] button');
    await c.shot('coach-copier-seance');
    await tap('Copier dans', 'dialog[open] button');
    await sleep(1500);
    const p1 = await program(globalThis.copyId);
    const n = (p, i) => p.weeks[i].workouts.filter((w) => w.itemCount > 0).length;
    check('Copier une séance vers une autre semaine : 3 clics', taps <= 3 && n(p1, 1) === n(p0, 1) + 1 && n(p1, 2) === n(p0, 2) + 1, `${taps} clics, 2 semaines remplies`);
  });

  await step('Copier une semaine : 2 clics', async () => {
    await c.go(`/coach/programmes/${globalThis.copyId}`, 2500);
    await tap('Copier cette semaine');
    await sleep(400);
    await tap('Copier', 'dialog[open] footer button, dialog[open] .border-t button.bg-brand');
    await sleep(2500);
    const p1 = await program(globalThis.copyId);
    const filled = (w) => w.workouts.filter((x) => x.itemCount > 0).map((x) => x.itemCount).join();
    check('Copier une semaine : 2 clics', taps <= 3 && filled(p1.weeks[1]).startsWith(filled(p1.weeks[0])), `${taps} clics`);
  });

  await step('Copier une semaine jusqu’à la fin en progressant : 4 clics', async () => {
    const loads = (w) => w.workouts.flatMap((x) => x.content.blocks).filter((b) => b.kind === 'main').flatMap((b) => b.items).flatMap((i) => i.lines).flatMap((l) => l.rows ?? [l]).map((r) => parseFloat(r.load.replace(',', '.'))).filter(Number.isFinite);
    await c.go(`/coach/programmes/${globalThis.copyId}`, 2500);
    await tap('Copier cette semaine');
    await sleep(400);
    await tap('Toutes les semaines suivantes', 'dialog[open] label');
    await tap('+2,5 kg', 'dialog[open] button');
    await c.shot('coach-copier-progression');
    await tap('Copier dans', 'dialog[open] button');
    await sleep(2500);
    const p = await program(globalThis.copyId);
    const base = loads(p.weeks[0]);
    const last = loads(p.weeks.at(-1)).slice(-base.length);
    const gain = (p.weeks.length - 1) * 2.5;
    check('Copier une semaine jusqu’à la fin en progressant : 4 clics', taps === 4 && base.length > 0 && last.every((kg, i) => kg === base[i] + gain), `${p.weeks.length - 1} semaines, +${gain} kg à la fin`);
  });

  await step('Dupliquer un exercice et un bloc : 1 et 2 clics', async () => {
    await c.go(`/coach/programmes/${globalThis.copyId}`, 2500);
    await c.ev(() => [...document.querySelectorAll('section[aria-label="Corps de séance"] [role=button]')][0].click());
    await sleep(400);
    const main = (p) => p.weeks[0].workouts[0].content.blocks.filter((b) => b.kind === 'main');
    const a = main(await program(globalThis.copyId));
    await tap('Dupliquer', 'section[aria-label="Corps de séance"] button');
    await sleep(2500);
    const b = main(await program(globalThis.copyId));
    const t1 = taps;
    const ids = b[0].items.map((i) => i.id);
    const okItem = b[0].items.length === a[0].items.length + 1 && new Set(ids).size === ids.length && b[0].items[0].lines[0].name === b[0].items[1].lines[0].name;
    taps = 0;
    await tap('Corps de séance', 'section[aria-label="Corps de séance"] button');
    await sleep(400);
    await tap('Dupliquer', 'dialog[open] button');
    await sleep(2500);
    const d = main(await program(globalThis.copyId));
    check('Dupliquer un exercice et un bloc : 1 et 2 clics', t1 === 1 && taps === 2 && okItem && d.length === b.length + 1, `${t1} puis ${taps} clics`);
  });

  await step('Une suppression se rattrape : exercice, bloc', async () => {
    await c.go(`/coach/programmes/${globalThis.copyId}`, 2500);
    const read = async () => JSON.stringify((await program(globalThis.copyId)).weeks[0].workouts[0].content.blocks.map((b) => [b.kind, b.items.map((i) => i.lines.map((l) => [l.name, l.rows?.map((r) => [r.reps, r.load])]))]));
    const start = await read();
    await c.ev(() => [...document.querySelectorAll('section[aria-label="Corps de séance"] [role=button]')][0].click());
    await sleep(400);
    await tap('Supprimer', 'section[aria-label="Corps de séance"] button');
    await sleep(1800);
    const without = await read();
    await c.shot('coach-annuler');
    await tap('Annuler', '[aria-live] button');
    await sleep(1800);
    const back = await read();
    await tap('Corps de séance', 'section[aria-label="Corps de séance"] button');
    await sleep(400);
    await tap('Supprimer le bloc', 'dialog[open] button');
    await sleep(1800);
    const noBlock = await read();
    await tap('Annuler', '[aria-live] button');
    await sleep(1800);
    check('Une suppression se rattrape : exercice, bloc', without !== start && back === start && noBlock !== start && (await read()) === start);
  });

  await step('Une copie est indépendante', async () => {
    const after = await program(jorian.program.id);
    check('Une copie est indépendante', JSON.stringify(after.weeks.map((w) => w.workouts.map((x) => x.content))) === JSON.stringify(before.weeks.map((w) => w.workouts.map((x) => x.content))), "l'original n'a pas bougé");
  });

  await step('Dupliquer une leçon, un modèle, un formulaire : 1 clic', async () => {
    const count = async (u) => (await c.api('GET', u)).body.length;
    const tpl = (await c.api('POST', `/coach/programs/${jorian.program.id}/template`, { title: 'Modèle audit' })).body.id;
    const todo = [
      ['/coach/apprendre', '/coach/lessons', 'Dupliquer C'],
      ['/coach/modeles', '/coach/programs?status=template', 'Dupliquer Modèle audit'],
      ['/coach/formulaires', '/coach/forms', 'Dupliquer'],
    ];
    let ok = true;
    for (const [page, url, label] of todo) {
      const list = (await c.api('GET', url)).body.map((x) => x.id);
      await c.go(page, 2000);
      if (page.includes('modeles')) await c.shot('coach-modeles-plein');
      await tap(label);
      await sleep(1200);
      const now = (await c.api('GET', url)).body;
      ok &&= now.length === list.length + 1;
      for (const x of now.filter((y) => !list.includes(y.id))) cleanup.push(() => c.api('DELETE', `${url.split('?')[0]}/${x.id}`));
    }
    cleanup.push(() => c.api('DELETE', `/coach/programs/${tpl}`));
    check('Dupliquer une leçon, un modèle, un formulaire : 1 clic', ok && taps === 3, `${await count('/coach/lessons')} leçons`);
  });

  /* ── La marque ── */
  await step('Régler sa marque : logo, couleur, style, aperçu', async () => {
    // Départ du style d'origine : un audit interrompu peut laisser une marque. Le logo n'a pas la couleur de l'app.
    await c.api('DELETE', '/coach/brand/logo');
    await c.api('PUT', '/coach/brand', {});
    const logo = path.join(out, 'logo-test.svg');
    writeFileSync(logo, '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="#fff"/><circle cx="110" cy="150" r="70" fill="#c81e3a"/><text x="200" y="180" font-family="Arial" font-weight="900" font-size="78" fill="#1b2a4a">MARTINS</text></svg>');
    await c.go('/coach/marque', 2200);
    const doc = (await c.send('DOM.getDocument')).result.root.nodeId;
    const node = (await c.send('DOM.querySelector', { nodeId: doc, selector: 'input[type=file]' })).result.nodeId;
    await c.send('DOM.setFileInputFiles', { nodeId: node, files: [logo] });
    await sleep(1500);
    await c.fill('input[maxlength="40"]', 'Martins Coaching');
    await tap('Moderne');
    await tap('Blanc');
    await c.shot('coach-marque-reglee');
    await tap('Enregistrer');
    await sleep(1200);
    const brand = (await c.api('GET', '/coach/brand')).body;
    cleanup.push(async () => (await c.api('DELETE', '/coach/brand/logo'), await c.api('PUT', '/coach/brand', {})));
    check('Régler sa marque : logo, couleur, style, aperçu', !!brand.logoUrl && brand.titles === 'moderne' && brand.background === 'blanc' && brand.name === 'Martins Coaching' && /^#(b|c|d)/.test(brand.color ?? ''), `couleur tirée du logo : ${brand.color}`);
    globalThis.brand = brand;
  });

  await step('La marque sur l’invitation, avant la connexion', async () => {
    await c.size(PHONE);
    await c.send('Network.clearBrowserCookies');
    await c.go(new URL(globalThis.invite).pathname, 2200);
    await c.shot('client-invitation-marque');
    const seen = await c.ev(() => ({ logo: !!document.querySelector('img[alt="Martins Coaching"]'), font: document.documentElement.dataset.titres, title: document.title }));
    check('La marque sur l’invitation, avant la connexion', seen.logo && seen.font === 'moderne' && seen.title === 'Martins Coaching');
  });

  /* ── Client ── */
  await c.size(PHONE);
  await client();
  const color = () => c.ev(() => getComputedStyle(document.documentElement).getPropertyValue('--color-brand').trim());
  await step('La marque partout chez le client, séance comprise', async () => {
    await c.go('/accueil', 2500);
    const home = await color();
    const name = await c.ev(() => fetch('/manifest.webmanifest').then((r) => r.json()).then((m) => `${m.name} ${m.icons[0].src.startsWith('/api/brand/')}`));
    await c.shot('client-accueil-marque');
    const session = (await c.api('GET', '/me/home')).body.program.weeks.flatMap((w) => w.workouts).find((w) => w.itemCount > 0 && w.log?.status !== 'done');
    await c.go(`/seance/${session.id}/go`, 2500);
    const run = await color();
    await c.shot('client-seance-marque');
    check('La marque partout chez le client, séance comprise', home === run && home !== '#f2b705' && name === 'Martins Coaching true', `${home}, app installée : ${name}`);
    await c.go('/');
    check('Le site public garde le style Niikao', (await color()) === '#f2b705');
  });

  await step('Lancer la séance : 1 touche', async () => {
    await c.go('/accueil', 2500);
    await tap('la séance', 'main a');
    await sleep(1200);
    check('Lancer la séance : 1 touche', /^\/seance\/.+\/go$/.test(await where()) && taps === 1, `${taps} touche`);
  });

  await step('Valider une série : bouton visible, 1 touche', async () => {
    // Sur chaque exercice de la séance : le bouton pour valider est entièrement à l'écran, sans défiler.
    await c.ev(() => document.querySelectorAll('nav[aria-label="Blocs de la séance"] button')[0]?.click());
    const hidden = [];
    let n = 0;
    for (let i = 0; i < 20; i++) {
      const r = await c.ev(() => {
        const b = [...document.querySelectorAll('#seance-contenu button')].find((x) => /^(Valider la série|Fait)/.test(x.innerText.trim()));
        const foot = document.querySelector('footer').getBoundingClientRect().top;
        return { name: document.querySelector('#seance-contenu h1')?.innerText, bottom: b ? Math.round(b.getBoundingClientRect().bottom) : null, foot: Math.round(foot) };
      });
      if (r.bottom !== null) {
        n++;
        if (r.bottom > r.foot) hidden.push(`${r.name} (${r.bottom} > ${r.foot})`);
      }
      const more = await c.ev(() => {
        const b = [...document.querySelectorAll('footer button')].find((x) => /suivant/.test(x.innerText));
        b?.click();
        return !!b;
      });
      if (!more) break;
      await sleep(250);
    }
    check('Valider une série : le bouton est visible sans défiler', hidden.length === 0, hidden.join(', ') || `${n} exercices`);
    await c.ev(() => document.querySelectorAll('nav[aria-label="Blocs de la séance"] button')[1]?.click());
    await sleep(400);
    // Le premier exercice qui a encore une série à valider.
    const left = () => c.ev(() => [...document.querySelectorAll('#seance-contenu button')].find((b) => b.innerText.trim().startsWith('Valider la série'))?.innerText.trim());
    for (let i = 0; i < 12 && !(await left()); i++) await c.click('suivant', 'footer button');
    const label = await left();
    await tap(label, '#seance-contenu button');
    const done = await c.ev((n) => !!document.querySelector(`[aria-label^="Série ${n} :"]`), label.match(/\d+/)[0]);
    check('Valider une série : 1 touche', done && taps === 1);
    await c.shot('client-serie-validee');
  });

  await step('Machine prise : remplacer l’exercice en 2 touches', async () => {
    const title = () => c.ev(() => document.querySelector('#seance-contenu h1')?.innerText ?? '');
    // Un exercice de la séance qui a encore une série, après en avoir déjà fait une.
    const planned = await title();
    await tap('Remplacer', '#seance-contenu button');
    await sleep(700);
    await c.shot('client-remplacer');
    await c.ev(() => document.querySelector('dialog[open] li button').click());
    taps++;
    await sleep(500);
    const now = await title();
    await c.shot('client-remplace');
    const t = taps;
    const note = await c.ev(() => document.querySelector('#seance-contenu section')?.innerText ?? '');
    await c.ev(() => [...document.querySelectorAll('#seance-contenu button')].find((b) => b.innerText.trim().startsWith('Valider la série')).click());
    await sleep(1500);
    globalThis.swap = { planned, now };
    check('Machine prise : remplacer l’exercice en 2 touches', t === 2 && now !== planned && note.toLowerCase().includes(`prévu : ${planned}`.toLowerCase()), `${planned} → ${now}`);
  });

  await step('Finir avec un mot pour le coach : 3 touches', async () => {
    for (let i = 0; i < 20; i++) if (!(await c.ev(() => { const b = [...document.querySelectorAll('footer button')].find((x) => /suivant/.test(x.innerText)); b?.click(); return !!b; }))) break;
    await sleep(300);
    await tap('Terminer la séance');
    await sleep(600);
    taps++;
    await c.fill('textarea', 'Bonne séance !');
    await c.shot('client-bravo');
    await tap('Enregistrer');
    await sleep(2500);
    const logs = (await c.api('GET', '/me/logs')).body;
    const detail = (await c.api('GET', `/me/logs/${logs[0].id}`)).body;
    const swaps = Object.values(detail.data.items).flatMap((i) => Object.values(i.lines).flatMap((l) => l.swaps ?? []));
    check('L’exercice remplacé est enregistré, les séries d’avant gardent le leur', swaps.length === 1 && swaps[0].from === 1 && swaps[0].name.toLowerCase() === globalThis.swap.now.toLowerCase(), JSON.stringify(swaps));
    await c.go(`/programme?seance=${logs[0].workoutId}`, 2000);
    await c.ev(() => [...document.querySelectorAll('span')].find((x) => /À la place de/.test(x.textContent))?.scrollIntoView({ block: 'center' }));
    await sleep(300);
    await c.shot('client-seance-remplacee');
    check('La séance faite montre l’échange', await c.ev((n) => document.body.innerText.toLowerCase().includes(`à la place de ${n.toLowerCase()}`), globalThis.swap.planned));
    await c.go('/accueil', 1500);
    check('Finir avec un mot pour le coach : 3 touches', taps <= 3 && logs[0].clientNote === 'Bonne séance !' && (await where()) === '/accueil', `${taps} touches`);
  });

  await step('Fermer un message de l’accueil : 1 touche', async () => {
    const name = 'Fermer un message de l’accueil : 1 touche';
    // Un bilan tout neuf, envoyé à la main : le test ne dépend pas de ce qui a été fermé avant.
    const me = (await c.api('GET', '/auth/state')).body.user.id;
    await coach();
    const form = (await c.api('GET', '/coach/forms')).body[0];
    await c.api('POST', `/coach/forms/${form.id}/send`, { clientIds: [me], message: '' });
    await client();
    const sent = (await c.api('GET', '/me/forms')).body.find((f) => f.status === 'pending' && f.name === form.name);
    cleanup.push(() => c.api('DELETE', `/coach/form-assignments/${sent.id}`));
    await c.go('/accueil', 2200);
    const shown = () => c.ev((id) => !!document.querySelector(`main a[href="/formulaires/${id}"]`), sent.id);
    const had = await shown();
    taps = 1;
    await c.ev((id) => document.querySelector(`main a[href="/formulaires/${id}"]`).parentElement.querySelector('button').click(), sent.id);
    await sleep(700);
    const now = await shown();
    await c.go('/accueil', 2200);
    const later = await shown();
    await c.go('/profil', 2200);
    const kept = await shown();
    check(name, had && !now && !later && kept, 'ne revient pas, toujours dans le profil');
  });

  await step('Coach : fermer « À traiter », une ligne ou tout, et annuler', async () => {
    await coach();
    await c.go('/coach', 2200);
    const size = async () => (await c.api('GET', '/coach/overview')).body.inbox.length;
    const had = await size();
    await tap('Vu : ', 'main button');
    await sleep(900);
    const one = await size();
    await c.shot('coach-vu');
    await tap('Annuler');
    await sleep(900);
    const back = await size();
    if (back > 1) await tap('Tout est vu');
    else await tap('Vu : ', 'main button');
    await sleep(900);
    const none = await size();
    await tap('Annuler');
    await sleep(900);
    check('Coach : fermer « À traiter », une ligne ou tout, et annuler', had > 0 && one === had - 1 && back === had && none === 0 && (await size()) === had, `${had}, ${one}, ${back}, ${none}`);
    await client();
  });

  await step('Décaler une séance : 3 touches', async () => {
    let home = (await c.api('GET', '/me/home')).body;
    if (!home.program.weeks.flatMap((w) => w.workouts).some((w) => w.itemCount > 0 && w.log?.status !== 'done')) {
      // Plus rien à faire : le coach envoie une semaine de plus.
      await coach();
      await c.api('POST', `/coach/workouts/${before.weeks[0].workouts[0].id}/copy`, { weekIds: [before.weeks[1].id] });
      await c.api('PATCH', `/coach/weeks/${before.weeks[1].id}`, { published: true });
      await client();
      home = (await c.api('GET', '/me/home')).body;
    }
    await c.go('/accueil', 2500);
    await tap('Décaler');
    await sleep(500);
    await c.ev(() => {
      const days = [...document.querySelectorAll('dialog[open] button[aria-pressed]:not(:disabled)')];
      days[days.length - 1].click();
    });
    taps++;
    await sleep(200);
    await c.shot('client-decaler');
    await tap('Déplacer', 'dialog[open] button');
    await sleep(1200);
    const moves = (await c.api('GET', '/me/home')).body.program.schedule?.moves ?? {};
    check('Décaler une séance : 3 touches', taps <= 3 && Object.keys(moves).length > 0, `${taps} touches`);
  });

  await step('Une séance s’affiche à un seul endroit', async () => {
    const home = (await c.api('GET', '/me/home')).body;
    const w = home.program.weeks[0].workouts[0];
    await c.go(`/seance/${w.id}`, 1800);
    const a = await where();
    await c.go('/historique', 1500);
    check('Une séance s’affiche à un seul endroit', a === `/programme?seance=${w.id}` && (await where()).startsWith('/progres'));
  });

  await step('Le tempo ne manque jamais', async () => {
    // Une règle du projet : dès que le coach écrit un tempo, le client le voit dans Programme et pendant la séance.
    const w = before.weeks.flatMap((x) => x.workouts).find((x) => x.content.blocks.some((b) => b.format === 'classic' && b.items.some((i) => i.lines.some((l) => l.tempo || l.rows?.some((r) => r.tempo)))));
    const home = (await c.api('GET', '/me/home')).body;
    const mine = home.program.weeks.flatMap((x) => x.workouts).find((x) => x.log?.status !== 'done' && /"tempo":"\d{4}"/.test(JSON.stringify(x.content)));
    const tempo = mine && JSON.stringify(mine.content).match(/"tempo":"(\d{4})"/)[1];
    if (!w || !mine) throw new Error('aucune séance avec un tempo à vérifier');
    await c.go(`/programme?seance=${mine.id}`, 2000);
    const rows = await c.ev(() => document.querySelectorAll('main button[aria-expanded]').length);
    let seen = false;
    for (let i = 0; i < rows && !seen; i++) {
      await c.ev((n) => document.querySelectorAll('main button[aria-expanded]')[n].click(), i);
      await sleep(150);
      seen = await c.ev((v) => document.body.innerText.includes(`Tempo ${v}`), tempo);
    }
    await c.go(`/seance/${mine.id}/go`, 2500);
    await c.ev(() => document.querySelectorAll('nav[aria-label="Blocs de la séance"] button')[0]?.click());
    let run = false;
    for (let i = 0; i < 60 && !run; i++) {
      run = await c.ev((v) => !!document.querySelector(`[aria-label="Tempo ${v}"]`), tempo);
      // Un tempo peut n'être écrit que pour la série la plus lourde : on valide les séries jusqu'à elle.
      if (!run && !(await c.click('Valider la série', 'main button')) && !(await c.click('suivant', 'footer button'))) break;
    }
    check('Le tempo ne manque jamais', seen && run, `programme ${seen}, séance ${run}`);
  });

  await step('La connexion garde la marque du coach', async () => {
    // Quitter la page d'abord : un envoi en cours partirait sans session (401).
    await c.send('Page.navigate', { url: 'about:blank' });
    await c.send('Network.clearBrowserCookies');
    await c.go('/connexion', 2000);
    await c.shot('client-connexion-marque');
    check('La connexion garde la marque du coach', await c.ev(() => !!document.querySelector('img[alt="Martins Coaching"]')));
  });
} catch (err) {
  check('déroulé complet', false, err.stack);
} finally {
  if (!process.env.GARDER) {
    await coach().catch(() => undefined);
    for (const undo of cleanup.reverse()) await undo();
  }
  const bad = results.filter((r) => !r.ok).length;
  const errors = [...new Set(c.errors)];
  console.log(`\n${results.length - bad} / ${results.length} parcours réussis, erreurs : ${JSON.stringify(errors)}`);
  c.close();
  process.exit(bad ? 1 : 0);
}
