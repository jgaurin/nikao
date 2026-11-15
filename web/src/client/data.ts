import { useQuery } from '@tanstack/react-query';
import type { MyHome, MyWeek, MyWorkout } from '../../../shared/api.ts';
import { todayIso, weekPositionAt } from '../../../shared/dates.ts';
import { workoutContentSchema } from '../../../shared/workout.ts';
import { api } from '../lib/api.ts';
import { readLocal, type LocalLog } from '../lib/logStore.ts';

/**
 * L'accueil peut venir du cache hors-ligne du téléphone, enregistré par une version plus ancienne de l'app :
 * les séances sont relues (et converties si besoin) pour toujours avoir la forme actuelle (blocs, séries détaillées).
 */
async function fetchHome(): Promise<MyHome> {
  const home = await api<MyHome>('/me/home');
  for (const week of home.program?.weeks ?? []) for (const w of week.workouts) w.content = workoutContentSchema.parse(w.content);
  home.unit ??= 'kg';
  return home;
}

export const homeQuery = { queryKey: ['me', 'home'], queryFn: fetchHome, staleTime: 15_000 } as const;

export const useHome = () => useQuery(homeQuery);

export function findWorkout(home: MyHome | undefined, workoutId: string): { week: MyWeek; workout: MyWorkout } | null {
  for (const week of home?.program?.weeks ?? []) {
    const workout = week.workouts.find((w) => w.id === workoutId);
    if (workout) return { week, workout };
  }
  return null;
}

export type SessionState = 'empty' | 'todo' | 'in_progress' | 'done';

export const sessionState = (workout: MyWorkout, local: LocalLog | null): SessionState => {
  const status = local?.status ?? workout.log?.status;
  if (status === 'done') return 'done';
  if (status === 'in_progress') return 'in_progress';
  return workout.itemCount > 0 ? 'todo' : 'empty';
};

/** Semaine à montrer par défaut : celle du calendrier si elle est envoyée, sinon la dernière envoyée avant elle. */
export function defaultWeek(home: MyHome): MyWeek | null {
  const program = home.program;
  if (!program?.weeks.length) return null;
  const current = weekPositionAt(program.startDate, todayIso(), program.weeksCount);
  const upTo = program.weeks.filter((w) => w.position <= current);
  return upTo[upTo.length - 1] ?? program.weeks[0];
}

/**
 * Les séances d'une semaine se font dans l'ordre. Renvoie la séance précédente encore à faire
 * (préparée, pas terminée) avant celle-ci, ou null si la voie est libre.
 */
export function earlierToDo(week: MyWeek, workoutId: string): MyWorkout | null {
  for (const w of [...week.workouts].sort((a, b) => a.position - b.position)) {
    if (w.id === workoutId) return null;
    if (w.itemCount > 0 && sessionState(w, readLocal(w.id)) !== 'done') return w;
  }
  return null;
}

export const sessionName = (workout: Pick<MyWorkout, 'position' | 'title'>): string => (workout.title ? `Séance ${workout.position} · ${workout.title}` : `Séance ${workout.position}`);
