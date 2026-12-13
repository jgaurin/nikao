import { and, eq, inArray, lt, notInArray, sql } from 'drizzle-orm';
import { DEFAULT_BRAND } from '../../../shared/brand.ts';
import { imagesOf, isFreeSlug, siteContent, siteImageUrl, siteVars, slugify, type CoachSite, type PublicSite, type SiteContent, type SiteInput } from '../../../shared/site.ts';
import { config } from '../config.ts';
import { db } from '../db/client.ts';
import { coachSites, siteImages, users } from '../db/schema.ts';
import { badRequest, conflict } from '../lib/errors.ts';
import { isUniqueViolation } from './accounts.ts';
import { brandOf } from './brand.ts';

/** La page publique d'un coach. Voir shared/site.ts. */

/** Celles de la page et des essais du jour : les autres s'effacent toutes seules. */
const MAX_IMAGES = 200;

/** Une première adresse libre : prénom-nom, puis prénom-nom-2… */
async function suggestSlug(firstName: string, lastName: string): Promise<string> {
  let base = slugify(`${firstName} ${lastName}`).slice(0, 36).replace(/-+$/, '');
  if (base.length < 3 || !isFreeSlug(base)) base = `coach-${base || 'sportif'}`;
  const taken = new Set((await db.select({ slug: coachSites.slug }).from(coachSites).where(sql`${coachSites.slug} = ${base} or ${coachSites.slug} like ${`${base}-%`}`)).map((r) => r.slug));
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!taken.has(slug)) return slug;
  }
}

export async function coachSite(coach: { id: string; firstName: string; lastName: string }): Promise<CoachSite> {
  const [row] = await db.select().from(coachSites).where(eq(coachSites.coachId, coach.id));
  if (!row) return { slug: await suggestSlug(coach.firstName, coach.lastName), published: false, content: null, domain: config.SITE_DOMAIN };
  // Relu avec les règles d'aujourd'hui : un réglage ajouté depuis prend sa valeur par défaut.
  return { slug: row.slug, published: row.published, content: siteContent.parse(row.content), domain: config.SITE_DOMAIN };
}

/** Les photos retirées de la page s'effacent (celles d'aujourd'hui restent : un brouillon peut les utiliser). */
async function forgetImages(coachId: string, used: string[]): Promise<void> {
  const old = new Date(Date.now() - 86_400_000);
  await db.delete(siteImages).where(and(eq(siteImages.coachId, coachId), lt(siteImages.createdAt, old), used.length ? notInArray(siteImages.id, used) : undefined));
}

export async function saveSite(coach: { id: string; firstName: string; lastName: string }, input: SiteInput): Promise<CoachSite> {
  const used = [...new Set(imagesOf(input.content))];
  if (used.length) {
    const own = await db.select({ id: siteImages.id }).from(siteImages).where(and(eq(siteImages.coachId, coach.id), inArray(siteImages.id, used)));
    if (own.length !== used.length) throw badRequest("Une photo n'a pas été retrouvée. Ajoute-la de nouveau.");
  }
  const set = { slug: input.slug, published: input.published, content: input.content, updatedAt: new Date() };
  try {
    await db
      .insert(coachSites)
      .values({ coachId: coach.id, ...set })
      .onConflictDoUpdate({ target: coachSites.coachId, set });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Cette adresse est déjà prise.', 'slug_taken');
    throw err;
  }
  await forgetImages(coach.id, used);
  return coachSite(coach);
}

const SIGNATURES: [string, (b: Buffer) => boolean][] = [
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
  ['image/png', (b) => b.subarray(1, 4).toString('latin1') === 'PNG'],
];

export async function addSiteImage(coachId: string, data: Buffer): Promise<{ id: string }> {
  const type = SIGNATURES.find(([, is]) => is(data))?.[0];
  if (!type || data.length < 64) throw badRequest("Cette image n'a pas pu être lue. Essaie une photo JPEG ou PNG.");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(siteImages).where(eq(siteImages.coachId, coachId));
  if (n >= MAX_IMAGES) throw badRequest('Beaucoup de photos envoyées aujourd’hui. Enregistre ta page, puis réessaie demain.');
  const [row] = await db.insert(siteImages).values({ coachId, mime: type, data }).returning({ id: siteImages.id });
  return row;
}

export async function siteImage(id: string): Promise<{ mime: string; data: Buffer } | null> {
  const [row] = await db.select({ mime: siteImages.mime, data: siteImages.data }).from(siteImages).where(eq(siteImages.id, id));
  return row ?? null;
}

/** La page telle que la voit un visiteur : seulement si elle est en ligne. */
export async function publicSite(slug: string): Promise<PublicSite | null> {
  const [row] = await db
    .select({ coachId: coachSites.coachId, slug: coachSites.slug, content: coachSites.content, firstName: users.firstName, lastName: users.lastName })
    .from(coachSites)
    .innerJoin(users, eq(users.id, coachSites.coachId))
    .where(and(eq(coachSites.slug, slug), eq(coachSites.published, true)));
  if (!row) return null;
  return { slug: row.slug, firstName: row.firstName, lastName: row.lastName, brand: (await brandOf(row.coachId)) ?? DEFAULT_BRAND, content: siteContent.parse(row.content) };
}

/* ───────── La page HTML : titre, description et image pour Google et les liens partagés ───────── */

const escape = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export type SitePageData = { site: PublicSite | null; slug: string; home: string };

const describe = (c: SiteContent): string => c.hero.text || c.hero.title;

/**
 * Remplace, dans la page de l'app, les titres et les aperçus par ceux du coach, et y joint le contenu : la page s'affiche
 * d'un coup, sans attendre un deuxième aller-retour. `home` : l'adresse de l'app, pour « Espace client ».
 */
export function sitePage(template: string, data: SitePageData, url: string, canonical: string): string {
  const { site } = data;
  const name = site ? site.brand.name || `${site.firstName} ${site.lastName}`.trim() : '';
  const title = site ? `${name} · ${site.content.hero.kicker || 'Coach sportif'}` : 'Page introuvable';
  const photo = site ? siteImageUrl(site.content.hero.image) : '';
  const icon = site?.brand.iconUrl;
  const head = [
    `<title>${escape(title)}</title>`,
    ...(site
      ? [
          `<meta name="theme-color" content="${siteVars(site.brand, site.content.mood)['--color-paper']}" />`,
          `<meta name="description" content="${escape(describe(site.content))}" />`,
          `<link rel="canonical" href="${escape(canonical)}" />`,
          `<meta property="og:type" content="profile" />`,
          `<meta property="og:title" content="${escape(title)}" />`,
          `<meta property="og:description" content="${escape(describe(site.content))}" />`,
          `<meta property="og:url" content="${escape(canonical)}" />`,
          ...(photo || icon ? [`<meta property="og:image" content="${escape(url + (photo || icon))}" />`] : []),
          `<meta property="og:locale" content="fr_FR" />`,
          `<meta name="twitter:card" content="${photo ? 'summary_large_image' : 'summary'}" />`,
        ]
      : ['<meta name="robots" content="noindex" />']),
    // Des données, pas du code : le navigateur ne l'exécute pas. « < » est écrit autrement pour ne jamais fermer la balise.
    `<script type="application/json" id="vitrine">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
  ].join('\n    ');
  const icons = `<link rel="icon" href="${escape(icon ?? '/icons/favicon.svg')}" />\n    <link rel="apple-touch-icon" href="${escape(icon ?? '/icons/apple-touch-icon.png')}" />`;
  return template.replace(/<!--page-->[\s\S]*?<!--\/page-->/, () => head).replace(/<!--app-->[\s\S]*?<!--\/app-->/, () => icons);
}
