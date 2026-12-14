import { useQuery } from '@tanstack/react-query';
import { Search, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { MyHome } from '../../../shared/api.ts';
import { exerciseImages } from '../../../shared/bank.ts';
import { substituteRank } from '../../../shared/substitutes.ts';
import type { WorkoutLine } from '../../../shared/workout.ts';
import { loadBank, Photo } from '../shared/Media.tsx';
import { Input, Modal } from '../ui.tsx';

type Choice = { exerciseId: string; name: string };

const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Machine prise, douleur : faire un autre exercice. La bibliothèque du coach, en commençant par ce qui travaille le
 * même muscle, puis un muscle voisin. Un appui suffit, et on revient pareil à l'exercice prévu.
 */
export function SwapExercise({ planned, current, home, onPick, onClose }: { planned: WorkoutLine; current: WorkoutLine; home: MyHome; onPick: (to: Choice | null) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const bank = useQuery({ queryKey: ['bank-index'], queryFn: loadBank, staleTime: Infinity });
  const byBank = useMemo(() => new Map((bank.data ?? []).map((b) => [b.id, b])), [bank.data]);

  const list = useMemo(() => {
    const ref = planned.exerciseId ? home.exercises[planned.exerciseId] : undefined;
    const q = plain(query.trim());
    const all = Object.entries(home.exercises)
      // Sans nom : données gardées hors réseau par une version d'avant le 14/12/2026.
      .filter(([id, e]) => e.name && !e.archived && id !== current.exerciseId && id !== planned.exerciseId)
      .map(([id, e]) => {
        const entry = byBank.get(e.bankId);
        const rank = ref ? substituteRank(ref, e, byBank) : 2;
        return { id, e, rank: rank ?? 3, detail: [entry?.m ?? e.category, entry?.e !== 'autre' && entry?.e].filter(Boolean).join(' · ') };
      })
      .sort((a, b) => a.rank - b.rank || a.e.name.localeCompare(b.e.name, 'fr'));
    if (q) return all.filter((x) => plain(x.e.name).includes(q));
    // Un exercice que le coach n'a pas classé : toute sa bibliothèque.
    return all.some((x) => x.rank < 3) ? all.filter((x) => x.rank < 3) : all;
  }, [home.exercises, byBank, planned, current, query]);

  const swapped = current.name !== planned.name;
  return (
    <Modal open onClose={onClose} title="Faire à la place">
      {swapped && (
        <button type="button" onClick={() => onPick(null)} className="flex min-h-14 items-center gap-3 rounded-2xl bg-soft px-3.5 text-left font-bold">
          <Undo2 className="size-5 shrink-0" aria-hidden="true" />
          {planned.name}
        </button>
      )}
      <label className="relative flex items-center">
        <span className="sr-only">Chercher un exercice</span>
        <Search className="pointer-events-none absolute left-3 size-4 text-mute" aria-hidden="true" />
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Chercher" className="pl-9" />
      </label>
      {list.length ? (
        <ul className="flex flex-col divide-y divide-line">
          {list.map(({ id, e, detail }) => (
            <li key={id}>
              <button type="button" onClick={() => onPick({ exerciseId: id, name: e.name })} className="flex min-h-[68px] w-full items-center gap-3 py-1.5 text-left active:bg-soft">
                <span className="relative size-14 shrink-0 overflow-hidden rounded-[14px] bg-white ring-1 ring-line">
                  <Photo src={exerciseImages(e)[0]} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-bold leading-tight">{e.name}</span>
                  {detail && <span className="text-sm text-mute first-letter:uppercase">{detail}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-mute">Aucun exercice trouvé.</p>
      )}
    </Modal>
  );
}
