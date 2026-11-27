import { and, asc, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { ChallengeDto, LessonDto, MediaDto } from '../../../shared/api.ts';
import { addDays, todayIso } from '../../../shared/dates.ts';
import { challengeInput, DEFAULT_LESSONS, lessonInput } from '../../../shared/lessons.ts';
import { db } from '../db/client.ts';
import { challengeDays, challengeMembers, challenges, clientMedia, clients, lessonReads, lessons, users } from '../db/schema.ts';
import { requireClient, requireCoach, requireUser } from '../lib/auth.ts';
import { badRequest, notFound } from '../lib/errors.ts';

/**
 * Apprendre (mini-leçons écrites par le coach), défis du mois, et photos / vidéos datées du client.
 */

const idParam = z.object({ id: z.uuid() });

/* ───────── Leçons ───────── */

/** Les leçons de départ sont créées la première fois qu'on les demande (une seule fois : le coach peut les supprimer). */
async function ensureLessons(coachId: string): Promise<void> {
  const [coach] = await db.select({ settings: users.settings }).from(users).where(eq(users.id, coachId));
  if (!coach || coach.settings.lessonsSeeded) return;
  await db.transaction(async (tx) => {
    const [{ n }] = await tx.select({ n: count() }).from(lessons).where(eq(lessons.coachId, coachId));
    if (n === 0) {
      await tx.insert(lessons).values(DEFAULT_LESSONS.map((l, i) => ({ coachId, position: i, title: l.title, icon: l.icon, color: l.color, minutes: l.minutes, body: { steps: l.steps, quiz: l.quiz } })));
    }
    await tx
      .update(users)
      .set({ settings: sql`${users.settings} || '{"lessonsSeeded": true}'::jsonb` })
      .where(eq(users.id, coachId));
  });
}

const toLessonDto = (l: typeof lessons.$inferSelect, read = false): LessonDto => ({ id: l.id, position: l.position, title: l.title, icon: l.icon, color: l.color, minutes: l.minutes, steps: l.body.steps, quiz: l.body.quiz, read });

const lessonRows = (coachId: string) => db.select().from(lessons).where(eq(lessons.coachId, coachId)).orderBy(asc(lessons.position), asc(lessons.createdAt));

/* ───────── Défis ───────── */

async function challengeList(coachId: string, clientId: string | null, onlyCurrent: boolean): Promise<ChallengeDto[]> {
  const today = todayIso();
  const rows = await db
    .select()
    .from(challenges)
    .where(and(eq(challenges.coachId, coachId), onlyCurrent ? gte(challenges.endsOn, addDays(today, -7)) : undefined))
    .orderBy(asc(challenges.startsOn));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [members, mine, days] = await Promise.all([
    db.select({ id: challengeMembers.challengeId, n: count() }).from(challengeMembers).where(inArray(challengeMembers.challengeId, ids)).groupBy(challengeMembers.challengeId),
    clientId ? db.select({ id: challengeMembers.challengeId }).from(challengeMembers).where(and(inArray(challengeMembers.challengeId, ids), eq(challengeMembers.clientId, clientId))) : Promise.resolve([]),
    clientId ? db.select({ id: challengeDays.challengeId, on: challengeDays.on }).from(challengeDays).where(and(inArray(challengeDays.challengeId, ids), eq(challengeDays.clientId, clientId))) : Promise.resolve([]),
  ]);
  const joined = new Set(mine.map((m) => m.id));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    icon: r.icon,
    startsOn: r.startsOn,
    endsOn: r.endsOn,
    members: members.find((m) => m.id === r.id)?.n ?? 0,
    joined: joined.has(r.id),
    days: days
      .filter((d) => d.id === r.id)
      .map((d) => d.on)
      .sort(),
  }));
}

/* ───────── Photos et vidéos ───────── */

const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'];
const MAX_PHOTO = 4 * 1024 * 1024;
const MAX_VIDEO = 60 * 1024 * 1024;

const toMediaDto = (m: Omit<typeof clientMedia.$inferSelect, 'data'>): MediaDto => ({ id: m.id, kind: m.kind, takenOn: m.takenOn, caption: m.caption, shared: m.shared, size: m.size, url: `/api/media/${m.id}` });

const mediaColumns = { id: clientMedia.id, clientId: clientMedia.clientId, kind: clientMedia.kind, takenOn: clientMedia.takenOn, caption: clientMedia.caption, shared: clientMedia.shared, mime: clientMedia.mime, size: clientMedia.size, createdAt: clientMedia.createdAt };

/** Une photo ou une vidéo : le client la voit, son coach aussi si elle est partagée. Les vidéos se lisent par morceaux (Range). */
export async function serveMedia(req: FastifyRequest, reply: FastifyReply) {
  const user = requireUser(req);
  const { id } = idParam.parse(req.params);
  const [row] = await db
    .select({ clientId: clientMedia.clientId, shared: clientMedia.shared, mime: clientMedia.mime, data: clientMedia.data, coachId: clients.coachId })
    .from(clientMedia)
    .innerJoin(clients, eq(clients.userId, clientMedia.clientId))
    .where(eq(clientMedia.id, id));
  const allowed = row && (row.clientId === user.id || (user.role === 'coach' && row.coachId === user.id && row.shared));
  if (!allowed) throw notFound('Fichier introuvable.');
  const data = row.data;
  reply.header('Cache-Control', 'private, max-age=31536000, immutable').header('Accept-Ranges', 'bytes').type(row.mime);
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
    if (start >= data.length || start > end) return reply.code(416).header('Content-Range', `bytes */${data.length}`).send();
    return reply
      .code(206)
      .header('Content-Range', `bytes ${start}-${end}/${data.length}`)
      .send(data.subarray(start, end + 1));
  }
  return reply.send(data);
}

/* ───────── Côté coach ───────── */

export async function coachLearnRoutes(app: FastifyInstance): Promise<void> {
  app.get('/lessons', async (req): Promise<LessonDto[]> => {
    const coach = requireCoach(req);
    await ensureLessons(coach.id);
    return (await lessonRows(coach.id)).map((l) => toLessonDto(l));
  });

  app.post('/lessons', async (req): Promise<LessonDto> => {
    const coach = requireCoach(req);
    const body = lessonInput.parse(req.body);
    const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${lessons.position}), -1)::int` }).from(lessons).where(eq(lessons.coachId, coach.id));
    const [row] = await db
      .insert(lessons)
      .values({ coachId: coach.id, position: max + 1, title: body.title, icon: body.icon, color: body.color, minutes: body.minutes, body: { steps: body.steps, quiz: body.quiz } })
      .returning();
    return toLessonDto(row);
  });

  app.put('/lessons/:id', async (req): Promise<LessonDto> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = lessonInput.parse(req.body);
    const [row] = await db
      .update(lessons)
      .set({ title: body.title, icon: body.icon, color: body.color, minutes: body.minutes, body: { steps: body.steps, quiz: body.quiz }, updatedAt: new Date() })
      .where(and(eq(lessons.id, id), eq(lessons.coachId, coach.id)))
      .returning();
    if (!row) throw notFound('Leçon introuvable.');
    return toLessonDto(row);
  });

  app.put('/lessons-order', async (req) => {
    const coach = requireCoach(req);
    const { ids } = z.object({ ids: z.array(z.uuid()).max(200) }).parse(req.body);
    await db.transaction(async (tx) => {
      for (const [i, id] of ids.entries()) await tx.update(lessons).set({ position: i }).where(and(eq(lessons.id, id), eq(lessons.coachId, coach.id)));
    });
    return { ok: true };
  });

  app.delete('/lessons/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    await db.delete(lessons).where(and(eq(lessons.id, id), eq(lessons.coachId, coach.id)));
    return { ok: true };
  });

  app.get('/challenges', async (req): Promise<ChallengeDto[]> => challengeList(requireCoach(req).id, null, false));

  app.post('/challenges', async (req): Promise<ChallengeDto> => {
    const coach = requireCoach(req);
    const body = challengeInput.parse(req.body);
    const [row] = await db
      .insert(challenges)
      .values({ coachId: coach.id, ...body })
      .returning();
    return { ...row, members: 0, joined: false, days: [] };
  });

  app.put('/challenges/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = challengeInput.parse(req.body);
    const [row] = await db
      .update(challenges)
      .set(body)
      .where(and(eq(challenges.id, id), eq(challenges.coachId, coach.id)))
      .returning();
    if (!row) throw notFound('Défi introuvable.');
    return { ok: true };
  });

  app.delete('/challenges/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    await db.delete(challenges).where(and(eq(challenges.id, id), eq(challenges.coachId, coach.id)));
    return { ok: true };
  });

  /** Les photos et vidéos qu'un client a partagées avec son coach. */
  app.get('/clients/:id/media', async (req): Promise<MediaDto[]> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const rows = await db
      .select(mediaColumns)
      .from(clientMedia)
      .innerJoin(clients, eq(clients.userId, clientMedia.clientId))
      .where(and(eq(clientMedia.clientId, id), eq(clients.coachId, coach.id), eq(clientMedia.shared, true)))
      .orderBy(desc(clientMedia.takenOn), desc(clientMedia.createdAt));
    return rows.map(toMediaDto);
  });
}

/* ───────── Côté client ───────── */

export async function meLearnRoutes(app: FastifyInstance): Promise<void> {
  app.addContentTypeParser(MEDIA_TYPES, { parseAs: 'buffer', bodyLimit: MAX_VIDEO }, (_req, body, done) => done(null, body));

  app.get('/lessons', async (req): Promise<LessonDto[]> => {
    const client = requireClient(req);
    await ensureLessons(client.coachId);
    const [rows, reads] = await Promise.all([lessonRows(client.coachId), db.select({ id: lessonReads.lessonId }).from(lessonReads).where(eq(lessonReads.clientId, client.id))]);
    const read = new Set(reads.map((r) => r.id));
    return rows.map((l) => toLessonDto(l, read.has(l.id)));
  });

  app.put('/lessons/:id/read', async (req) => {
    const client = requireClient(req);
    const { id } = idParam.parse(req.params);
    const [lesson] = await db
      .select({ id: lessons.id })
      .from(lessons)
      .where(and(eq(lessons.id, id), eq(lessons.coachId, client.coachId)));
    if (!lesson) throw notFound('Leçon introuvable.');
    await db.insert(lessonReads).values({ lessonId: id, clientId: client.id }).onConflictDoNothing();
    return { ok: true };
  });

  app.get('/challenges', async (req): Promise<ChallengeDto[]> => {
    const client = requireClient(req);
    return challengeList(client.coachId, client.id, true);
  });

  const ownChallenge = async (coachId: string, id: string) => {
    const [row] = await db
      .select()
      .from(challenges)
      .where(and(eq(challenges.id, id), eq(challenges.coachId, coachId)));
    if (!row) throw notFound('Défi introuvable.');
    return row;
  };

  app.put('/challenges/:id/join', async (req) => {
    const client = requireClient(req);
    const { id } = idParam.parse(req.params);
    const { joined } = z.object({ joined: z.boolean() }).parse(req.body);
    await ownChallenge(client.coachId, id);
    if (joined) await db.insert(challengeMembers).values({ challengeId: id, clientId: client.id }).onConflictDoNothing();
    else {
      await db.delete(challengeMembers).where(and(eq(challengeMembers.challengeId, id), eq(challengeMembers.clientId, client.id)));
      await db.delete(challengeDays).where(and(eq(challengeDays.challengeId, id), eq(challengeDays.clientId, client.id)));
    }
    return { ok: true };
  });

  app.put('/challenges/:id/days/:on', async (req) => {
    const client = requireClient(req);
    const { id, on } = z.object({ id: z.uuid(), on: z.iso.date() }).parse(req.params);
    const { done } = z.object({ done: z.boolean() }).parse(req.body);
    const challenge = await ownChallenge(client.coachId, id);
    if (on < challenge.startsOn || on > challenge.endsOn) throw badRequest("Ce jour n'est pas dans le défi.");
    if (on > todayIso()) throw badRequest('Ce jour n’est pas encore arrivé.');
    await db.insert(challengeMembers).values({ challengeId: id, clientId: client.id }).onConflictDoNothing();
    if (done) await db.insert(challengeDays).values({ challengeId: id, clientId: client.id, on }).onConflictDoNothing();
    else await db.delete(challengeDays).where(and(eq(challengeDays.challengeId, id), eq(challengeDays.clientId, client.id), eq(challengeDays.on, on)));
    return { ok: true };
  });

  app.get('/media', async (req): Promise<MediaDto[]> => {
    const client = requireClient(req);
    const rows = await db.select(mediaColumns).from(clientMedia).where(eq(clientMedia.clientId, client.id)).orderBy(desc(clientMedia.takenOn), desc(clientMedia.createdAt));
    return rows.map(toMediaDto);
  });

  /** Le fichier arrive tel quel (photo déjà réduite par le téléphone) ; la date, la légende et le partage dans l'adresse. */
  app.post('/media', async (req): Promise<MediaDto> => {
    const client = requireClient(req);
    const q = z.object({ on: z.iso.date(), caption: z.string().trim().max(120).default(''), shared: z.enum(['0', '1']).default('0') }).parse(req.query);
    const mime = (req.headers['content-type'] ?? '').split(';')[0].trim();
    if (!MEDIA_TYPES.includes(mime) || !Buffer.isBuffer(req.body) || req.body.length === 0) throw badRequest('Envoie une photo ou une vidéo.');
    const kind = mime.startsWith('video/') ? 'video' : 'photo';
    if (kind === 'photo' && req.body.length > MAX_PHOTO) throw badRequest('Cette photo est trop lourde.');
    if (q.on > todayIso()) throw badRequest('La date ne peut pas être dans le futur.');
    const [row] = await db
      .insert(clientMedia)
      .values({ clientId: client.id, kind, takenOn: q.on, caption: q.caption, shared: q.shared === '1', mime, size: req.body.length, data: req.body })
      .returning(mediaColumns);
    return toMediaDto(row);
  });

  app.patch('/media/:id', async (req): Promise<MediaDto> => {
    const client = requireClient(req);
    const { id } = idParam.parse(req.params);
    const body = z.object({ caption: z.string().trim().max(120).optional(), shared: z.boolean().optional(), takenOn: z.iso.date().optional() }).parse(req.body);
    const [row] = await db
      .update(clientMedia)
      .set(body)
      .where(and(eq(clientMedia.id, id), eq(clientMedia.clientId, client.id)))
      .returning(mediaColumns);
    if (!row) throw notFound('Fichier introuvable.');
    return toMediaDto(row);
  });

  app.delete('/media/:id', async (req) => {
    const client = requireClient(req);
    const { id } = idParam.parse(req.params);
    await db.delete(clientMedia).where(and(eq(clientMedia.id, id), eq(clientMedia.clientId, client.id)));
    return { ok: true };
  });
}
