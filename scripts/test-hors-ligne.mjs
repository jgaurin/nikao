// Test du mode hors-ligne dans un vrai Chrome (sans fenêtre), piloté par le protocole DevTools.
import { spawn, execSync } from 'node:child_process';
const [, , profile, password, compose] = process.argv;
const PORT = 9377;
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const docker = (cmd) => execSync(`docker compose ${cmd}`, { cwd: compose, stdio: 'ignore' });
let ws, seq = 0; const waiting = new Map();
async function connect() {
  for (let i = 0; i < 40; i++) { try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const page = list.find((t) => t.type === 'page'); if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } }; return; } } catch {} await sleep(250); }
  throw new Error('Chrome ne répond pas');
}
const send = (method, params = {}) => new Promise((res) => { const id = ++seq; waiting.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
const go = async (url) => { await send('Page.navigate', { url }); await sleep(2500); };
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'OK ' : 'ÉCHEC'}  ${name}${detail ? ` — ${detail}` : ''}`); };
try {
  await connect(); await send('Page.enable'); await send('Runtime.enable');
  await go('http://localhost:8080/connexion');
  const status = await run(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'client@demo.test',password:${JSON.stringify(password)}})}).then(r=>r.status)`);
  check('connexion du client de démo', status === 200, `statut ${status}`);
  await go('http://localhost:8080/');
  const sw = await run(`navigator.serviceWorker.ready.then(r => r.active ? r.active.state : 'aucun')`);
  check('service worker installé', sw === 'activated' || sw === 'activating', sw);
  await go('http://localhost:8080/');   // 2e chargement : la page est maintenant servie par le service worker, qui garde les données
  const controlled = await run(`!!navigator.serviceWorker.controller`);
  check('la page est prise en charge par le service worker', controlled === true);
  const home = await run(`fetch('/api/me/home').then(r=>r.json())`);
  const week = home.program.weeks[0];
  const workout = [...week.workouts].reverse().find((w) => w.itemCount > 0);   // la dernière séance préparée : il lui reste des séries à faire
  await go('http://localhost:8080/progres'); await go('http://localhost:8080/');

  docker('stop app'); await sleep(1500);
  await go('http://localhost:8080/');
  let text = await run(`document.body.innerText`);
  check("hors-ligne : l'accueil s'ouvre avec le programme", /Salut Jorian/i.test(text) && /SEM 1/i.test(text), text.slice(0, 60).replace(/\n/g, ' | '));
  await go(`http://localhost:8080/seance/${workout.id}/go`);
  text = await run(`document.body.innerText`);
  check('hors-ligne : le mode séance s\'ouvre', /Exercice suivant|Terminer la séance|Voir le résumé/i.test(text), text.slice(0, 60).replace(/\n/g, ' | '));
  await sleep(1500);
  const clicked = await run(`(() => { const all = [...document.querySelectorAll('button')]; const b = all.find(b => b.textContent.includes('Valider la s') || b.textContent.trim() === 'Fait'); if (!b) return 'aucun bouton parmi : ' + all.map(x => x.textContent.trim()).filter(Boolean).join(' / ').slice(0, 200); b.click(); return b.textContent.trim(); })()`);
  await sleep(6000);
  const key = await run(`Object.keys(localStorage).find(k => k.endsWith('${workout.id}'))`);
  let local = await run(`JSON.parse(localStorage.getItem(${JSON.stringify(key)}))`);
  check('hors-ligne : la série validée est gardée sur le téléphone, en attente', !!local && local.dirty === true, `bouton « ${clicked} », en attente = ${local?.dirty}`);
  text = await run(`document.body.innerText`);
  check("hors-ligne : le bandeau prévient que l'envoi attend", /en attente d'envoi|Pas de réseau/i.test(text));
  await go('http://localhost:8080/progres');
  text = await run(`document.body.innerText`);
  check('hors-ligne : les progrès restent consultables', /1RM estimé/i.test(text));

  docker('start app');
  for (let i = 0; i < 30; i++) { try { if ((await fetch('http://localhost:8080/api/health')).ok) break; } catch {} await sleep(1000); }
  let sent = false;
  for (let i = 0; i < 50 && !sent; i++) { await sleep(1000); local = await run(`JSON.parse(localStorage.getItem(${JSON.stringify(key)}))`); sent = local.dirty === false; }
  check('retour du serveur : la séance part toute seule', sent);
  const after = await run(`fetch('/api/me/home').then(r=>r.json())`);
  const serverLog = after.program.weeks[0].workouts.find((w) => w.id === workout.id).log;
  check('le serveur a bien reçu la dernière version', !!serverLog && serverLog.clientUpdatedAt === local.clientUpdatedAt);
} catch (err) { check('test interrompu', false, String(err).slice(0, 300)); try { docker('start app'); } catch {} }
finally { try { ws?.close(); } catch {} chrome.kill(); }
console.log(results.every(Boolean) ? '\nTOUT EST BON' : '\nDES POINTS ONT ÉCHOUÉ');
process.exit(results.every(Boolean) ? 0 : 1);
