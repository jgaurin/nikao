import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { siteInput, type CoachSite, type PublicSite } from '../../../shared/site.ts';
import { db } from '../db/client.ts';
import { users } from '../db/schema.ts';
import { requireCoach } from '../lib/auth.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { addSiteImage, coachSite, publicSite, saveSite, siteImage } from '../services/site.ts';

const me = async (id: string) => {
  const [row] = await db.select({ id: users.id, firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, id));
  return row;
};

/** Le coach prépare sa page publique. */
export async function coachSiteRoutes(app: FastifyInstance): Promise<void> {
  app.addContentTypeParser(['image/jpeg', 'image/png', 'image/webp'], { parseAs: 'buffer', bodyLimit: 3 * 1024 * 1024 }, (_req, body, done) => done(null, body));

  app.get('/site', async (req): Promise<CoachSite> => coachSite(await me(requireCoach(req).id)));
  app.put('/site', async (req): Promise<CoachSite> => {
    const coach = requireCoach(req);
    return saveSite(await me(coach.id), siteInput.parse(req.body));
  });
  app.post('/site/images', async (req) => {
    const coach = requireCoach(req);
    if (!Buffer.isBuffer(req.body)) throw badRequest('Envoie une photo JPEG ou PNG.');
    return addSiteImage(coach.id, req.body);
  });
}

/** Ce que lit un visiteur, sans compte. */
export async function publicSiteRoutes(app: FastifyInstance): Promise<void> {
  app.get('/site/:slug', async (req): Promise<PublicSite> => {
    const { slug } = z.object({ slug: z.string().max(60) }).parse(req.params);
    const site = await publicSite(slug);
    if (!site) throw notFound("Cette page n'existe pas.");
    return site;
  });

  app.get('/site-images/:id', async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const image = await siteImage(id);
    if (!image) throw notFound('Photo introuvable.');
    reply.header('Cache-Control', 'public, max-age=31536000, immutable').type(image.mime);
    return reply.send(image.data);
  });
}
