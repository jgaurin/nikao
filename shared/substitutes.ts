import type { BankEntry } from './bank.ts';

/** Muscles qui travaillent ensemble : un soulevé roumain remplace mieux un deadlift qu'un tirage. */
const NEIGHBOURS: Record<string, string[]> = {
  lombaires: ['ischios', 'fessiers'],
  ischios: ['fessiers', 'lombaires'],
  fessiers: ['ischios', 'quadriceps'],
  quadriceps: ['fessiers'],
  dorsaux: ['milieu du dos'],
  'milieu du dos': ['dorsaux'],
  trapèzes: ['milieu du dos', 'épaules'],
};

type Exercise = { category: string; bankId: string };

/** Un étirement ne remplace pas un exercice de force, ni un vélo. */
const family = (entry: BankEntry | undefined, e: Exercise): string =>
  entry ? (entry.k === 'cardio' || entry.k === 'étirement' ? entry.k : 'force') : e.category === 'Cardio' ? 'cardio' : e.category === 'Mobilité' ? 'étirement' : 'force';

/**
 * À quel point `b` peut remplacer `a` : 0 = même muscle, 1 = muscle voisin, 2 = même famille dans la bibliothèque du
 * coach, null = à ne pas proposer (on peut toujours le chercher par son nom).
 */
export function substituteRank(a: Exercise, b: Exercise, bank: Map<string, BankEntry>): 0 | 1 | 2 | null {
  const [ea, eb] = [bank.get(a.bankId), bank.get(b.bankId)];
  if (family(ea, a) !== family(eb, b)) return null;
  if (ea && eb) {
    if (ea.m === eb.m) return 0;
    if (NEIGHBOURS[ea.m]?.includes(eb.m)) return 1;
  }
  return a.category && a.category === b.category ? 2 : null;
}
