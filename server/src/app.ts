import { coachLearnRoutes, meLearnRoutes, serveMedia } from './routes/learn.ts';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { ApiError } from '../../shared/api.ts';
import { config } from './config.ts';
import { and, eq } from 'drizzle-orm';
import { db } from './db/client.ts';
import { exerciseImages, exercises } from './db/schema.ts';
import { loadSessionUser, requireUser } from './lib/auth.ts';
import { HttpError, forbidden, notFound } from './lib/errors.ts';
import { authRoutes } from './routes/auth.ts';
import { coachClientRoutes } from './routes/coach-clients.ts';
import { coachLibraryRoutes } from './routes/coach-library.ts';
import { coachProgramRoutes } from './routes/coach-programs.ts';
import { meRoutes } from './routes/me.ts';
import { coachSiteRoutes, publicSiteRoutes } from './routes/site.ts';
import { brandImage, brandOf } from './services/brand.ts';
import { publicSite, sitePage } from './services/site.ts';
import { slugOfHost } from '../../shared/site.ts';

z.config(z.locales.fr());

const WEB_DIST = path.resolve(import.meta.dirname, '../../web/dist');

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: config.LOG_LEVEL },
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        // Vignettes des vidéos YouTube dans la bibliothèque d'exercices.
        imgSrc: ["'self'", 'data:', 'blob:', 'https://i.ytimg.com'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        workerSrc: ["'self'"],
        // Lecteur YouTube des vidéos d'exercices (version « sans cookies »).
        // Les vidéos du client, et l'aperçu de celle qu'il s'apprête à envoyer.
        mediaSrc: ["'self'", 'blob:'],
        frameSrc: ['https://www.youtube-nocookie.com', 'https://www.youtube.com'],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    // Le HTTPS (et son en-tête HSTS) est géré par Caddy, devant l'app.
    hsts: false,
    crossOriginEmbedderPolicy: false,
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: 600, timeWindow: '1 minute', allowList: () => config.NODE_ENV === 'test' });

  app.decorateRequest('user', null);

  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;
    // Sur l'adresse d'un coach (prenom-nom.niikao.fr), il n'y a que sa page : ni connexion, ni données de l'app.
    if (slugOfHost(req.hostname, config.SITE_DOMAIN) && !/^\/api\/(site|site-images|brand)\//.test(req.url)) throw notFound();
    // Protection CSRF : une requête qui modifie des données doit venir de l'app elle-même.
    const origin = req.headers.origin;
    if (origin && req.method !== 'GET' && req.method !== 'HEAD') {
      let host = '';
      try {
        host = new URL(origin).host;
      } catch {
        /* origine illisible : refusée ci-dessous */
      }
      if (host !== req.host) throw forbidden('Requête refusée.');
    }
    reply.header('Cache-Control', 'no-store');
    req.user = await loadSessionUser(req, reply);
  });

  app.setErrorHandler((err: FastifyError | HttpError | z.ZodError, req, reply) => {
    let status = 500;
    let body: ApiError = { error: 'server', message: 'Une erreur est survenue. Réessaie dans un instant.' };
    if (err instanceof HttpError) {
      status = err.status;
      body = { error: err.code, message: err.message };
    } else if (err instanceof z.ZodError) {
      status = 400;
      const issues = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
      body = { error: 'validation', message: issues[0]?.message ?? 'Certaines informations sont incorrectes.', issues };
    } else if (err.statusCode === 429) {
      status = 429;
      body = { error: 'rate_limited', message: 'Trop de tentatives. Patiente quelques minutes avant de réessayer.' };
    } else if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      status = err.statusCode;
      body = { error: 'bad_request', message: 'La demande est incorrecte.' };
    } else {
      req.log.error(err);
    }
    return reply.status(status).send(body);
  });

  app.get('/api/health', async () => ({ ok: true }));

  /** Photo d'un exercice : visible par son coach et par les clients de ce coach. */
  app.get('/api/exercise-images/:id', async (req, reply) => {
    const user = requireUser(req);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const [row] = await db
      .select({ mime: exerciseImages.mime, data: exerciseImages.data })
      .from(exerciseImages)
      .innerJoin(exercises, eq(exercises.id, exerciseImages.exerciseId))
      .where(and(eq(exerciseImages.exerciseId, id), eq(exercises.coachId, user.coachId)));
    if (!row) throw notFound('Photo introuvable.');
    // L'adresse change à chaque nouvelle photo : le téléphone peut la garder longtemps.
    reply.header('Cache-Control', 'private, max-age=31536000, immutable').type(row.mime);
    return reply.send(row.data);
  });
  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(coachClientRoutes, { prefix: '/api/coach' });
  await app.register(coachProgramRoutes, { prefix: '/api/coach' });
  await app.register(coachLibraryRoutes, { prefix: '/api/coach' });
  await app.register(meRoutes, { prefix: '/api/me' });
  await app.register(coachLearnRoutes, { prefix: '/api/coach' });
  await app.register(meLearnRoutes, { prefix: '/api/me' });
  await app.register(coachSiteRoutes, { prefix: '/api/coach' });
  await app.register(publicSiteRoutes, { prefix: '/api' });
  /** Photo ou vidéo d'un client : lui seul, et son coach si elle est partagée. */
  app.get('/api/media/:id', serveMedia);

  /** Le logo d'un coach et l'icône de son app : publics, car l'invitation s'affiche avant la connexion. */
  app.get('/api/brand/:id/:kind', async (req, reply) => {
    const { id, kind } = z.object({ id: z.uuid(), kind: z.enum(['logo', 'icon']) }).parse(req.params);
    const data = await brandImage(id, kind);
    if (!data) throw notFound('Pas de logo.');
    reply.header('Cache-Control', 'public, max-age=31536000, immutable').type('image/png');
    return reply.send(data);
  });

  /**
   * Fiche d'identité de l'app pour l'installation sur l'écran d'accueil du téléphone. Un client connecté installe
   * l'app de son coach : son nom et son icône.
   */
  app.get('/manifest.webmanifest', async (req, reply) => {
    reply.header('Content-Type', 'application/manifest+json').header('Cache-Control', 'no-cache, private');
    const user = await loadSessionUser(req, reply).catch(() => null);
    const brand = user?.role === 'client' ? await brandOf(user.coachId) : null;
    const name = brand?.name || config.APP_NAME;
    return {
      id: '/espace',
      name,
      short_name: name.length > 12 ? name.split(' ')[0].slice(0, 12) : name,
      description: 'Ton programme, tes séances et tes progrès, avec ton coach.',
      lang: 'fr',
      start_url: '/espace',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#F7F5F1',
      theme_color: '#151515',
      icons: brand?.iconUrl ? [192, 512].flatMap((n) => [{ src: brand.iconUrl, sizes: `${n}x${n}`, type: 'image/png' }, { src: brand.iconUrl, sizes: `${n}x${n}`, type: 'image/png', purpose: 'maskable' }]) : [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    };
  });

  // La page de l'app, avec le nom de l'app et son adresse (aperçus de liens sur les réseaux, partages).
  const indexFile = path.join(WEB_DIST, 'index.html');
  const escape = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const template = existsSync(indexFile) ? readFileSync(indexFile, 'utf8').replaceAll('__APP_NAME__', escape(config.APP_NAME)) : null;
  // Le morceau de l'app dont la page aura besoin (web/src/lib/parts.ts) : annoncé dans la page, il arrive en même temps que le reste.
  const assets = template ? readdirSync(path.join(WEB_DIST, 'assets')).filter((f) => f.endsWith('.js')) : [];
  const ahead = (...names: string[]) => assets.filter((f) => names.some((n) => f.startsWith(`${n}-`))).map((f) => `<link rel="modulepreload" crossorigin href="/assets/${f}" />`).join('');
  const SITE_PARTS = ahead('public', 'Site');
  const COACH_PARTS = ahead('coach', 'Site');
  // La page de présentation (« / » sans être connecté) montre d'abord cette image : le navigateur la demande sans attendre l'app.
  const HERO = '<link rel="preload" as="image" href="/landing/coach-dashboard.webp" imagesrcset="/landing/coach-dashboard-petit.webp 800w, /landing/coach-dashboard.webp 1920w" imagesizes="(min-width: 1024px) 620px, 92vw" fetchpriority="high" />';
  // Un client connecté : son compte et ses séances sont demandés dès l'arrivée de la page, sans attendre l'app.
  const MINE = ['/api/auth/state', '/api/me/home'].map((u) => `<link rel="preload" as="fetch" crossorigin href="${u}" />`).join('');
  const extras = (req: FastifyRequest): string => {
    if (req.url.startsWith('/coach')) return COACH_PARTS;
    if (/^\/(accueil|programme|seance)\b/.test(req.url) && req.cookies.sid) return MINE;
    return req.url === '/' && !req.cookies.sid ? HERO + SITE_PARTS : '';
  };
  const sendIndex = (req: FastifyRequest, reply: FastifyReply) =>
    reply
      .header('Cache-Control', 'no-cache')
      .type('text/html; charset=utf-8')
      .send((template as string).replaceAll('__APP_URL__', escape(`${req.protocol}://${req.host}`)).replace('</head>', `${extras(req)}</head>`));

  /** La page publique d'un coach : à son adresse (prenom-nom.niikao.fr), ou sur celle de l'app (/c/prenom-nom). */
  const sendSite = async (req: FastifyRequest, reply: FastifyReply, slug: string, own: boolean) => {
    const port = req.host.slice(req.hostname.length);
    const here = `${req.protocol}://${req.host}`;
    const home = own ? `${req.protocol}://${config.SITE_DOMAIN}${port}` : here;
    // L'adresse du coach n'a qu'une page : tout autre chemin n'existe pas.
    const site = own && req.url.split('?')[0] !== '/' ? null : await publicSite(slug);
    const canonical = config.SITE_DOMAIN ? `${req.protocol}://${slug}.${config.SITE_DOMAIN}${port}/` : `${here}/c/${slug}`;
    return reply
      .status(site ? 200 : 404)
      .header('Cache-Control', 'no-cache')
      .type('text/html; charset=utf-8')
      .send(sitePage(template as string, { site, slug, home }, here, canonical));
  };

  if (template) {
    await app.register(fastifyStatic, {
      root: WEB_DIST,
      wildcard: false,
      index: false,
      preCompressed: true,
      setHeaders(reply, filePath) {
        const hashed = filePath.includes(`${path.sep}assets${path.sep}`);
        reply.header('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    const isPage = req.method === 'GET' && !req.url.startsWith('/api/') && !path.extname(req.url.split('?')[0]);
    if (isPage && template) {
      const own = slugOfHost(req.hostname, config.SITE_DOMAIN);
      const path = req.url.split('?')[0].match(/^\/c\/([a-z0-9-]{1,60})\/?$/)?.[1];
      if (own) return sendSite(req, reply, own, true);
      if (path) return sendSite(req, reply, path, false);
      return sendIndex(req, reply);
    }
    return reply.status(404).send({ error: 'not_found', message: 'Introuvable.' } satisfies ApiError);
  });

  return app;
}
