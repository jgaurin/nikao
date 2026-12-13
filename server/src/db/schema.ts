import { sql } from 'drizzle-orm';
import { bigint, bigserial, boolean, customType, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { Answers, AutoAssign, FormSchema } from '../../../shared/forms.ts';
import type { LogData } from '../../../shared/log.ts';
import type { SiteContent } from '../../../shared/site.ts';
import type { Schedule } from '../../../shared/schedule.ts';
import type { WorkoutContent } from '../../../shared/workout.ts';

/**
 * Chaque donnée de coaching est rattachée à un coach (coachId) : l'app sert Lucas
 * aujourd'hui, mais plusieurs coachs peuvent cohabiter sans rien changer au schéma.
 * Les noms de colonnes sont en snake_case (option « casing » de Drizzle).
 */

const instant = () => timestamp({ withTimezone: true, mode: 'date' });
const createdAt = () => instant().notNull().defaultNow();

export type CoachSettings = {
  /** Nombre de jours sans séance avant de signaler un client comme inactif. */
  inactiveAfterDays?: number;
  /** Client : unité de ses charges (kg par défaut). */
  unit?: 'kg' | 'lb';
  /** Coach : ses leçons de départ ont déjà été créées (il a pu en supprimer). */
  lessonsSeeded?: boolean;
  /** Client : messages de l'accueil qu'il a fermés (« form:<id> », « days:<programme> »), les 50 derniers. */
  closed?: string[];
};

export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey().defaultRandom(),
    role: text({ enum: ['coach', 'client'] }).notNull(),
    email: text(),
    passwordHash: text(),
    firstName: text().notNull(),
    lastName: text().notNull().default(''),
    settings: jsonb().$type<CoachSettings>().notNull().default({}),
    createdAt: createdAt(),
    lastSeenAt: instant(),
  },
  (t) => [uniqueIndex('users_email_uq').on(sql`lower(${t.email})`)],
);

export const clients = pgTable(
  'clients',
  {
    userId: uuid()
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    coachId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text({ enum: ['invited', 'active', 'archived'] }).notNull().default('invited'),
    goal: text().notNull().default(''),
    privateNotes: text().notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [index('clients_coach_idx').on(t.coachId)],
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    tokenHash: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: instant().notNull(),
  },
  (t) => [index('auth_sessions_user_idx').on(t.userId)],
);

/** Liens d'accès à usage unique : invitation d'un client, ou nouveau mot de passe. */
export const accessTokens = pgTable(
  'access_tokens',
  {
    tokenHash: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text({ enum: ['invite', 'reset'] }).notNull(),
    createdAt: createdAt(),
    expiresAt: instant().notNull(),
    usedAt: instant(),
  },
  (t) => [index('access_tokens_user_idx').on(t.userId)],
);

export const exercises = pgTable(
  'exercises',
  {
    id: uuid().primaryKey().defaultRandom(),
    coachId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    category: text().notNull().default(''),
    videoUrl: text().notNull().default(''),
    cues: text().notNull().default(''),
    /** Date de la photo de l'exercice (null = pas de photo) : sert aussi à rafraîchir le cache du téléphone. */
    imageAt: instant(),
    /** Image de la banque (free-exercise-db) : null = jamais choisie, '' = retirée par le coach. */
    bankId: text(),
    archivedAt: instant(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('exercises_coach_name_uq').on(t.coachId, sql`lower(${t.name})`)],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Photo d'un exercice (réduite sur le téléphone avant l'envoi, ~100-200 Ko). Gardée en base : elle part avec les sauvegardes. */
export const exerciseImages = pgTable('exercise_images', {
  exerciseId: uuid()
    .primaryKey()
    .references(() => exercises.id, { onDelete: 'cascade' }),
  mime: text().notNull(),
  data: bytea().notNull(),
});

export const programs = pgTable(
  'programs',
  {
    id: uuid().primaryKey().defaultRandom(),
    coachId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Vide pour un modèle réutilisable. */
    clientId: uuid().references(() => users.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    status: text({ enum: ['active', 'archived', 'template'] }).notNull(),
    startDate: date({ mode: 'string' }),
    /** Planning choisi par le client (jours fixes ou à la suite, séances déplacées) ; null = jours par défaut. */
    schedule: jsonb().$type<Schedule>(),
    createdAt: createdAt(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (t) => [index('programs_coach_idx').on(t.coachId, t.status), index('programs_client_idx').on(t.clientId, t.status)],
);

export const programWeeks = pgTable(
  'program_weeks',
  {
    id: uuid().primaryKey().defaultRandom(),
    programId: uuid()
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    /** Une semaine n'est visible du client qu'une fois envoyée. */
    publishedAt: instant(),
    note: text().notNull().default(''),
  },
  (t) => [uniqueIndex('program_weeks_position_uq').on(t.programId, t.position)],
);

export const workouts = pgTable(
  'workouts',
  {
    id: uuid().primaryKey().defaultRandom(),
    programId: uuid()
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    weekId: uuid()
      .notNull()
      .references(() => programWeeks.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    title: text().notNull().default(''),
    content: jsonb().$type<WorkoutContent>().notNull(),
    /** Nombre de lignes remplies : 0 = séance pas encore préparée. */
    itemCount: integer().notNull().default(0),
    updatedAt: instant().notNull().defaultNow(),
  },
  (t) => [index('workouts_week_idx').on(t.weekId, t.position), index('workouts_program_idx').on(t.programId)],
);

export type LogSnapshot = { title: string; weekPosition: number; workoutPosition: number; programTitle: string; content: WorkoutContent };

export const workoutLogs = pgTable(
  'workout_logs',
  {
    id: uuid().primaryKey().defaultRandom(),
    workoutId: uuid()
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    clientId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text({ enum: ['in_progress', 'done'] }).notNull(),
    startedAt: instant().notNull(),
    finishedAt: instant(),
    durationS: integer(),
    sessionRpe: smallint(),
    clientNote: text().notNull().default(''),
    data: jsonb().$type<LogData>().notNull(),
    /** Photo de la séance telle qu'elle était prescrite au moment où elle a été faite. */
    snapshot: jsonb().$type<LogSnapshot>().notNull(),
    setsDone: integer().notNull().default(0),
    setsPlanned: integer().notNull().default(0),
    volumeKg: integer().notNull().default(0),
    rpeDelta: doublePrecision(),
    clientUpdatedAt: bigint({ mode: 'number' }).notNull(),
    coachSeenAt: instant(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('workout_logs_workout_client_uq').on(t.workoutId, t.clientId), index('workout_logs_client_idx').on(t.clientId, t.finishedAt)],
);

/** Séries validées, à plat : la table qui alimente toutes les statistiques. */
export const logSets = pgTable(
  'log_sets',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    logId: uuid()
      .notNull()
      .references(() => workoutLogs.id, { onDelete: 'cascade' }),
    clientId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    exerciseId: uuid().references(() => exercises.id, { onDelete: 'set null' }),
    exerciseName: text().notNull(),
    performedOn: date({ mode: 'string' }).notNull(),
    blockKind: text().notNull(),
    setIndex: smallint().notNull(),
    loadKg: doublePrecision(),
    reps: integer().notNull(),
    rpe: doublePrecision(),
    isDrop: boolean().notNull().default(false),
    e1rm: doublePrecision(),
  },
  (t) => [index('log_sets_client_exercise_idx').on(t.clientId, t.exerciseId, t.performedOn), index('log_sets_log_idx').on(t.logId)],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid().primaryKey().defaultRandom(),
    logId: uuid()
      .notNull()
      .references(() => workoutLogs.id, { onDelete: 'cascade' }),
    authorId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text().notNull(),
    createdAt: createdAt(),
    /** Lu par l'autre personne (le client pour un message du coach, et inversement). */
    readAt: instant(),
  },
  (t) => [index('comments_log_idx').on(t.logId, t.createdAt)],
);

/** Charges de référence saisies par le coach (test réel ou estimation à partir d'un test). */
export const oneRms = pgTable(
  'one_rms',
  {
    id: uuid().primaryKey().defaultRandom(),
    clientId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    exerciseId: uuid()
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    valueKg: doublePrecision().notNull(),
    testLoadKg: doublePrecision(),
    testReps: integer(),
    measuredOn: date({ mode: 'string' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('one_rms_client_idx').on(t.clientId, t.exerciseId, t.measuredOn)],
);

export const bodyWeights = pgTable(
  'body_weights',
  {
    clientId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    measuredOn: date({ mode: 'string' }).notNull(),
    weightKg: doublePrecision().notNull(),
  },
  (t) => [primaryKey({ columns: [t.clientId, t.measuredOn] })],
);

export const formTemplates = pgTable(
  'form_templates',
  {
    id: uuid().primaryKey().defaultRandom(),
    coachId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    description: text().notNull().default(''),
    schema: jsonb().$type<FormSchema>().notNull(),
    autoAssign: text().$type<AutoAssign>().notNull().default('none'),
    /** Jour d'envoi pour un bilan hebdomadaire : 1 = lundi … 7 = dimanche. */
    weeklyDay: smallint().notNull().default(7),
    archivedAt: instant(),
    createdAt: createdAt(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (t) => [index('form_templates_coach_idx').on(t.coachId)],
);

/** Un formulaire envoyé à un client : copie figée des questions + ses réponses. */
export const formAssignments = pgTable(
  'form_assignments',
  {
    id: uuid().primaryKey().defaultRandom(),
    templateId: uuid().references(() => formTemplates.id, { onDelete: 'set null' }),
    coachId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    schema: jsonb().$type<FormSchema>().notNull(),
    message: text().notNull().default(''),
    status: text({ enum: ['pending', 'submitted'] }).notNull().default('pending'),
    answers: jsonb().$type<Answers>().notNull().default({}),
    /** Pour un bilan hebdomadaire : lundi de la semaine concernée (évite les doublons). */
    periodKey: text(),
    createdAt: createdAt(),
    submittedAt: instant(),
    coachSeenAt: instant(),
  },
  (t) => [
    index('form_assignments_client_idx').on(t.clientId, t.status),
    uniqueIndex('form_assignments_period_uq').on(t.templateId, t.clientId, t.periodKey),
  ],
);

/* ───────── Apprendre : les mini-leçons du coach ───────── */

export type LessonBody = { steps: string[]; quiz: { question: string; options: string[]; answer: number; explain: string } | null };

export const lessons = pgTable(
  'lessons',
  {
    id: uuid().primaryKey().defaultRandom(),
    coachId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
    title: text().notNull(),
    /** Pictogramme et couleur de la carte (clés connues de l'interface). */
    icon: text().notNull().default('book'),
    color: text().notNull().default('brand'),
    minutes: integer().notNull().default(2),
    body: jsonb().$type<LessonBody>().notNull(),
    createdAt: createdAt(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (t) => [index('lessons_coach_idx').on(t.coachId, t.position)],
);

export const lessonReads = pgTable(
  'lesson_reads',
  {
    lessonId: uuid()
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    clientId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.lessonId, t.clientId] })],
);

/* ───────── Défis du mois (mois sans sucre, 10 000 pas…) ───────── */

export const challenges = pgTable(
  'challenges',
  {
    id: uuid().primaryKey().defaultRandom(),
    coachId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    description: text().notNull().default(''),
    icon: text().notNull().default('target'),
    startsOn: date({ mode: 'string' }).notNull(),
    endsOn: date({ mode: 'string' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('challenges_coach_idx').on(t.coachId, t.startsOn)],
);

export const challengeMembers = pgTable(
  'challenge_members',
  {
    challengeId: uuid()
      .notNull()
      .references(() => challenges.id, { onDelete: 'cascade' }),
    clientId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    joinedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.challengeId, t.clientId] })],
);

/** Un jour tenu d'un défi. */
export const challengeDays = pgTable(
  'challenge_days',
  {
    challengeId: uuid()
      .notNull()
      .references(() => challenges.id, { onDelete: 'cascade' }),
    clientId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    on: date({ mode: 'string' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.challengeId, t.clientId, t.on] })],
);

/* ───────── Photos et vidéos datées du client (avant / après, technique pour le coach) ───────── */

export const clientMedia = pgTable(
  'client_media',
  {
    id: uuid().primaryKey().defaultRandom(),
    clientId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text({ enum: ['photo', 'video'] }).notNull(),
    takenOn: date({ mode: 'string' }).notNull(),
    caption: text().notNull().default(''),
    /** Visible par le coach. */
    shared: boolean().notNull().default(false),
    mime: text().notNull(),
    size: integer().notNull(),
    data: bytea().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('client_media_client_idx').on(t.clientId, t.takenOn)],
);

/* ───────── La marque du coach : ce que voient ses clients ───────── */

export const coachBrands = pgTable('coach_brands', {
  coachId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text().notNull().default(''),
  /** « #rrggbb » ; null = la couleur de l'app. */
  color: text(),
  titles: text({ enum: ['sport', 'moderne', 'elegant'] }).notNull().default('sport'),
  background: text({ enum: ['creme', 'blanc', 'gris'] }).notNull().default('creme'),
  logo: bytea(),
  /** L'icône carrée de l'app installée, dessinée à partir du logo. */
  icon: bytea(),
  logoLight: boolean().notNull().default(false),
  /** Change à chaque nouveau logo : il fait partie de l'adresse de l'image. */
  logoAt: instant(),
});

/* ───────── La page publique du coach (prenom-nom.niikao.fr) ───────── */

export const coachSites = pgTable(
  'coach_sites',
  {
    coachId: uuid()
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    slug: text().notNull(),
    published: boolean().notNull().default(false),
    content: jsonb().$type<SiteContent>().notNull(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (t) => [uniqueIndex('coach_sites_slug_uq').on(t.slug)],
);

/** Les photos de cette page, réduites par le navigateur du coach avant l'envoi. */
export const siteImages = pgTable(
  'site_images',
  {
    id: uuid().primaryKey().defaultRandom(),
    coachId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mime: text().notNull(),
    data: bytea().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('site_images_coach_idx').on(t.coachId)],
);
