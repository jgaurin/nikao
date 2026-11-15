import type { Answers, AutoAssign, FormSchema } from './forms.ts';
import type { LogData, LogStatus } from './log.ts';
import type { LoadUnit } from './parse.ts';
import type { WorkoutContent } from './workout.ts';

/** Formes des réponses du serveur : le contrat entre l'API et l'interface. Les dates sont des chaînes ISO. */

export type Role = 'coach' | 'client';

export type UserDto = {
  id: string;
  role: Role;
  email: string | null;
  firstName: string;
  lastName: string;
  coachFirstName: string | null;
};

export type AuthState = {
  appName: string;
  /** Inscriptions fermées et aucun coach encore : la première visite crée le compte du coach. */
  needsSetup: boolean;
  /** Les coachs peuvent créer leur espace depuis la page d'accueil. */
  signupOpen: boolean;
  user: UserDto | null;
};

export type AccessInfo = { kind: 'invite' | 'reset'; firstName: string; coachFirstName: string | null; email: string | null };

export type AccessLink = { path: string; kind: 'invite' | 'reset'; expiresInDays: number };

/* ───────── Exercices ───────── */

/** `imageUrl` : la photo du coach (vide s'il n'en a pas) ; `bankId` : son image de la banque (vide si aucune). */
export type ExerciseDto = { id: string; name: string; category: string; videoUrl: string; imageUrl: string; bankId: string; cues: string; archived: boolean };

/* ───────── Programmes ───────── */

export type ProgramStatus = 'active' | 'archived' | 'template';

export type WorkoutDto = {
  id: string;
  weekId: string;
  position: number;
  title: string;
  content: WorkoutContent;
  itemCount: number;
  /** Le client a déjà commencé ou fait cette séance. */
  logStatus: LogStatus | null;
  updatedAt: string;
};

export type WeekDto = { id: string; position: number; publishedAt: string | null; note: string; workouts: WorkoutDto[] };

export type ProgramDto = {
  id: string;
  title: string;
  status: ProgramStatus;
  clientId: string | null;
  clientName: string | null;
  /** Unité des charges du client (kg ou lb) : « 90 » tapé par le coach devient « 90 kg » ou « 90 lb ». */
  clientUnit: LoadUnit;
  startDate: string | null;
  weeks: WeekDto[];
  updatedAt: string;
};

export type ProgramSummary = {
  id: string;
  title: string;
  status: ProgramStatus;
  clientId: string | null;
  clientName: string | null;
  startDate: string | null;
  weeksCount: number;
  workoutsCount: number;
  updatedAt: string;
};

/* ───────── Tableau de bord du coach ───────── */

export type ClientStatus = 'invited' | 'active' | 'archived';

export type FlagKind = 'inactive' | 'comment' | 'log' | 'form' | 'invite' | 'harder' | 'no_program' | 'to_prepare';

export type ClientFlag = { kind: FlagKind; label: string };

export type ClientRow = {
  id: string;
  firstName: string;
  lastName: string;
  status: ClientStatus;
  goal: string;
  program: { id: string; title: string; weekPosition: number; weeksCount: number } | null;
  week: { done: number; planned: number } | null;
  lastSessionOn: string | null;
  flags: ClientFlag[];
};

export type InboxItem = {
  kind: 'log' | 'comment' | 'form';
  clientId: string;
  clientName: string;
  title: string;
  detail: string;
  at: string;
  link: string;
};

export type CoachOverview = {
  today: string;
  clients: ClientRow[];
  inbox: InboxItem[];
  totals: { active: number; invited: number; sessionsDone: number; sessionsPlanned: number };
};

export type ClientDetail = {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  status: ClientStatus;
  goal: string;
  privateNotes: string;
  createdAt: string;
  lastSeenAt: string | null;
  program: ProgramSummary | null;
  pastPrograms: ProgramSummary[];
};

/* ───────── Journaux de séance ───────── */

export type LogListItem = {
  id: string;
  workoutId: string;
  title: string;
  programTitle: string;
  weekPosition: number;
  workoutPosition: number;
  status: LogStatus;
  startedAt: string;
  finishedAt: string | null;
  durationS: number | null;
  sessionRpe: number | null;
  setsDone: number;
  setsPlanned: number;
  volumeKg: number;
  rpeDelta: number | null;
  clientNote: string;
  /** Messages de l'autre personne pas encore lus. */
  unread: number;
  coachSeen: boolean;
};

export type CommentDto = { id: string; authorName: string; mine: boolean; body: string; createdAt: string };

export type LogDetail = LogListItem & { content: WorkoutContent; data: LogData; comments: CommentDto[]; unit: LoadUnit };

/** Journal tel que le téléphone le connaît (même forme que l'envoi). */
export type ServerLog = {
  id: string;
  status: LogStatus;
  startedAt: string;
  finishedAt: string | null;
  durationS: number | null;
  sessionRpe: number | null;
  clientNote: string;
  data: LogData;
  clientUpdatedAt: number;
};

/* ───────── Charges de référence et statistiques ───────── */

export type OneRmDto = {
  id: string;
  exerciseId: string;
  exerciseName: string;
  valueKg: number;
  testLoadKg: number | null;
  testReps: number | null;
  measuredOn: string;
};

export type ExerciseStat = {
  key: string;
  exerciseId: string | null;
  name: string;
  /** Meilleur 1RM estimé de chaque semaine (lundi). */
  series: { week: string; e1rm: number }[];
  best: { loadKg: number; reps: number; e1rm: number; on: string } | null;
  sets: number;
  lastOn: string;
};

export type WeekStat = { week: string; volumeKg: number; sets: number; sessions: number };

export type ClientStats = {
  weeks: WeekStat[];
  exercises: ExerciseStat[];
  adherence: { done: number; planned: number } | null;
  avgRpe: number | null;
  totals: { sessions: number; volumeKg: number };
  weights: { on: string; kg: number }[];
  /** Unité des charges du client (les poids de corps restent en kg). */
  unit: LoadUnit;
};

/* ───────── Formulaires ───────── */

export type FormTemplateDto = {
  id: string;
  name: string;
  description: string;
  schema: FormSchema;
  autoAssign: AutoAssign;
  weeklyDay: number;
  updatedAt: string;
  /** Envois en attente de réponse / réponses reçues. */
  pending: number;
  submitted: number;
};

export type FormStatus = 'pending' | 'submitted';

export type FormAssignmentSummary = {
  id: string;
  name: string;
  status: FormStatus;
  createdAt: string;
  submittedAt: string | null;
  coachSeen: boolean;
  started: boolean;
};

export type FormAssignmentDto = FormAssignmentSummary & { schema: FormSchema; answers: Answers; message: string };

/* ───────── Espace client ───────── */

export type MyWorkout = {
  id: string;
  position: number;
  title: string;
  content: WorkoutContent;
  itemCount: number;
  log: ServerLog | null;
};

export type MyWeek = { id: string; position: number; note: string; from: string; to: string; workouts: MyWorkout[] };

export type PreviousPerf = { on: string; sets: { loadKg: number | null; reps: number; rpe: number | null; isDrop: boolean }[] };

export type MyHome = {
  today: string;
  coachFirstName: string;
  /** Unité choisie par le client pour ses charges (elles sont toujours enregistrées en kg). */
  unit: LoadUnit;
  program: { id: string; title: string; startDate: string; weeksCount: number; weeks: MyWeek[] } | null;
  /** Dernière performance par exercice (hors séances de la semaine affichée en cours). */
  previous: Record<string, PreviousPerf>;
  /** 1RM de référence par exercice : test du coach, sinon meilleure estimation récente. */
  oneRms: Record<string, number>;
  exercises: Record<string, { videoUrl: string; imageUrl: string; bankId: string; cues: string }>;
  pendingForms: FormAssignmentSummary[];
  /** Réponses du coach pas encore lues. */
  replies: { logId: string; title: string; body: string; at: string }[];
};

export type ApiError = { error: string; message: string; issues?: { path: string; message: string }[] };
