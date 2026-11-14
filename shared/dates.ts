/** Dates « jour » au format AAAA-MM-JJ, manipulées en UTC pour éviter les pièges d'heure d'été. */

export type IsoDate = string;

const DAY_MS = 86_400_000;

const toUtc = (iso: IsoDate): number => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

const fromUtc = (ms: number): IsoDate => new Date(ms).toISOString().slice(0, 10);

/** Date du jour dans le fuseau local de la machine (téléphone du client, ou TZ du serveur). */
export function todayIso(now: Date = new Date()): IsoDate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const addDays = (iso: IsoDate, days: number): IsoDate => fromUtc(toUtc(iso) + days * DAY_MS);

export const daysBetween = (from: IsoDate, to: IsoDate): number => Math.round((toUtc(to) - toUtc(from)) / DAY_MS);

/** Lundi de la semaine qui contient la date. */
export function mondayOf(iso: IsoDate): IsoDate {
  const dow = (new Date(toUtc(iso)).getUTCDay() + 6) % 7;
  return addDays(iso, -dow);
}

/** Prochain lundi (ou aujourd'hui si on est lundi). */
export function nextMonday(iso: IsoDate): IsoDate {
  const monday = mondayOf(iso);
  return monday === iso ? iso : addDays(monday, 7);
}

/** Numéro de la semaine du programme (1…n) à une date donnée, borné aux semaines existantes. */
export function weekPositionAt(startDate: IsoDate, date: IsoDate, weeksCount: number): number {
  const n = Math.floor(daysBetween(startDate, date) / 7) + 1;
  return Math.min(Math.max(n, 1), Math.max(weeksCount, 1));
}

export function weekDates(startDate: IsoDate, position: number): { from: IsoDate; to: IsoDate } {
  const from = addDays(startDate, (position - 1) * 7);
  return { from, to: addDays(from, 6) };
}

/** Clé de semaine calendaire (lundi), utilisée pour les bilans hebdomadaires : « 2026-11-09 ». */
export const weekKey = (iso: IsoDate): string => mondayOf(iso);

/** Jour de la semaine ISO : 1 = lundi … 7 = dimanche. */
export const isoWeekday = (iso: IsoDate): number => ((new Date(toUtc(iso)).getUTCDay() + 6) % 7) + 1;

const pad = (n: number) => String(n).padStart(2, '0');

/** « 09/11 » */
export function formatDayMonth(iso: IsoDate): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${pad(d)}/${pad(m)}`;
}

const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export const weekdayName = (iso: IsoDate): string => WEEKDAYS[isoWeekday(iso) - 1];

/** « vendredi 13 novembre » */
export function formatLongDate(iso: IsoDate): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${weekdayName(iso)} ${d === 1 ? '1er' : d} ${MONTHS[m - 1]}`;
}

/** « aujourd'hui », « hier », « il y a 3 jours », sinon « le 09/11 ». */
export function formatRelativeDay(iso: IsoDate, today: IsoDate = todayIso()): string {
  const diff = daysBetween(iso, today);
  if (diff <= 0) return "aujourd'hui";
  if (diff === 1) return 'hier';
  if (diff < 14) return `il y a ${diff} jours`;
  return `le ${formatDayMonth(iso)}`;
}

/** Date locale (AAAA-MM-JJ) d'un instant ISO complet. */
export const dateOfInstant = (instant: string | Date): IsoDate => todayIso(new Date(instant));
