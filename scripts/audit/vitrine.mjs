// La page publique du coach : du premier modèle à la mise en ligne, à son adresse, puis tous ses styles.
// Usage : node scripts/audit/vitrine.mjs <dossier de sortie> (la copie de test tourne avec SITE_DOMAIN=localhost)
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { PC, PHONE, SMALL_PHONE, env, measure, open, sleep } from './chrome.mjs';

const out = path.resolve(process.argv[2] ?? 'vitrine');
const c = await open({ out });
const problems = [];
const check = (name, ok, detail = '') => {
  if (!ok) problems.push(`${name}${detail ? ` : ${detail}` : ''}`);
  console.log(`${ok ? '✓' : '✗'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};
const tap = async (text, selector) => {
  if (!(await c.click(text, selector))) throw new Error(`introuvable : « ${text} »`);
};
/** La page entière : on descend (les blocs apparaissent au passage), puis on remonte. */
const whole = async (name) => {
  await c.ev(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
    scrollTo(0, 0);
  });
  await sleep(700);
  const { width, height } = await c.ev(() => ({ width: innerWidth, height: document.documentElement.scrollHeight }));
  const r = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: width < 500 ? 1 : 0.7 } });
  writeFileSync(path.join(out, `${name}.png`), Buffer.from(r.result.data, 'base64'));
};
const measured = async (name, min) => {
  const m = await c.ev(measure, min);
  check(name, m && m.problems.length === 0, m ? m.problems.slice(0, 6).join(' ; ') : 'mesure impossible');
};
/** Une photo dessinée ici : un dégradé, au bon format. */
const photo = (w, h, hue) =>
  c.ev(
    async (width, height, tone) => {
      const k = Object.assign(document.createElement('canvas'), { width, height });
      const x = k.getContext('2d');
      const g = x.createLinearGradient(0, 0, width, height);
      g.addColorStop(0, `hsl(${tone} 25% 62%)`);
      g.addColorStop(1, `hsl(${tone + 30} 30% 28%)`);
      x.fillStyle = g;
      x.fillRect(0, 0, width, height);
      x.fillStyle = '#ffffff55';
      x.beginPath();
      x.arc(width * 0.6, height * 0.4, width * 0.22, 0, 7);
      x.fill();
      const blob = await new Promise((r) => k.toBlob(r, 'image/jpeg', 0.8));
      return (await (await fetch('/api/coach/site/images', { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } })).json()).id;
    },
    w,
    h,
    hue,
  );
const coach = () => c.login(env('DEMO_COACH_EMAIL'), env('DEMO_PASSWORD'));
const PLAIN = { name: '', color: null, titles: 'sport', background: 'creme' };

try {
  await c.size(PC);
  await coach();
  const start = (await c.api('GET', '/coach/site')).body;
  const own = start.domain ? `http://${start.slug}.${start.domain}:${new URL(process.env.BASE ?? 'http://localhost:8083').port}` : '';
  check('une adresse à son nom est proposée', /^[a-z]+-[a-z-]+$/.test(start.slug) && !!own, start.slug);

  /* ── Le choix du modèle, puis la mise en ligne ── */
  await c.go('/coach/page', 1600);
  await c.shot('1-modeles');
  await measured('écran des modèles', 32);
  await c.size(PHONE);
  await sleep(500);
  await measured('écran des modèles, téléphone', 44);
  await c.shot('1-modeles-tel');
  await c.size(PC);
  await tap('Musculation');
  await sleep(600);
  await c.shot('2-editeur');
  await measured('éditeur', 32);
  check('rien en ligne avant le bouton', (await c.ev((u) => fetch(u).then((r) => r.status), `/api/site/${start.slug}`)) === 404);

  await tap('Accueil', '#partie-hero button');
  await c.fill('#partie-hero input', 'Coach force');
  const live = await c.ev(() => document.querySelector('aside [data-section=hero]')?.innerText.toLowerCase().includes('coach force'));
  check("l'aperçu suit la frappe", live);
  await tap('Mettre en ligne');
  await sleep(900);
  check('la page passe en ligne', (await c.api('GET', '/coach/site')).body.published === true);
  await c.shot('3-en-ligne');

  await c.go(`${own}/`, 1600);
  check('visible à prenom-nom.…, avec son titre', await c.ev(() => /Coach force/i.test(document.title) && /Coach force/i.test(document.body.innerText)));
  check("l'app n'est pas servie à cette adresse", (await c.ev(() => fetch('/api/auth/state').then((r) => r.status))) === 404);
  check('pas de hors-ligne installé à cette adresse', (await c.ev(() => navigator.serviceWorker.getRegistrations().then((r) => r.length))) === 0);
  check('« Espace client » mène à la connexion de l’app', await c.ev((h) => [...document.links].some((a) => a.href === `${h}/connexion`), process.env.BASE ?? 'http://localhost:8083'));
  await c.go(`${own}/nimporte-quoi`, 900);
  check('un autre chemin : page introuvable', await c.ev(() => /pas en ligne/i.test(document.body.innerText)));

  /* ── Toutes les parties de l'éditeur ── */
  await coach();
  for (const [suffix, size, target] of [['', PC, 32], ['-tel', PHONE, 44], ['-petit', SMALL_PHONE, 44]]) {
    await c.size(size);
    await c.go('/coach/page', 1500);
    const parts = await c.ev(() => [...document.querySelectorAll('[id^=partie-]')].map((e) => e.id));
    for (const id of parts) {
      await c.ev((i) => document.querySelector(`#${i} button[aria-expanded]`).click(), id);
      await sleep(650);
      await c.ev((i) => document.getElementById(i).scrollIntoView({ block: 'start' }), id);
      await sleep(150);
      await measured(`éditeur${suffix}, ${id}`, target);
      if (suffix !== '-petit') await c.shot(`4-${id}${suffix}`);
    }
    if (size !== PC) {
      await tap('Aperçu', 'button');
      await sleep(500);
      await c.shot(`5-apercu${suffix}`);
      await measured(`éditeur${suffix}, aperçu`, target);
    }
  }

  /* ── Une page complète, dans plusieurs marques, dispositions et ambiances ── */
  await c.size(PC);
  await c.go('/coach/page', 1200);
  const full = (await c.api('GET', '/coach/site')).body.content;
  const pics = [];
  for (const [w, h, hue] of [[900, 1120, 20], [1600, 1000, 200], [900, 1200, 30], [900, 1200, 100], [900, 900, 260], [900, 900, 340], [900, 900, 60]]) pics.push(await photo(w, h, hue));
  const rich = structuredClone(full);
  Object.assign(rich.contact, { phone: '06 12 34 56 78', instagram: '@coach.test', link: 'https://exemple.test/rdv', city: 'Lyon et en ligne', card: '06900ED0000', legal: 'Coach Test, 1 rue de la Salle, 69000 Lyon' });
  const put = (kind, v) => Object.assign(rich.sections.find((s) => s.kind === kind), { on: true, ...v });
  put('apropos', { image: pics[0] });
  put('resultats', { items: [{ before: pics[2], after: pics[3], name: 'Camille', text: '6 mois, 8 kg de muscle.' }, { before: '', after: pics[0], name: 'Nour', text: 'Premier squat à 100 kg.' }] });
  put('avis', { items: [{ name: 'Camille', text: 'Le programme est clair, les séances passent vite et je sais toujours quoi faire.' }, { name: 'Nour', text: 'Enfin un suivi sérieux.' }, { name: 'Sacha', text: 'Je progresse chaque semaine. Les réponses arrivent dans la journée et les charges sont toujours bien choisies.' }] });
  put('galerie', { images: [pics[1], pics[4], pics[5], pics[6]] });
  put('video', { url: 'https://youtu.be/dQw4w9WgXcQ' });
  const offers = rich.sections.find((s) => s.kind === 'offres');
  offers.items.forEach((o, i) => Object.assign(o, { price: ['60 €', '120 €', '190 €'][i] ?? '', per: i ? 'par mois' : 'la séance' }));
  const LOOKS = [
    ['jaune-cote-clair', PLAIN, 'cote', 'clair', pics[0]],
    ['jaune-plein-sombre', PLAIN, 'plein', 'sombre', ''],
    ['orange-plein-photo', { name: 'Martins Coaching', color: '#e63c00', titles: 'moderne', background: 'blanc' }, 'plein', 'clair', pics[1]],
    ['nuit-centre-sombre', { name: 'Maison Martins', color: '#1f2937', titles: 'elegant', background: 'gris' }, 'centre', 'sombre', pics[1]],
    ['rose-cote-sans-photo', { name: '', color: '#db2777', titles: 'sport', background: 'blanc' }, 'cote', 'clair', ''],
  ];
  for (const [name, brand, layout, mood, image] of LOOKS) {
    await c.size(PC);
    await coach();
    check(`marque enregistrée (${name})`, (await c.api('PUT', '/coach/brand', brand)).status === 200);
    const saved = await c.api('PUT', '/coach/site', { slug: start.slug, published: true, content: { ...rich, layout, mood, hero: { ...rich.hero, image } } });
    check(`page enregistrée (${name})`, saved.status === 200, JSON.stringify(saved.body).slice(0, 160));
    for (const [suffix, size, target] of [['', PC, 32], ['-tel', PHONE, 44], ['-petit', SMALL_PHONE, 44]]) {
      await c.size(size);
      await c.go(`${own}/`, 1300);
      if (suffix !== '-petit') await whole(`6-${name}${suffix}`);
      else await c.shot(`6-${name}${suffix}`);
      await measured(`page publique ${name}${suffix}`, target);
    }
  }

  /* ── Retirer la page ── */
  await c.size(PC);
  await coach();
  await c.api('PUT', '/coach/brand', PLAIN);
  await c.go('/coach/page', 1500);
  await tap('Retirer', 'button');
  await tap('Retirer', 'dialog[open] button:last-child');
  await sleep(700);
  check('page retirée', (await c.api('GET', '/coach/site')).body.published === false);
  await c.go(`${own}/`, 900);
  check("l'adresse ne montre plus rien", await c.ev(() => /pas en ligne/i.test(document.body.innerText)));
} catch (err) {
  check('parcours de la vitrine', false, err.message);
  await c.shot('echec');
} finally {
  const errors = c.errors.filter((e) => !/HTTP 404 .*(\/site\/|auth\/state)/.test(e));
  console.log(`\nVitrine : ${problems.length} problèmes, erreurs : ${JSON.stringify(errors)}`);
  c.close();
}
