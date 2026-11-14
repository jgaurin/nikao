import { dateOfInstant, formatDayMonth, formatRelativeDay, todayIso } from '../../../shared/dates.ts';

export const fullName = (p: { firstName: string; lastName: string }): string => `${p.firstName} ${p.lastName}`.trim();

export const initials = (p: { firstName: string; lastName: string }): string => `${p.firstName[0] ?? ''}${p.lastName[0] ?? ''}`.toUpperCase() || '?';

const TIME = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** « aujourd'hui à 18:02 », « hier », « il y a 3 jours », « le 09/11 ». */
export function formatInstant(instant: string): string {
  const day = dateOfInstant(instant);
  const relative = formatRelativeDay(day);
  return day === todayIso() ? `${relative} à ${TIME.format(new Date(instant))}` : relative;
}

export const formatDate = (iso: string): string => {
  const [y] = iso.split('-');
  return `${formatDayMonth(iso)}/${y}`;
};

/** 21600 → « 21,6 t » ; 850 → « 850 kg ». */
export function formatVolume(kg: number): string {
  if (kg >= 1000) return `${String(Math.round(kg / 100) / 10).replace('.', ',')} t`;
  return `${Math.round(kg)} kg`;
}

export const plural = (n: number, one: string, many: string): string => `${n} ${n > 1 ? many : one}`;

export const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');
