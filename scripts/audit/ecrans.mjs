// Tous les écrans de l'app, captures + mesures.
// Usage : node scripts/audit/ecrans.mjs <dossier de sortie> [client|coach|tout]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { PC, PHONE, SMALL_PHONE, env, measure, open } from './chrome.mjs';

const out = path.resolve(process.argv[2] ?? 'audit');
const side = process.argv[3] ?? 'tout';
const c = await open({ out });
const report = [];

async function screen(name, size, min) {
  const m = await c.ev(measure, min);
  await c.shot(name);
  report.push({ name, words: m?.words ?? 0, problems: m?.problems ?? ['mesure impossible'] });
}

try {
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
      ];
      for (const [name, url] of pages) {
        await c.go(url);
        await screen(name + suffix, size, 44);
      }
      if (suffix) continue;
      await c.go('/accueil');
      await c.ev(() => window.scrollTo(0, 900));
      await screen('client-accueil-bas', size, 44);
    }
  }
  if (side !== 'client') {
    for (const [suffix, size, min] of [['', PC, 32], ['-tel', PHONE, 44]]) {
      await c.size(size);
      await c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
      const clients = (await c.api('GET', '/coach/overview')).body.clients;
      const jorian = clients.find((x) => x.program) ?? clients[0];
      const form = (await c.api('GET', '/coach/forms')).body[0];
      const pages = [
        ['coach-clients', '/coach'],
        ['coach-client', `/coach/clients/${jorian.id}`],
        ['coach-client-seances', `/coach/clients/${jorian.id}/seances`],
        ['coach-client-progres', `/coach/clients/${jorian.id}/progres`],
        ['coach-client-formulaires', `/coach/clients/${jorian.id}/formulaires`],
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
    }
  }
} catch (err) {
  console.log('ÉCHEC', err.stack);
} finally {
  const total = report.reduce((n, r) => n + r.problems.length, 0);
  for (const r of report) console.log(`${r.problems.length ? '✗' : '✓'} ${r.name} (${r.words} mots)${r.problems.length ? '\n    ' + [...new Set(r.problems)].slice(0, 8).join('\n    ') : ''}`);
  console.log(`\n${report.length} écrans, ${total} problèmes, erreurs : ${JSON.stringify([...new Set(c.errors)])}`);
  writeFileSync(path.join(out, 'rapport.json'), JSON.stringify({ report, errors: c.errors }, null, 1));
  c.close();
  process.exit(0);
}
