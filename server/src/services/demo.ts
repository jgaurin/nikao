import { asc, eq, sql } from 'drizzle-orm';
import { addDays, mondayOf, todayIso, weekKey } from '../../../shared/dates.ts';
import type { Answers } from '../../../shared/forms.ts';
import { emptySet, type LogData } from '../../../shared/log.ts';
import { parseLoadKg, parseRange } from '../../../shared/parse.ts';
import { bumpLoads, newBlock, newItem, newLine, newSetRow, plannedRounds, setPlan, type SetRow, type WorkoutBlock, type WorkoutContent, type WorkoutItem, type WorkoutLine } from '../../../shared/workout.ts';
import { config } from '../config.ts';
import { db } from '../db/client.ts';
import { bodyWeights, clients, comments, exercises, formAssignments, formTemplates, oneRms, programWeeks, users, workoutLogs, workouts } from '../db/schema.ts';
import { hashPassword, type AuthUser } from '../lib/auth.ts';
import { createClient, createCoach, normalizeEmail } from './accounts.ts';
import { upsertLog } from './logs.ts';
import { createProgram, saveWorkout } from './programs.ts';

/**
 * Données d'exemple pour essayer l'app en local (SEED_DEMO=true) : un coach, trois clients
 * dans des situations différentes, et le vrai programme « Hypertrophie » des fiches PDF.
 * Ne s'exécute qu'une fois, et jamais si un coach existe déjà.
 */

const line = (name: string, cells: Partial<WorkoutLine> = {}): WorkoutLine => newLine({ name, ...cells });
const row = (sets: string, rest: string, lines: WorkoutLine[], extra: Partial<WorkoutItem> = {}): WorkoutItem => newItem({ sets, rest, lines, ...extra });

const shoulderWarmup = () => [
  row('1', '', [line('Rameur', { time: '3 min' })]),
  row('1 par bras', '', [line('External Shoulder', { reps: '8', load: 'Élastique' })]),
  row('1 par bras', '', [line('Internal Shoulder', { reps: '8', load: 'Élastique' })]),
];
const cooldown = () => [row('', '', [line('Tapis', { time: '5 min' })])];
const set = (tag: SetRow['tag'], cells: Partial<SetRow>): SetRow => newSetRow({ tag, ...cells });

/** Une séance : échauffement, corps de séance, retour au calme, et d'éventuels blocs en plus (finisher…). */
const session = (parts: { warmup?: WorkoutItem[]; main?: WorkoutItem[]; cooldown?: WorkoutItem[] }, ...extra: WorkoutBlock[]): WorkoutContent => ({
  blocks: [newBlock('warmup', { items: parts.warmup ?? [] }), newBlock('main', { items: parts.main ?? [] }), ...extra, newBlock('cooldown', { items: parts.cooldown ?? [] })],
});

function hypertrophySessions(): WorkoutContent[] {
  return [
    session({
      warmup: shoulderWarmup(),
      main: [
        row('4', '1 à 3 min', [line('Bench haltère', { reps: '8 à 12', rpe: '7 à 8', load: '30 kg', pctRm: '75%', tempo: '3010' })]),
        row('2', '1 à 3 min', [line('Bench haltère incliné', { reps: '8 à 12', rpe: '8' })]),
        row('3', '1 à 3 min', [line('Tirage horizontal', { reps: '8 à 12', rpe: '8' })]),
        row('3', '1 à 2 min', [line('Triceps barre EZ', { reps: '8 à 12', rpe: '8' }), line('Curl biceps rotation', { reps: '8 à 12', rpe: '8' })]),
      ],
      cooldown: cooldown(),
    }),
    session({
      warmup: [
        row('1', '', [line('Vélo', { time: '3 min' })]),
        row('1', '', [line('90 To 90', { reps: '8 par côté' })]),
        row('1', '', [line('Alternating Sagittarius', { reps: '3 par côté', time: '20" par côté' })]),
      ],
      main: [
        row('4', '1 à 3 min', [line('Deadlift', { reps: '8', rpe: '7 à 8', load: '90 kg', pctRm: '~70%' })]),
        row('', '', [
          line('Presse', {
            tempo: '3010',
            rows: [
              set('ramp', { reps: '12', load: '80 kg', rest: '1 min' }),
              set('top', { reps: '6 à 8', load: '130 kg', rpe: '9', tempo: '3010', rest: '3 min' }),
              set('backoff', { reps: '10 à 12', load: '110 kg', rir: '2', tempo: '3010', rest: '2 min' }),
              set('backoff', { reps: '10 à 12', load: '110 kg', rir: '1 à 2', tempo: '3010', rest: '' }),
              set('drop', { reps: 'MAX', load: '80 kg', rest: '2 min' }),
            ],
          }),
        ], { fields: ['reps', 'load', 'rpe', 'rir', 'tempo', 'rest'] }),
        row('3', '1 à 2 min', [line('Leg curl assis', { reps: '8 à 12', rpe: '8' })]),
        row('3', '1 à 2 min', [line('Leg extension', { reps: '8 à 12', rpe: '8' })]),
        row('3', '1 à 2 min', [line('Crunch poulie', { reps: '8 à 12', rpe: '8' })]),
      ],
      cooldown: cooldown(),
    }, newBlock('main', {
      title: 'Finisher',
      format: 'amrap',
      duration: '8 min',
      items: [row('', '', [line('Kettlebell swing', { reps: '15', load: '16 kg' })]), row('', '', [line('Pompes', { reps: '10' })]), row('', '', [line('Squats sautés', { reps: '10' })])],
    })),
    session({
      warmup: shoulderWarmup(),
      main: [
        row('3', '2 à 5 min', [line('Tractions négatives lestées lourdes', { reps: '5', rpe: '9' })]),
        row('3', '1 à 3 min', [line('Tractions lestées', { reps: '8 à 10', rpe: '8' })]),
        row('', '', [
          line('Développé militaire', {
            rows: [
              set('ramp', { reps: '8', load: '25 kg', rest: '1 min' }),
              set('ramp', { reps: '5', load: '32,5 kg', rest: '1 min 30' }),
              set('top', { reps: '5', load: '40 kg', rpe: '9', tempo: '2010', rest: '3 min' }),
              set('backoff', { reps: '8', load: '32,5 kg', rir: '2', rest: '2 min' }),
              set('backoff', { reps: '8', load: '32,5 kg', rir: '1', rest: '' }),
            ],
          }),
        ], { fields: ['reps', 'load', 'rpe', 'rir', 'tempo', 'rest'] }),
        row('3', '1 à 2 min', [line('Oiseau haltères', { reps: '8 à 12', rpe: '8' }), line('Élévations latérales', { reps: '8 à 12', rpe: '8' })]),
      ],
      cooldown: cooldown(),
    }, newBlock('main', {
      title: 'Finisher',
      format: 'emom',
      duration: '8 min',
      every: '1 min',
      items: [row('', '', [line('Burpees', { reps: '8' })]), row('', '', [line('Kettlebell swing', { reps: '10', load: '16 kg' })])],
    })),
  ];
}

/** Programme inventé pour les captures publiques : montre tempo, biset et série dégressive. */
function fictionalSessions(): WorkoutContent[] {
  return [
    session({
      warmup: [row('1', '', [line('Rameur', { time: '5 min' })]), row('2', '', [line('Face pull', { reps: '15', load: 'Élastique' })])],
      main: [
        row('', '', [
          line('Développé couché', {
            rows: [
              set('ramp', { reps: '8', load: '50 kg', rest: '1 min 30' }),
              set('top', { reps: '5', load: '80 kg', rpe: '9', tempo: '3110', rest: '3 min' }),
              set('backoff', { reps: '8', load: '70 kg', rir: '2', tempo: '3110', rest: '2 min' }),
              set('backoff', { reps: '8', load: '70 kg', rir: '1', tempo: '3110', rest: '2 min' }),
            ],
          }),
        ], { fields: ['reps', 'load', 'rpe', 'rir', 'tempo', 'rest'] }),
        row('', '', [
          line('Développé incliné', {
            rows: [
              set(null, { reps: '8 à 10', load: '24 kg', rpe: '8', rest: '2 min' }),
              set(null, { reps: '8 à 10', load: '24 kg', rpe: '8', rest: '' }),
              set('drop', { reps: 'MAX', load: '18 kg', rest: '2 min' }),
            ],
          }),
        ], { fields: ['reps', 'load', 'rpe', 'rest'] }),
        row('3', '1 à 3 min', [line('Rowing barre', { reps: '8 à 10', rpe: '8', load: '60 kg' })]),
        row('3', "1'30", [line('Élévations latérales', { reps: '12 à 15', rpe: '8', load: '8 kg' }), line('Curl marteau', { reps: '10 à 12', rpe: '8', load: '12 kg' })]),
      ],
      cooldown: [row('', '', [line('Vélo', { time: '8 min' })])],
    }),
    session({
      warmup: [row('1', '', [line('Vélo', { time: '5 min' })]), row('1', '', [line('World greatest stretch', { reps: '5 par côté' })])],
      main: [
        row('', '', [
          line('Squat', {
            rows: [
              set('ramp', { reps: '5', load: '60 kg', rest: '2 min' }),
              set('top', { reps: '4', load: '100 kg', rpe: '9', tempo: '3010', rest: '3 min' }),
              set('backoff', { reps: '6', load: '85 kg', rir: '2', tempo: '3010', rest: '2 min 30' }),
              set('backoff', { reps: '6', load: '85 kg', rir: '2', tempo: '3010', rest: '2 min 30' }),
            ],
          }),
        ], { fields: ['reps', 'load', 'rpe', 'rir', 'tempo', 'rest'] }),
        row('3', '1 à 3 min', [line('Soulevé de terre roumain', { reps: '8 à 10', rpe: '8', load: '70 kg' })]),
        row('3', '1 à 2 min', [line('Fentes bulgares', { reps: '10 par côté', rpe: '8', load: '14 kg' })]),
        row('3', '1 à 2 min', [line('Gainage', { time: '45"' })]),
      ],
      cooldown: [row('', '', [line('Tapis', { time: '5 min' })])],
    }),
    session({
      warmup: [row('1', '', [line('Rameur', { time: '5 min' })])],
      main: [
        row('', '', [
          line('Développé militaire', {
            rows: [
              set('ramp', { reps: '8', load: '25 kg', rest: '1 min 30' }),
              set('top', { reps: '5', load: '42,5 kg', rpe: '9', tempo: '2010', rest: '3 min' }),
              set('backoff', { reps: '8', load: '35 kg', rir: '2', rest: '2 min' }),
              set('drop', { reps: 'MAX', load: '25 kg', rest: '2 min' }),
            ],
          }),
        ], { fields: ['reps', 'load', 'rpe', 'rir', 'tempo', 'rest'] }),
        row('4', '2 à 3 min', [line('Tractions', { reps: '6 à 8', rpe: '8' })]),
        row('3', '1 à 2 min', [line('Hip thrust', { reps: '10 à 12', rpe: '8', load: '80 kg', tempo: '2011' })]),
      ],
      cooldown: [row('', '', [line('Tapis', { time: '5 min' })])],
    }, newBlock('main', {
      title: 'Finisher',
      format: 'amrap',
      duration: '8 min',
      items: [row('', '', [line('Kettlebell swing', { reps: '15', load: '20 kg' })]), row('', '', [line('Pompes', { reps: '10' })]), row('', '', [line('Crunch poulie', { reps: '12' })])],
    })),
  ];
}

function restartSessions(): WorkoutContent[] {
  const main = (items: WorkoutItem[]): WorkoutContent => session({ main: items });
  return [
    main([
      row('3', '1 à 3 min', [line('Bench haltère', { reps: '8 à 12', rpe: '8', load: '24 kg' })]),
      row('3', '1 à 3 min', [line('Tirage horizontal', { reps: '8 à 12', rpe: '8', load: '50 kg' })]),
      row('3', '1 à 2 min', [line('Développé militaire', { reps: '8 à 10', rpe: '8', load: '30 kg' })]),
    ]),
    main([
      row('3', '1 à 3 min', [line('Deadlift', { reps: '6 à 8', rpe: '8', load: '80 kg' })]),
      row('3', '1 à 3 min', [line('Presse', { reps: '8 à 12', rpe: '8', load: '100 kg' })]),
      row('3', '1 à 2 min', [line('Leg curl assis', { reps: '8 à 12', rpe: '8', load: '35 kg' })]),
    ]),
    main([
      row('3', '1 à 3 min', [line('Tractions', { reps: '6 à 10', rpe: '8' })]),
      row('3', '1 à 3 min', [line('Bench haltère incliné', { reps: '8 à 12', rpe: '8', load: '20 kg' })]),
      row('3', '1 à 2 min', [line('Élévations latérales', { reps: '10 à 12', rpe: '8', load: '8 kg' })]),
    ]),
  ];
}

/** Un journal plausible : toutes les séries faites, charges prescrites, répétitions qui baissent un peu. */
function fakeLog(content: WorkoutContent, effort = 0): LogData {
  const data: LogData = { items: {} };
  for (const block of content.blocks) {
    for (const item of block.items) {
      const lines: LogData['items'][string]['lines'] = {};
      const rounds = plannedRounds(block, item) || 4;
      for (const l of item.lines) {
        lines[l.id] = {
          sets: Array.from({ length: block.format === 'classic' ? (l.rows?.length ?? rounds) : rounds }, (_, i) => {
            const plan = setPlan(item, l, i);
            const reps = parseRange(plan.reps);
            const rpe = parseRange(plan.rpe);
            return {
              ...emptySet(),
              done: true,
              load: parseLoadKg(plan.load),
              reps: reps ? Math.max(reps.min, reps.max - i) : plan.reps.toUpperCase() === 'MAX' ? 12 : null,
              rpe: rpe ? Math.min(10, rpe.max + (i >= 2 ? effort : 0)) : null,
            };
          }),
        };
      }
      data.items[item.id] = { skipped: false, lines };
    }
  }
  return data;
}

const at = (day: string, hour: number, minute = 0): Date => new Date(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`);

async function logSession(client: AuthUser, workoutId: string, content: WorkoutContent, day: string, opts: { effort?: number; note?: string; minutes?: number } = {}): Promise<string> {
  const minutes = opts.minutes ?? 58;
  // Une séance d'aujourd'hui ne finit jamais dans le futur.
  const end = new Date(Math.min(at(day, 18).getTime() + minutes * 60_000, Date.now() - 60_000));
  const start = new Date(end.getTime() - minutes * 60_000);
  const log = await upsertLog(client, workoutId, {
    status: 'done',
    startedAt: start.toISOString(),
    finishedAt: end.toISOString(),
    durationS: minutes * 60,
    sessionRpe: 7 + (opts.effort ?? 0),
    clientNote: opts.note ?? '',
    data: fakeLog(content, opts.effort),
    clientUpdatedAt: end.getTime(),
  });
  return log.id;
}

async function fillProgram(coachId: string, programId: string, weekly: (position: number) => WorkoutContent[], publishedUntil: number): Promise<{ weekPosition: number; workoutId: string; content: WorkoutContent }[]> {
  const weeks = await db.select().from(programWeeks).where(eq(programWeeks.programId, programId)).orderBy(asc(programWeeks.position));
  const out: { weekPosition: number; workoutId: string; content: WorkoutContent }[] = [];
  for (const week of weeks) {
    if (week.position > publishedUntil) continue;
    const slots = await db.select().from(workouts).where(eq(workouts.weekId, week.id)).orderBy(asc(workouts.position));
    const contents = weekly(week.position);
    for (const [i, content] of contents.entries()) {
      if (!slots[i]) continue;
      const saved = await saveWorkout(coachId, slots[i].id, { title: '', content });
      out.push({ weekPosition: week.position, workoutId: slots[i].id, content: saved.content });
    }
    await db.update(programWeeks).set({ publishedAt: new Date() }).where(eq(programWeeks.id, week.id));
  }
  return out;
}

/** Démo locale : créée au démarrage quand la base ne contient encore aucun coach (SEED_DEMO=true). */
export async function seedDemo(): Promise<void> {
  const [existing] = await db.select({ n: sql<number>`count(*)::int` }).from(users).where(eq(users.role, 'coach'));
  if (existing.n > 0) return;
  if (!config.DEMO_COACH_EMAIL || !config.DEMO_CLIENT_EMAIL || config.DEMO_PASSWORD.length < 8) {
    throw new Error('SEED_DEMO=true demande DEMO_COACH_EMAIL, DEMO_CLIENT_EMAIL et DEMO_PASSWORD (8 caractères minimum) dans le fichier .env');
  }
  await createDemoSpace({ coachEmail: config.DEMO_COACH_EMAIL, clientEmail: config.DEMO_CLIENT_EMAIL, password: config.DEMO_PASSWORD, fictional: config.DEMO_FICTIONAL });
}

export type DemoSpaceInput = {
  coachEmail: string;
  clientEmail: string;
  password: string;
  /** Démo « fictive » : aucun nom réel ni programme réel (captures pour la page publique). */
  fictional?: boolean;
  /** Noms à la place de ceux de la démo (ex. comptes de test en ligne). */
  names?: { coach: [string, string]; client: [string, string] };
};

/**
 * Un espace coach complet et vivant : un client avec son historique et un programme en cours,
 * un client invité, un client qui décroche, des bilans. Sert à la démo locale et aux comptes de test.
 */
export async function createDemoSpace(input: DemoSpaceInput): Promise<{ coachId: string; clientId: string }> {
  const today = todayIso();
  const monday = mondayOf(today);
  const fiction = input.fictional ?? false;
  const P = fiction
    ? { coach: ['Alex', 'Morel'], client: ['Léa', 'Martin'], title: 'Prise de masse', perWeek: 3, sessions: fictionalSessions, note: 'Grosse fatigue sur la dernière série de squat.', reply: 'Bien vu. Garde 85 kg la semaine prochaine et vise RPE 8 maximum.' }
    : { coach: ['Lucas', 'Martins'], client: ['Jorian', 'Gaurin'], title: 'Hypertrophie', perWeek: 5, sessions: hypertrophySessions, note: 'La dernière série de deadlift était dure.', reply: 'Normal en début de cycle. Garde 90 kg la semaine prochaine et vise RPE 8 maximum.' };
  if (input.names) Object.assign(P, input.names);
  const coachId = await createCoach({ firstName: P.coach[0], lastName: P.coach[1], email: input.coachEmail, password: input.password });
  const passwordHash = await hashPassword(input.password);

  /* ── Jorian : un ancien programme terminé (pour les statistiques) puis « Hypertrophie » en cours ── */
  const jorianId = await createClient(coachId, { firstName: P.client[0], lastName: P.client[1], email: input.clientEmail, goal: 'Prise de muscle' });
  await db.update(users).set({ passwordHash }).where(eq(users.id, jorianId));
  await db.update(clients).set({ status: 'active' }).where(eq(clients.userId, jorianId));
  const jorian: AuthUser = { id: jorianId, role: 'client', email: normalizeEmail(input.clientEmail), firstName: P.client[0], lastName: P.client[1], coachId };

  const restartStart = addDays(monday, -7 * 7);
  const restartId = await db.transaction((tx) => createProgram(tx, coachId, { clientId: jorianId, title: 'Reprise', startDate: restartStart, weeksCount: 6, workoutsPerWeek: 3 }));
  const base = restartSessions();
  const restart = await fillProgram(coachId, restartId, (position) => base.map((c) => bumpLoads(c, (position - 1) * 2.5)), 6);
  const past: string[] = [];
  for (const [i, s] of restart.entries()) {
    const day = addDays(restartStart, (s.weekPosition - 1) * 7 + [0, 2, 4][i % 3]);
    past.push(await logSession(jorian, s.workoutId, s.content, day, { minutes: 50 + (i % 4) * 3 }));
  }

  const hypertrophyId = await db.transaction((tx) => createProgram(tx, coachId, { clientId: jorianId, title: P.title, startDate: monday, weeksCount: 8, workoutsPerWeek: P.perWeek }));
  const week1 = await fillProgram(coachId, hypertrophyId, P.sessions, 1);
  const done: string[] = [];
  const second = today >= addDays(monday, 2);
  done.push(await logSession(jorian, week1[0].workoutId, week1[0].content, monday, { minutes: 62, ...(!second && { effort: 1, note: P.note }) }));
  if (second) {
    done.push(await logSession(jorian, week1[1].workoutId, week1[1].content, addDays(monday, 2), { effort: 1, note: P.note }));
  }
  // Quel que soit le jour où la démo est créée : la dernière séance a sa réponse, celle d'avant reste à voir.
  await db.update(workoutLogs).set({ coachSeenAt: new Date() }).where(eq(workoutLogs.clientId, jorianId));
  const [before, last] = [...past, ...done].slice(-2);
  await db.insert(comments).values({ logId: last, authorId: coachId, body: P.reply });
  await db.update(workoutLogs).set({ coachSeenAt: null }).where(eq(workoutLogs.id, before));

  const library = await db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(eq(exercises.coachId, coachId));
  // Quelques démonstrations YouTube (vérifiées intégrables le 14/11/2026) : la démo montre le lecteur intégré.
  const videos: Record<string, string> = {
    'Bench haltère': 'https://www.youtube.com/watch?v=HBXn_SAlPw0',
    'Développé couché': 'https://www.youtube.com/watch?v=HBXn_SAlPw0',
    Deadlift: 'https://www.youtube.com/watch?v=uCWKWTP_Htw',
    'Tractions lestées': 'https://www.youtube.com/watch?v=z7CCVwDfn0I',
    'Tractions négatives lestées lourdes': 'https://www.youtube.com/watch?v=z7CCVwDfn0I',
  };
  for (const e of library) if (videos[e.name]) await db.update(exercises).set({ videoUrl: videos[e.name] }).where(eq(exercises.id, e.id));
  const exerciseId = (name: string) => library.find((e) => e.name === name)?.id;
  const tests: [string, number, number, number][] = [
    ['Deadlift', 110, 6, 128],
    ['Presse', 135, 5, 152],
    ['Bench haltère', 34, 6, 40],
  ];
  for (const [name, load, reps, value] of tests) {
    const id = exerciseId(name);
    if (id) await db.insert(oneRms).values({ clientId: jorianId, exerciseId: id, valueKg: value, testLoadKg: load, testReps: reps, measuredOn: addDays(monday, -3) });
  }

  // Son bilan initial est déjà rempli ; le bilan de la semaine s'envoie tout seul le lundi.
  const templates = await db.select().from(formTemplates).where(eq(formTemplates.coachId, coachId));
  const intake = templates.find((t) => t.name === 'Bilan initial');
  const weekly = templates.find((t) => t.name === 'Bilan de la semaine');
  if (weekly) await db.update(formTemplates).set({ autoAssign: 'weekly', weeklyDay: 1 }).where(eq(formTemplates.id, weekly.id));
  // Six semaines de bilans déjà reçus : sommeil, énergie, stress, motivation et poids ont une évolution.
  if (weekly) {
    const weeks: [number, number, number, number, number, string][] = [
      [74.2, 3, 3, 4, 4, 'Bien'],
      [74.6, 3, 2, 4, 3, 'Moyen'],
      [75, 2, 3, 4, 4, 'Bien'],
      [75.1, 3, 3, 3, 4, 'Bien'],
      [75.6, 4, 4, 2, 5, 'Très bien'],
      [76, 4, 4, 2, 4, 'Très bien'],
    ];
    for (const [i, [weight, sleep, energy, stress, mood, sessions]] of weeks.entries()) {
      const day = addDays(monday, -7 * (weeks.length - i) + 6);
      const sample: Record<string, Answers[string]> = { 'Ton poids ce matin': weight, 'Ton sommeil': sleep, 'Ton énergie': energy, 'Ton stress': stress, 'Ta motivation': mood, 'Comment se sont passées tes séances ?': sessions, 'Une douleur ou une gêne cette semaine ?': 'Non' };
      const answers: Answers = {};
      for (const section of weekly.schema.sections) for (const q of section.questions) if (q.label in sample) answers[q.id] = sample[q.label];
      const submittedAt = at(day, 20);
      await db.insert(formAssignments).values({ templateId: weekly.id, coachId, clientId: jorianId, name: weekly.name, schema: weekly.schema, answers, status: 'submitted', periodKey: weekKey(day), createdAt: at(day, 9), submittedAt, coachSeenAt: submittedAt });
      await db.insert(bodyWeights).values({ clientId: jorianId, measuredOn: day, weightKg: weight }).onConflictDoNothing();
    }
  }
  if (intake) {
    const answers: Answers = {};
    const sample: Record<string, Answers[string]> = {
      'Date de naissance': '2000-05-14',
      Sexe: 'Homme',
      Taille: 180,
      Poids: 76,
      'Ton activité dans la journée': 'Assis la plupart du temps',
      'Ton objectif principal': 'Prise de muscle',
      'Les zones à développer en priorité': ['Haut du corps', 'Dos'],
      "Pourquoi c'est important pour toi ?": 'Me sentir plus fort et garder une routine.',
      'Depuis quand fais-tu de la musculation ?': '6 mois à 2 ans',
      'As-tu déjà suivi un programme ?': 'Non',
      'Combien de séances par semaine ?': '5',
      'Combien de temps par séance ?': '1 h 15',
      "Où t'entraînes-tu ?": 'Salle de sport',
      'As-tu une douleur ou une blessure en ce moment ?': 'Non',
      'Un problème de santé à signaler (cœur, tension, asthme, diabète…) ?': 'Non',
      "Combien d'heures dors-tu par nuit ?": 7,
      'La qualité de ton sommeil': 4,
      'Ton niveau de stress': 2,
    };
    for (const section of intake.schema.sections) for (const q of section.questions) if (q.label in sample) answers[q.id] = sample[q.label];
    const submittedAt = at(addDays(monday, -4), 20);
    await db.insert(formAssignments).values({ templateId: intake.id, coachId, clientId: jorianId, name: intake.name, schema: intake.schema, answers, status: 'submitted', periodKey: 'arrivee', createdAt: at(addDays(monday, -5), 9), submittedAt, coachSeenAt: submittedAt });
  }

  /* ── Sarah : invitée, n'a pas encore créé son compte ── */
  await createClient(coachId, { firstName: 'Sarah', lastName: 'Lemoine', goal: 'Perte de poids' });

  /* ── Mehdi : programme de force en cours, mais plus rien depuis plusieurs jours ── */
  const mehdiId = await createClient(coachId, { firstName: 'Mehdi', lastName: 'Kaci', goal: 'Force' });
  await db.update(users).set({ passwordHash }).where(eq(users.id, mehdiId));
  await db.update(clients).set({ status: 'active' }).where(eq(clients.userId, mehdiId));
  const mehdi: AuthUser = { id: mehdiId, role: 'client', email: null, firstName: 'Mehdi', lastName: 'Kaci', coachId };
  const forceStart = addDays(monday, -14);
  const forceId = await db.transaction((tx) => createProgram(tx, coachId, { clientId: mehdiId, title: 'Force 5 × 5', startDate: forceStart, weeksCount: 8, workoutsPerWeek: 3 }));
  const five = (name: string, load: string) => row('5', '3 à 5 min', [line(name, { reps: '5', rpe: '8', load })]);
  const forceWeek = (position: number): WorkoutContent[] =>
    [
      session({ main: [five('Squat', '100 kg'), five('Développé couché', '80 kg'), five('Rowing barre', '70 kg')] }),
      session({ main: [five('Deadlift', '130 kg'), five('Développé militaire', '50 kg'), five('Tractions lestées', '10 kg')] }),
      session({ main: [five('Squat', '102,5 kg'), five('Développé couché', '82,5 kg'), five('Rowing barre', '72,5 kg')] }),
    ].map((c) => bumpLoads(c, (position - 1) * 2.5));
  const force = await fillProgram(coachId, forceId, forceWeek, 3);
  for (const s of force.filter((x) => x.weekPosition <= 2)) {
    const index = force.indexOf(s);
    const day = addDays(forceStart, (s.weekPosition - 1) * 7 + [0, 2, 4][index % 3]);
    if (day <= addDays(today, -6)) await logSession(mehdi, s.workoutId, s.content, day, { minutes: 70 });
  }
  await db.update(workoutLogs).set({ coachSeenAt: new Date() }).where(eq(workoutLogs.clientId, mehdiId));
  return { coachId, clientId: jorianId };
}
