// Tout se fait au clavier (critère M5) : chaque arrêt de Tab se voit, Échap ferme une fenêtre, et le focus revient au bouton qui l'a ouverte.
// Usage : node scripts/audit/clavier.mjs <dossier de sortie>
import path from 'node:path';
import { PC, PHONE, env, open, sleep } from './chrome.mjs';

const c = await open({ out: path.resolve(process.argv[2] ?? 'clavier') });
const key = async (k, code) => {
  for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code });
  await sleep(60);
};
let bad = 0;
const say = (ok, what, detail = '') => {
  if (!ok) bad++;
  console.log(`${ok ? '✓' : '✗'} ${what}${detail ? ` : ${detail}` : ''}`);
};
/** Tab à travers l'écran : chaque arrêt doit être visible (contour, ou bord qui change pour un champ). */
async function tour(name, url) {
  await c.go(url, 2000);
  const hidden = new Set();
  let stops = 0;
  for (let i = 0; i < 45; i++) {
    await key('Tab', 9);
    const r = await c.ev(() => {
      const e = document.activeElement;
      if (!e || e === document.body) return null;
      const s = getComputedStyle(e);
      const b = e.getBoundingClientRect();
      const seen = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName) || !!e.closest('label')?.matches(':focus-within');
      return { name: (e.getAttribute('aria-label') || e.innerText || e.tagName).trim().slice(0, 40), seen: seen && b.width > 0 && b.height > 0 && s.opacity !== '0' };
    });
    if (!r) break;
    stops++;
    if (!r.seen) hidden.add(r.name);
  }
  say(stops > 3 && !hidden.size, `Tab, ${name}`, `${stops} arrêts${hidden.size ? `, invisibles : ${[...hidden].join(' | ')}` : ''}`);
}
/** Ouvre une fenêtre, Échap, et regarde où revient le focus. */
async function escape(name, url, text) {
  if (url) await c.go(url, 2200);
  const opened = await c.ev((t) => {
    const b = [...document.querySelectorAll('main button')].find((e) => e.offsetParent !== null && `${e.getAttribute('aria-label') ?? ''} ${e.innerText}`.includes(t));
    b?.focus();
    b?.setAttribute('data-clavier', '');
    b?.click();
    return !!b;
  }, text);
  await sleep(500);
  const shown = await c.ev(() => !!document.querySelector('dialog[open]'));
  await key('Escape', 27);
  await sleep(400);
  const after = await c.ev(() => ({ closed: !document.querySelector('dialog[open]'), back: document.activeElement?.hasAttribute('data-clavier'), at: document.activeElement?.tagName }));
  say(opened && shown && after.closed && after.back, `Échap, ${name}`, opened && shown ? (after.closed ? (after.back ? '' : `focus perdu (${after.at})`) : 'reste ouverte') : 'fenêtre introuvable');
}
try {
  await c.size(PC);
  await c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
  const jorian = (await c.api('GET', '/coach/overview')).body.clients.find((x) => x.program);
  const program = `/coach/programmes/${(await c.api('GET', `/coach/clients/${jorian.id}`)).body.program.id}`;
  for (const [name, url] of [['clients', '/coach'], ['fiche client', `/coach/clients/${jorian.id}`], ['programme', program], ['exercices', '/coach/exercices'], ['leçons', '/coach/apprendre'], ['ma page', '/coach/page']]) await tour(name, url);
  await escape('nouveau client', '/coach', 'Nouveau client');
  await escape('fiche client', `/coach/clients/${jorian.id}`, 'Modifier');
  await escape('copier la semaine', program, 'Copier cette semaine');
  await escape('exercice', '/coach/exercices', 'Modifier Bench haltère');
  await escape('leçon', '/coach/apprendre', 'Lire un tempo');
  await c.size(PHONE);
  await c.login(env('DEMO_CLIENT_EMAIL'), env('DEMO_PASSWORD'));
  for (const [name, url] of [['accueil', '/accueil'], ['programme du client', '/programme'], ['progrès', '/progres']]) await tour(name, url);
  await escape('décaler la séance', '/accueil', 'Décaler');
} catch (err) {
  bad++;
  console.log('ÉCHEC', err.stack);
} finally {
  console.log(`\n${bad} problèmes, erreurs : ${JSON.stringify([...new Set(c.errors)])}`);
  c.close();
  process.exit(bad ? 1 : 0);
}
