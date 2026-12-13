import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { starterSite } from '../../shared/site.ts';
import { Agent, startTestApp } from './helpers.ts';

// Chaque coach a son adresse : prenom-nom.exemple.test.
process.env.SITE_DOMAIN = 'exemple.test';

let app: FastifyInstance;
let close: () => Promise<void>;
let lucas: Agent;
let other: Agent;

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const content = () => starterSite('muscle', { firstName: 'Lucas', email: 'lucas@exemple.test' });
const visitor = (url: string, host?: string) => app.inject({ url, headers: host ? { host } : {} });
const send = async (email: string, payload: Buffer, type = 'image/jpeg') => {
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'mot-de-passe-demo' } });
  const sid = login.cookies.find((c) => c.name === 'sid')!.value;
  return app.inject({ method: 'POST', url: '/api/coach/site/images', payload, headers: { 'content-type': type, cookie: `sid=${sid}` } });
};

before(async () => {
  ({ app, close } = await startTestApp());
  const { createCoach } = await import('../src/services/accounts.ts');
  await createCoach({ email: 'lucas@exemple.test', firstName: 'Lucas', lastName: 'Martins', password: 'mot-de-passe-demo' });
  await createCoach({ email: 'autre@exemple.test', firstName: 'Lucas', lastName: 'Martins', password: 'mot-de-passe-demo' });
  lucas = new Agent(app);
  other = new Agent(app);
  assert.equal((await lucas.post('/api/auth/login', { email: 'lucas@exemple.test', password: 'mot-de-passe-demo' })).status, 200);
  assert.equal((await other.post('/api/auth/login', { email: 'autre@exemple.test', password: 'mot-de-passe-demo' })).status, 200);
});
after(async () => {
  await close();
});

test('la page porte le prénom et le nom du coach, et rien n’est public avant « Mettre en ligne »', async () => {
  const first = (await lucas.get('/api/coach/site')).body;
  assert.deepEqual(first, { slug: 'lucas-martins', published: false, content: null, domain: 'exemple.test' });

  const draft = await lucas.call('PUT', '/api/coach/site', { slug: 'lucas-martins', published: false, content: content() });
  assert.equal(draft.status, 200);
  assert.equal((await visitor('/api/site/lucas-martins')).statusCode, 404);

  await lucas.call('PUT', '/api/coach/site', { slug: 'lucas-martins', published: true, content: content() });
  const seen = (await visitor('/api/site/lucas-martins')).json();
  assert.equal(seen.firstName, 'Lucas');
  assert.equal(seen.content.hero.title, content().hero.title);
  // Ni identifiant, ni e-mail du compte : seulement ce qu'il a écrit sur sa page.
  assert.deepEqual(Object.keys(seen).sort(), ['brand', 'content', 'firstName', 'lastName', 'slug']);

  await lucas.call('PUT', '/api/coach/site', { slug: 'lucas-martins', published: false, content: content() });
  assert.equal((await visitor('/api/site/lucas-martins')).statusCode, 404);
});

test('deux coachs du même nom : deux adresses, et personne ne prend celle d’un autre', async () => {
  assert.equal((await other.get('/api/coach/site')).body.slug, 'lucas-martins-2');
  const stolen = await other.call('PUT', '/api/coach/site', { slug: 'lucas-martins', published: true, content: content() });
  assert.equal(stolen.status, 409);
  assert.equal(stolen.body.error, 'slug_taken');
  for (const slug of ['www', 'api', 'a', 'Lucas', 'lucas_martins', '-lucas']) {
    assert.equal((await other.call('PUT', '/api/coach/site', { slug, published: true, content: content() })).status, 400, slug);
  }
});

test('les photos : de vraies images, et seulement les siennes', async () => {
  assert.equal((await send('lucas@exemple.test', Buffer.from('<svg onload="alert(1)"></svg>'.repeat(5)))).statusCode, 400);
  const { id } = (await send('lucas@exemple.test', JPEG)).json();
  const image = await visitor(`/api/site-images/${id}`);
  assert.equal(image.headers['content-type'], 'image/jpeg');
  const mine = content();
  mine.hero.image = id;
  assert.equal((await lucas.call('PUT', '/api/coach/site', { slug: 'lucas-martins', published: true, content: mine })).status, 200);
  assert.equal((await other.call('PUT', '/api/coach/site', { slug: 'lucas-martins-2', published: true, content: mine })).status, 400);
});

test("sur l'adresse d'un coach, l'app n'existe pas", async () => {
  const host = 'lucas-martins.exemple.test';
  assert.equal((await visitor('/api/site/lucas-martins', host)).statusCode, 200);
  assert.equal((await visitor('/api/auth/state', host)).statusCode, 404);
  assert.equal((await visitor('/api/coach/site', host)).statusCode, 404);
  // L'adresse de l'app et « www » ne sont pas des coachs.
  assert.notEqual((await visitor('/api/auth/state', 'exemple.test')).statusCode, 404);
  assert.notEqual((await visitor('/api/auth/state', 'www.exemple.test')).statusCode, 404);
});

test('un lien piégé ou du code dans un texte ne passe pas', async () => {
  const bad = content();
  bad.contact.link = 'javascript:alert(1)';
  assert.equal((await lucas.call('PUT', '/api/coach/site', { slug: 'lucas-martins', published: true, content: bad })).status, 400);

  bad.contact.link = '';
  const video = bad.sections.find((s) => s.kind === 'video');
  assert.ok(video?.kind === 'video');
  for (const url of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'youtube.com/x']) {
    video.url = url;
    assert.equal((await lucas.call('PUT', '/api/coach/site', { slug: 'lucas-martins', published: true, content: bad })).status, 400, url);
  }

  const { sitePage } = await import('../src/services/site.ts');
  const tricky = content();
  tricky.hero.title = '</script><script>alert(1)</script>';
  tricky.hero.text = '"><img src=x onerror=alert(1)>';
  const { brand } = (await visitor('/api/site/lucas-martins')).json();
  // La vraie page de l'app : rien de Niikao (titre, fiche d'installation, mots à remplacer) ne doit rester.
  const template = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8');
  const html = sitePage(template, { site: { slug: 'lucas-martins', firstName: 'Lucas', lastName: 'Martins', brand, content: tricky }, slug: 'lucas-martins', home: 'https://exemple.test' }, 'https://lucas-martins.exemple.test', 'https://lucas-martins.exemple.test/');
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('<img'));
  assert.ok(!/__APP_|manifest|web-app/.test(html));
  assert.equal(html.match(/<title>/g)?.length, 1);
  const joined = html.match(/id="vitrine">([\s\S]*?)<\/script>/)?.[1] ?? '';
  assert.equal(JSON.parse(joined).site.content.hero.title, tricky.hero.title);
  assert.ok(html.includes('<title>Lucas Martins · '));

  const missing = sitePage('<!--page--><!--/page--><!--app--><!--/app-->', { site: null, slug: 'x', home: '' }, '', '');
  assert.ok(missing.includes('noindex'));
});
