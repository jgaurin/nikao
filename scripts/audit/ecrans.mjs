// Tous les écrans de l'app, captures + mesures.
// Usage : node scripts/audit/ecrans.mjs <dossier de sortie> [client|coach|tout]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { PC, PHONE, SMALL_PHONE, env, measure, open, sleep } from './chrome.mjs';

const out = path.resolve(process.argv[2] ?? 'audit');
const side = process.argv[3] ?? 'tout';
const c = await open({ out });
const report = [];
// MARQUE=couleur,titres,fond : l'audit se fait avec cette marque (remise à zéro à la fin).
const brand = process.env.MARQUE?.split(',');
const setBrand = async (b) => {
  await c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
  await c.api('PUT', '/coach/brand', b);
};

async function screen(name, size, min) {
  const m = await c.ev(measure, min);
  await c.shot(name);
  // Le bouton de la séance : visible dès l'arrivée, jamais caché par la barre du bas (critère 1).
  if (/^client-(accueil|programme|seance)(-petit)?$/.test(name)) {
    const hidden = await c.ev(() => {
      const b = [...document.querySelectorAll('a, button')].find((e) => e.offsetParent !== null && /^(Lancer|Reprendre) la séance|^Valider la série|^Fait$/.test(e.innerText.trim()));
      if (!b) return 'bouton principal introuvable';
      const r = b.getBoundingClientRect();
      const seen = [r.top + 4, r.bottom - 4].every((y) => b.contains(document.elementFromPoint(r.left + r.width / 2, y)));
      return seen ? null : `bouton principal hors de l'écran : « ${b.innerText.trim()} »`;
    });
    if (hidden) m?.problems.push(hidden);
  }
  report.push({ name, words: m?.words ?? 0, problems: m?.problems ?? ['mesure impossible'] });
}

try {
  if (brand) await setBrand({ name: 'Martins Coaching', color: brand[0], titles: brand[1], background: brand[2] });
  if (side === 'tout') {
    // Le site public : ce que voit un visiteur.
    for (const [suffix, size, target] of [['', PC, 32], ['-tel', PHONE, 44], ['-petit', SMALL_PHONE, 44]]) {
      await c.size(size);
      for (const [name, url] of [['site-accueil', '/'], ['site-connexion', '/connexion'], ['site-inscription', '/inscription']]) {
        await c.go(url, 2200);
        await screen(name + suffix, size, target);
      }
    }
  }
  if (side !== 'coach') {
    for (const [suffix, size] of [['', PHONE], ['-petit', SMALL_PHONE]]) {
      await c.size(size);
      await c.login(env('DEMO_CLIENT_EMAIL'), env('DEMO_PASSWORD'));
      const home = (await c.api('GET', '/me/home')).body;
      const sessions = home.program.weeks.flatMap((w) => w.workouts);
      const todo = sessions.find((w) => w.itemCount > 0 && w.log?.status !== 'done');
      const done = sessions.find((w) => w.log?.status === 'done');
      const lesson = (await c.api('GET', '/me/lessons')).body[0];
      const pages = [
        ['client-accueil', '/accueil'],
        ['client-programme', '/programme'],
        ['client-planning', '/planning'],
        ['client-faite', `/programme?seance=${done?.id}`],
        ['client-seance', `/seance/${todo.id}/go`],
        ['client-progres', '/progres'],
        ['client-progres-seances', '/progres?onglet=seances'],
        ['client-progres-corps', '/progres?onglet=corps'],
        ['client-progres-defis', '/progres?onglet=defis'],
        ['client-apprendre', '/apprendre'],
        ['client-lecon', `/apprendre/${lesson.id}`],
        ['client-profil', '/profil'],
        // Chaque séance du programme : ses formes ne sont pas toutes dans celle du jour.
        ...sessions.filter((w) => w.itemCount > 0).slice(0, 6).map((w, i) => [`client-voir-${i + 1}`, `/programme?seance=${w.id}`]),
      ];
      for (const [name, url] of pages) {
        await c.go(url);
        await screen(name + suffix, size, 44);
      }
      if (suffix) continue;
      await c.go('/accueil');
      await c.ev(() => window.scrollTo(0, 900));
      await screen('client-accueil-bas', size, 44);
      // Les fenêtres et les états ouverts.
      const states = [
        ['client-f-decaler', '/accueil', async () => c.click('Décaler')],
        ['client-f-planning-jour', '/planning', async () => c.click('mardi')],
        ['client-f-fiche', '/programme', async () => c.click('Fiche de l')],
        ['client-f-exercice-ouvert', '/programme', async () => c.click('récup', 'main button[aria-expanded]')],
        ['client-f-corriger', `/programme?seance=${done?.id}`, async () => c.click('Corriger')],
        ['client-f-record', '/progres', async () => c.click('≈', 'main button[aria-expanded]')],
        ['client-f-calcul', '/apprendre/calcul-1rm', async () => undefined],
        ['client-f-seance-corps', `/seance/${todo.id}/go`, async () => c.click('Corps de séance')],
        ['client-f-remplacer', `/seance/${todo.id}/go`, async () => (await c.click('Corps de séance'), await c.click('Remplacer', '#seance-contenu button'))],
        ['client-f-seance-detail', `/seance/${todo.id}/go`, async () => (await c.click('Corps de séance'), await c.click('Exercice suivant'), await c.click('Exercice suivant'))],
        ['client-f-seance-biset', `/seance/${todo.id}/go`, async () => (await c.click('Corps de séance'), await c.click('Exercice suivant'), await c.click('Exercice suivant'), await c.click('Exercice suivant'))],
        ['client-f-seance-circuit', `/seance/${todo.id}/go`, async () => (await c.click('Corps de séance'), await c.click('Exercice suivant'), await c.click('Exercice suivant'), await c.click('Exercice suivant'), await c.click('suivant', 'footer button'))],
      ];
      for (const [name, url, act] of states) {
        await c.go(url);
        if ((await act()) === false) report.push({ name, words: 0, problems: ['état introuvable'] });
        await sleep(400);
        await screen(name, size, 44);
      }
    }
  }
  if (side !== 'client') {
    for (const [suffix, size, min] of [['', PC, 32], ['-tel', PHONE, 44]]) {
      await c.size(size);
      await c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
      const clients = (await c.api('GET', '/coach/overview')).body.clients;
      const jorian = clients.find((x) => x.program) ?? clients[0];
      const form = (await c.api('GET', '/coach/forms')).body[0];
      const answers = (await c.api('GET', `/coach/clients/${jorian.id}/forms`)).body.find((f) => f.status === 'submitted' && f.name === 'Bilan de la semaine');
      const pages = [
        ['coach-clients', '/coach'],
        ['coach-client', `/coach/clients/${jorian.id}`],
        ['coach-client-seances', `/coach/clients/${jorian.id}/seances`],
        ['coach-client-progres', `/coach/clients/${jorian.id}/progres`],
        ['coach-client-formulaires', `/coach/clients/${jorian.id}/formulaires`],
        ['coach-client-bilan', `/coach/clients/${jorian.id}/formulaires/${answers.id}`],
        ['coach-programme', `/coach/programmes/${jorian.program.id}`],
        ['coach-modeles', '/coach/modeles'],
        ['coach-formulaires', '/coach/formulaires'],
        ['coach-formulaire', `/coach/formulaires/${form.id}`],
        ['coach-exercices', '/coach/exercices'],
        ['coach-apprendre', '/coach/apprendre'],
        ['coach-marque', '/coach/marque'],
        ['coach-reglages', '/coach/reglages'],
      ];
      for (const [name, url] of pages) {
        await c.go(url, 2200);
        await screen(name + suffix, size, min);
      }
      const prog = `/coach/programmes/${jorian.program.id}`;
      // Toutes les séances de la semaine : chacune a ses formes (circuit, drop set, AMRAP…).
      const week = (await c.api('GET', `/coach/programs/${jorian.program.id}`)).body.weeks[0].workouts;
      await c.go(prog, 2200);
      // Juste après un démarrage, le premier chargement est plus long.
      for (let n = 0; n < 20 && !(await c.ev(() => /Séance 1/.test(document.body.innerText))); n++) await sleep(250);
      for (const [i, w] of week.entries()) {
        const title = w.title || `Séance ${i + 1}`;
        // Celle qui est déjà ouverte a son nom dans un champ : il n'y a rien à toucher.
        const already = await c.ev((t) => [...document.querySelectorAll('textarea, input')].some((e) => (e.value || e.placeholder) === t), title);
        if (!already && !(await c.click(title, 'aside button, [role=tab], main button'))) report.push({ name: `coach-seance-${i + 1}${suffix}`, words: 0, problems: [`séance introuvable : ${title}`] });
        await sleep(500);
        await screen(`coach-seance-${i + 1}${suffix}`, size, min);
      }
      const states = [
        ['coach-f-nouveau-client', '/coach', async () => c.click('Nouveau client')],
        ['coach-f-nouveau-programme', `/coach/clients/${jorian.id}`, async () => c.click('Nouveau programme')],
        ['coach-f-donner', prog, async () => c.click('Donner')],
        ['coach-f-modele', prog, async () => c.click('Modèle', 'aside button')],
        ['coach-f-copier-seance', prog, async () => c.click('Copier la séance')],
        ['coach-f-copier-semaine', prog, async () => c.click('Copier cette semaine')],
        ['coach-f-exercice', prog, async () => c.click('', 'section[aria-label="Corps de séance"] [role=button]')],
        ['coach-f-bloc', prog, async () => c.click('Corps de séance', 'section[aria-label="Corps de séance"] button')],
        ['coach-f-ajouter', prog, async () => c.click('Ajouter un exercice')],
        ['coach-f-lecon', '/coach/apprendre', async () => c.click('Lire un tempo')],
        ['coach-f-defi', '/coach/apprendre', async () => (await c.click('Défis'), await c.click('Nouveau défi'))],
        ['coach-f-exo', '/coach/exercices', async () => c.click('Modifier Bench haltère')],
      ];
      for (const [name, url, act] of states) {
        await c.go(url, 2200);
        if ((await act()) === false) report.push({ name: name + suffix, words: 0, problems: ['état introuvable'] });
        await sleep(600);
        await screen(name + suffix, size, min);
      }
    }
  }
} catch (err) {
  console.log('ÉCHEC', err.stack);
} finally {
  if (brand) await setBrand({}).catch(() => undefined);
  const total = report.reduce((n, r) => n + r.problems.length, 0);
  for (const r of report) console.log(`${r.problems.length ? '✗' : '✓'} ${r.name} (${r.words} mots)${r.problems.length ? '\n    ' + [...new Set(r.problems)].slice(0, 8).join('\n    ') : ''}`);
  console.log(`\n${report.length} écrans, ${total} problèmes, erreurs : ${JSON.stringify([...new Set(c.errors)])}`);
  writeFileSync(path.join(out, 'rapport.json'), JSON.stringify({ report, errors: c.errors }, null, 1));
  c.close();
  process.exit(0);
}
