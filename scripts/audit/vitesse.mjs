// Vitesse à froid (critères M3 et M4) : première ouverture, rien en mémoire, 4G lente et téléphone moyen.
// Usage : node scripts/audit/vitesse.mjs <dossier de sortie>
import path from 'node:path';
import { PHONE, env, open, sleep } from './chrome.mjs';

const c = await open({ out: path.resolve(process.argv[2] ?? 'vitesse') });
const BAD = [];
try {
  await c.size(PHONE);
  await c.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__v = { lcp: 0, cls: 0, what: '', moved: [] };
      new PerformanceObserver((l) => { for (const e of l.getEntries()) { __v.lcp = e.startTime; __v.what = (e.element?.innerText || e.element?.getAttribute?.('src') || '').slice(0, 40); } }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { __v.cls += e.value; __v.moved.push(...e.sources.map((s) => (s.node?.innerText ?? s.node?.nodeName ?? '').slice(0, 30))); } }).observe({ type: 'layout-shift', buffered: true });`,
  });
  for (const [who, url, limit] of [[null, '/', 2500], ['CLIENT', '/accueil', 2500], ['CLIENT', '/programme', 2500], ['COACH', '/coach', 3000]]) {
    if (who) await c.login(env(`DEMO_${who}_EMAIL`), env('DEMO_PASSWORD'));
    await c.send('Page.navigate', { url: 'about:blank' });
    await c.send('Network.clearBrowserCache');
    await c.send('Storage.clearDataForOrigin', { origin: process.env.BASE ?? 'http://localhost:8083', storageTypes: 'service_workers,cache_storage' });
    await c.send('Network.setBypassServiceWorker', { bypass: true });
    await c.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
    await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await c.go(url, 9000);
    const r = await c.ev(() => ({ ...window.__v, js: performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.js')).map((e) => [e.name.split('/').pop().replace(/-[^-]+\.js$/, ''), Math.round(e.transferSize / 1024)]), total: Math.round(performance.getEntriesByType('resource').reduce((n, e) => n + e.transferSize, 0) / 1024) }));
    await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await c.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const problems = [];
    if (!r.lcp || r.lcp > limit) problems.push(`affiché en ${Math.round(r.lcp)} ms (limite ${limit})`);
    if (r.cls > 0.05) problems.push(`l'écran saute (${r.cls.toFixed(2)}) : ${[...new Set(r.moved)].join(' | ')}`);
    if (who === 'CLIENT' && r.js.some(([n]) => n === 'coach' || n === 'public')) problems.push('un client télécharge le code du coach ou du site');
    BAD.push(...problems);
    console.log(`${problems.length ? '✗' : '✓'} ${url} : ${Math.round(r.lcp)} ms (« ${r.what.replace(/\s+/g, ' ')} »), décalage ${r.cls.toFixed(3)}, ${r.total} Ko dont ${r.js.map(([n, k]) => `${n} ${k}`).join(' + ')}${problems.map((p) => `\n    ${p}`).join('')}`);
    await sleep(300);
  }
} catch (err) {
  console.log('ÉCHEC', err.stack);
} finally {
  console.log(`\n${BAD.length} problèmes, erreurs : ${JSON.stringify(c.errors)}`);
  c.close();
  process.exit(0);
}
