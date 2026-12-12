import { eq } from 'drizzle-orm';
import { DEFAULT_BRAND, type Brand, type BrandInput } from '../../../shared/brand.ts';
import { db } from '../db/client.ts';
import { coachBrands } from '../db/schema.ts';
import { badRequest } from '../lib/errors.ts';

const columns = { coachId: coachBrands.coachId, name: coachBrands.name, color: coachBrands.color, titles: coachBrands.titles, background: coachBrands.background, logoLight: coachBrands.logoLight, logoAt: coachBrands.logoAt };

/** La marque d'un coach (celle de l'app s'il n'a rien réglé). */
export async function brandOf(coachId: string): Promise<Brand> {
  const [row] = await db.select(columns).from(coachBrands).where(eq(coachBrands.coachId, coachId));
  if (!row) return DEFAULT_BRAND;
  const version = row.logoAt?.getTime();
  return {
    name: row.name,
    color: row.color,
    titles: row.titles,
    background: row.background,
    logoLight: row.logoLight,
    logoUrl: version ? `/api/brand/${coachId}/logo?v=${version}` : null,
    iconUrl: version ? `/api/brand/${coachId}/icon?v=${version}` : null,
  };
}

export async function saveBrand(coachId: string, input: BrandInput): Promise<Brand> {
  await db
    .insert(coachBrands)
    .values({ coachId, ...input })
    .onConflictDoUpdate({ target: coachBrands.coachId, set: input });
  return brandOf(coachId);
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Une image PNG envoyée en base64 par le navigateur du coach (déjà réduite et redessinée : jamais le fichier d'origine). */
export function decodePng(base64: string): Buffer {
  const data = Buffer.from(base64, 'base64');
  if (data.length < 64 || data.length > 900 * 1024 || !data.subarray(0, 8).equals(PNG)) throw badRequest("Cette image n'a pas pu être lue. Essaie un fichier PNG ou JPEG.");
  return data;
}

export async function saveLogo(coachId: string, logo: Buffer | null, icon: Buffer | null, logoLight: boolean): Promise<Brand> {
  const set = { logo, icon, logoLight, logoAt: logo ? new Date() : null };
  await db
    .insert(coachBrands)
    .values({ coachId, ...set })
    .onConflictDoUpdate({ target: coachBrands.coachId, set });
  return brandOf(coachId);
}

export async function brandImage(coachId: string, kind: 'logo' | 'icon'): Promise<Buffer | null> {
  const [row] = await db.select({ data: coachBrands[kind] }).from(coachBrands).where(eq(coachBrands.coachId, coachId));
  return row?.data ?? null;
}
