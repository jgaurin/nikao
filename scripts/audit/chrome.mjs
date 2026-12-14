// Petit pilote Chrome sans fenêtre pour les vérifications à l'écran (captures, mesures, parcours).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Une valeur du fichier .env du projet (mot de passe de démo…), jamais écrite dans les journaux. */
export const env = (key) => {
  const line = readFileSync(path.resolve(import.meta.dirname, '../../.env'), 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1).trim() : '';
};

const SESSIONS = path.join(tmpdir(), 'niikao-audit-sessions.json');
const sessions = () => {
  try {
    return JSON.parse(readFileSync(SESSIONS, 'utf8'));
  } catch {
    return {};
  }
};

export const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
export const SMALL_PHONE = { width: 360, height: 640, deviceScaleFactor: 2, mobile: true };
export const PC = { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false };

export async function open({ base = process.env.BASE ?? 'http://localhost:8083', out }) {
  mkdirSync(out, { recursive: true });
  const port = 9300 + Math.floor(Math.random() * 600);
  const profile = mkdtempSync(path.join(tmpdir(), 'audit-'));
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  let ws;
  for (let i = 0; i < 60 && !ws; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await Promise.race([new Promise((r) => (ws.onopen = r)), sleep(5000).then(() => Promise.reject(new Error('connexion')))]);
      }
    } catch {
      ws = undefined;
    }
    if (!ws) await sleep(250);
  }
  if (!ws) throw new Error('Chrome ne démarre pas');
  let seq = 0;
  const waiting = new Map();
  const errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (waiting.has(m.id)) {
      waiting.get(m.id)(m);
      waiting.delete(m.id);
    }
    if (m.method === 'Runtime.exceptionThrown') errors.push(`JS ${m.params.exceptionDetails.exception?.description?.slice(0, 200) ?? m.params.exceptionDetails.text}`);
    if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.includes('/api/')) errors.push(`HTTP ${m.params.response.status} ${m.params.response.url.replace(base, '')}`);
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      // Chrome peut ne plus jamais répondre (PC mis en veille) : mieux vaut un échec clair qu'une attente sans fin.
      const timer = setTimeout(() => rej(new Error(`Chrome ne répond plus (${method})`)), 60_000);
      waiting.set(id, (m) => (clearTimeout(timer), res(m)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  /** Exécute une fonction (ou un texte) dans la page et rend son résultat. */
  const ev = async (fn, ...args) => {
    const expression = typeof fn === 'function' ? `(${fn})(${args.map((a) => JSON.stringify(a)).join(',')})` : fn;
    const r = await send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression });
    if (r.result?.exceptionDetails) errors.push(`script ${r.result.exceptionDetails.exception?.description?.slice(0, 200)}`);
    return r.result?.result?.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  const size = (s) => send('Emulation.setDeviceMetricsOverride', s);
  const go = async (p, wait = 1800) => {
    await send('Page.navigate', { url: p.startsWith('http') ? p : base + p });
    await sleep(wait);
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(out, `${name}.png`), Buffer.from(r.result.data, 'base64'));
  };
  const api = (method, p, body) =>
    ev(
      (m, u, b) => fetch(`/api${u}`, { method: m, headers: b === null ? {} : { 'Content-Type': 'application/json' }, body: b === null ? undefined : JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })),
      method,
      p,
      body ?? null,
    );
  const login = async (email, password) => {
    // Quitter la page d'abord : une séance encore en cours d'envoi partirait sans session (401).
    await send('Page.navigate', { url: 'about:blank' });
    await sleep(200);
    await send('Network.clearBrowserCookies');
    // La session est gardée d'un audit à l'autre : le serveur limite (à raison) les connexions répétées.
    const kept = sessions()[`${base} ${email}`];
    if (kept) {
      await send('Network.setCookie', { ...kept, url: base });
      await go('/espace', 900);
      if ((await api('GET', '/auth/state')).body?.user?.email === email) return;
    }
    await go('/connexion', 1200);
    const r = await api('POST', '/auth/login', { email, password });
    if (r.status !== 200) throw new Error(`connexion ${email} : ${r.status}`);
    const sid = (await send('Network.getCookies', { urls: [base] })).result.cookies.find((k) => k.name === 'sid');
    if (sid) writeFileSync(SESSIONS, JSON.stringify({ ...sessions(), [`${base} ${email}`]: { name: 'sid', value: sid.value, httpOnly: true, path: '/' } }));
  };
  /** Clique le premier élément visible dont le texte (ou le nom accessible) contient `text`. */
  const click = async (text, selector = 'button, a, [role=button], [role=tab], label') => {
    const ok = await ev(
      (t, s) => {
        // Les espaces insécables (« mot ») et les retours à la ligne comptent comme des espaces.
        const plain = (v) => (v ?? '').replace(/\s+/g, ' ').trim();
        const el = [...document.querySelectorAll(s)].find((e) => e.offsetParent !== null && (plain(e.innerText).toLowerCase().includes(t.toLowerCase()) || plain(e.getAttribute('aria-label')).includes(t)));
        if (!el) return false;
        el.scrollIntoView({ block: 'center' });
        el.click();
        return true;
      },
      text,
      selector,
    );
    await sleep(500);
    return ok;
  };
  const fill = async (selector, value) => {
    const ok = await ev(
      (s, v) => {
        const el = document.querySelector(s);
        if (!el) return false;
        el.focus();
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : el.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement;
        Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      },
      selector,
      value,
    );
    await sleep(250);
    return ok;
  };
  const close = () => {
    ws.close();
    chrome.kill();
  };
  return { send, ev, size, go, shot, api, login, click, fill, errors, close };
}

/** Mesures d'un écran : ce qui déborde, ce qui est trop petit à toucher, ce qui n'a pas de nom, ce qui est illisible. */
export function measure(minTarget) {
  const modal = document.querySelector('dialog[open]');
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0' && !e.closest('[aria-hidden=true]') && !e.closest('.sr-only') && (!modal || modal.contains(e));
  };
  const name = (e) => (e.getAttribute('aria-label') || e.innerText || e.getAttribute('title') || e.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const out = [];
  const overflow = document.documentElement.scrollWidth - window.innerWidth;
  // Sur téléphone, une page trop large est dézoomée : rien ne « déborde », tout rapetisse.
  if (visualViewport.scale < 0.99) out.push(`page dézoomée (${visualViewport.scale.toFixed(2)}) : un élément est trop large`);
  if (overflow > 1) out.push(`la page déborde de ${overflow} px en largeur`);
  for (const e of document.querySelectorAll('button, a[href], [role=button], input:not([type=hidden]), select')) {
    if (!visible(e) || e.disabled) continue;
    const labelled = name(e) || e.labels?.length || e.getAttribute('aria-labelledby') || e.querySelector('img[alt]:not([alt=""])');
    if (!labelled) out.push(`sans nom : <${e.tagName.toLowerCase()} class="${(e.className || '').toString().slice(0, 50)}">`);
    const r = e.getBoundingClientRect();
    const box = e.labels?.[0]?.getBoundingClientRect();
    const h = Math.max(r.height, box?.height ?? 0);
    const w = Math.max(r.width, box?.width ?? 0);
    if ((h < minTarget || w < Math.min(minTarget, 40)) && getComputedStyle(e).display !== 'inline' && e.type !== 'file') out.push(`trop petit (${Math.round(w)}×${Math.round(h)}) : ${name(e) || e.tagName}`);
  }
  // Deux tailles de texte sur le même élément : laquelle gagne dépend du hasard de la feuille de style.
  for (const e of document.querySelectorAll('[class*="text-"]')) {
    const sizes = [...e.classList].filter((x) => /^text-(xs|sm|base|lg|[2-6]?xl)$/.test(x));
    if (sizes.length > 1) out.push(`deux tailles (${sizes.join(', ')}) : ${name(e)}`);
  }
  const small = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const p = walker.currentNode.parentElement;
    if (!walker.currentNode.textContent.trim() || !p || !visible(p)) continue;
    const size = parseFloat(getComputedStyle(p).fontSize);
    if (size < (p.closest('nav') ? 11 : 12)) small.add(`${size}px : ${walker.currentNode.textContent.trim().slice(0, 30)}`);
  }
  // Contraste du texte sur son fond réel (couleurs unies seulement), et libellés coupés.
  const parse = (c) => {
    const canvas = (window.__ctx ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = c;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, al] = canvas.getImageData(0, 0, 1, 1).data;
    return [r, g, b, al / 255];
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = (c) => {
    const [r, g, b] = c.slice(0, 3).map((v) => ((v /= 255), v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  // La page publique d'un coach porte ses propres couleurs ; dans l'éditeur, elle n'est qu'un aperçu.
  const themed = [...document.querySelectorAll('[data-site]')].find((e) => !e.closest('[data-apercu]')) ?? document.documentElement;
  const brand = getComputedStyle(themed).getPropertyValue('--color-brand').trim();
  const brandRgb = brand ? parse(brand).slice(0, 3).join() : '';
  const seen = new Set();
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const p = texts.currentNode.parentElement;
    const text = texts.currentNode.textContent.trim();
    if (!text || !p || seen.has(p) || !visible(p) || p.closest('button:disabled, a[aria-disabled=true], [data-apercu], [data-sur-photo]')) continue;
    seen.add(p);
    const layers = [];
    let image = false;
    let opacity = 1;
    for (let e = p; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage !== 'none') image = true;
      opacity *= Number(s.opacity);
      const c = parse(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    if (image || opacity < 0.95) continue;
    const bg = layers.reverse().reduce((under, top) => over(top, under), [255, 255, 255, 1]);
    const s = getComputedStyle(p);
    const fg = over(parse(s.color), bg);
    const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(s.fontSize);
    const large = size >= 24 || (size >= 18.6 && Number(s.fontWeight) >= 700);
    const min = large ? 3 : [bg, fg].some((x) => x.slice(0, 3).map(Math.round).join() === brandRgb) ? 4.1 : 4.5;
    if (ratio < min - 0.02) out.push(`contraste ${ratio.toFixed(1)} : « ${text.slice(0, 30)} »`);
  }
  for (const e of document.querySelectorAll('button, [role=tab], h1, h2, nav a, nav span')) {
    if (!visible(e) || e.closest('[data-apercu]')) continue;
    const s = getComputedStyle(e);
    if (e.scrollWidth > e.clientWidth + 1 && s.overflowX !== 'visible' && s.overflowX !== 'auto' && s.display !== 'inline') out.push(`coupé : ${name(e)}`);
  }
  // Un texte coupé par « … » n'est accepté que pour un extrait assumé (data-extrait) : message, vignette.
  for (const e of document.querySelectorAll('.truncate, [class*=line-clamp-]')) {
    if (!visible(e) || e.closest('[data-apercu]')) continue;
    if (e.clientWidth > 0 && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 4) && !e.closest('[data-extrait]')) out.push(`tronqué : « ${e.innerText.trim().slice(0, 40)} »`);
  }
  for (const e of document.images) if (visible(e) && e.complete && e.naturalWidth === 0) out.push(`image cassée : ${e.getAttribute('src')}`);
  // Un titre qui passe sous le bouton d'à côté.
  for (const h of document.querySelectorAll('h1, h2, h3')) {
    if (!visible(h) || h.closest('[data-apercu]')) continue;
    const range = document.createRange();
    range.selectNodeContents(h);
    const t = range.getBoundingClientRect();
    for (const b of h.parentElement.parentElement?.querySelectorAll('button, a') ?? []) {
      if (!visible(b) || h.contains(b) || b.contains(h)) continue;
      const r = b.getBoundingClientRect();
      if (Math.min(t.right, r.right) - Math.max(t.left, r.left) > 2 && Math.min(t.bottom, r.bottom) - Math.max(t.top, r.top) > 6 && getComputedStyle(b).position !== 'absolute') out.push(`chevauchement : « ${name(h)} » et « ${name(b)} »`);
    }
  }
  // Couleurs (docs/couleurs.md) : seulement celles de l'app, et un bouton d'action jamais noir (le noir = choisi, ou un média).
  const root = getComputedStyle(themed);
  const tokens = ['ink', 'ink-2', 'paper', 'card', 'soft', 'line', 'line-2', 'mute', 'brand', 'on-brand', 'brand-dark', 'brand-soft', 'brand-light', 'chart', 'warn', 'warn-soft', 'warn-dark', 'ok', 'ok-soft', 'danger', 'danger-soft'];
  const allowed = [[255, 255, 255], [0, 0, 0], ...tokens.map((t) => parse(root.getPropertyValue(`--color-${t}`).trim()).slice(0, 3))];
  const near = (c) => allowed.some((a) => a.every((v, i) => Math.abs(v - c[i]) <= 12));
  const strange = new Map();
  for (const e of document.body.querySelectorAll('*')) {
    if (!visible(e) || e.closest('[data-apercu], [data-couleurs], video, img')) continue;
    const s = getComputedStyle(e);
    const used = [['fond', s.backgroundColor]];
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) used.push(['texte', s.color]);
    if (parseFloat(s.borderTopWidth) > 0) used.push(['bord', s.borderTopColor]);
    if (e instanceof SVGElement && e.tagName !== 'svg') used.push(['trait', s.stroke], ['plein', s.fill]);
    for (const [kind, value] of used) {
      if (!value || value === 'none' || value.startsWith('url')) continue;
      const c = parse(value);
      // Une couleur presque transparente est arrondie par le navigateur : elle ne compte pas.
      if (c[3] < 0.2 || near(c)) continue;
      strange.set(`${kind} ${c.slice(0, 3).join(',')}`, name(e) || e.tagName.toLowerCase());
    }
  }
  for (const [c, where] of strange) out.push(`couleur hors palette (${c}) : ${where}`);
  // Une seule action principale à l'écran (critère M2) : deux boutons pleins à la couleur de la marque se disputent l'œil.
  const main = [...document.querySelectorAll('button, a')].filter((b) => {
    if (!visible(b) || b.closest('[data-apercu], [data-site], nav, aside, [data-liste]') || ['aria-pressed', 'aria-checked', 'aria-selected', 'aria-current', 'aria-expanded'].some((a) => b.hasAttribute(a))) return false;
    const r = b.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && b.innerText?.trim() && brandRgb && parse(getComputedStyle(b).backgroundColor).join() === `${brandRgb},1`;
  });
  if (main.length > 1) out.push(`${main.length} actions principales : ${main.map(name).join(' / ')}`);
  // Une ligne de liste se touche pour s'ouvrir : deux petites icônes au plus à côté (critère L3).
  for (const row of document.querySelectorAll('main .divide-y > *, main ul > li')) {
    if (!visible(row) || row.closest('[data-apercu], dialog') || row.querySelector('input, textarea')) continue;
    const icons = [...row.querySelectorAll('button, a')].filter((b) => visible(b) && !b.innerText?.trim() && b.querySelector('svg') && !b.querySelector('img'));
    if (icons.length > 2) out.push(`${icons.length} icônes sur une ligne : ${name(row).slice(0, 40)}`);
  }
  const inkRgb = parse(root.getPropertyValue('--color-ink').trim()).slice(0, 3).join();
  for (const b of document.querySelectorAll('button, a')) {
    if (!visible(b) || !b.innerText?.trim() || parse(getComputedStyle(b).backgroundColor).slice(0, 4).join() !== `${inkRgb},1`) continue;
    const chosen = ['aria-pressed', 'aria-checked', 'aria-selected', 'aria-current'].some((a) => b.hasAttribute(a));
    if (!chosen && !/vidéo|photo/i.test(name(b)) && !/^[A-ZÀ-Ý]{1,2}$/.test(b.innerText.trim()) && !b.closest('[data-apercu], [data-bouton-noir], [data-site]')) out.push(`bouton noir : ${name(b)}`);
  }
  // Deux fonds ou deux couleurs de texte sur le même élément : l'un écrase l'autre au hasard de la feuille de style.
  for (const e of document.querySelectorAll('[class]')) {
    if (!visible(e)) continue;
    for (const kind of ['bg', 'text']) {
      const same = [...e.classList].filter((k) => new RegExp(`^${kind}-(${tokens.join('|')}|card|white|black)(/\\d+)?$`).test(k));
      if (same.length > 1) out.push(`couleurs en double (${same.join(', ')}) : ${name(e) || e.tagName.toLowerCase()}`);
    }
  }
  // Dans un en-tête, le logo et les boutons sont centrés sur la même ligne.
  for (const bar of document.querySelectorAll('header > div')) {
    if (!visible(bar) || bar.closest('[data-apercu]') || getComputedStyle(bar).alignItems !== 'center' || getComputedStyle(bar).flexDirection !== 'row' || getComputedStyle(bar).flexWrap === 'wrap') continue;
    const mid = [...bar.children].filter(visible).map((e) => e.getBoundingClientRect()).map((r) => (r.top + r.bottom) / 2);
    if (mid.length > 1 && Math.max(...mid) - Math.min(...mid) > 3) out.push(`en-tête mal aligné (${Math.round(Math.max(...mid) - Math.min(...mid))} px)`);
  }
  // « 1 séries » : un compteur au singulier garde parfois son « s ».
  const spoken = document.body.innerText.match(/(?<![\d,./×–-]\s?)\b[01] (séries|séances|semaines|exercices|questions|étapes|leçons|jours|messages|clients|défis|réponses|tours)\b/g);
  for (const s of new Set(spoken ?? [])) out.push(`accord : « ${s} »`);
  for (const s of small) out.push(`texte minuscule ${s}`);
  return { problems: out, words: document.body.innerText.split(/\s+/).filter(Boolean).length };
}
