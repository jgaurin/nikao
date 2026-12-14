import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { nextMonday, todayIso } from '../../../shared/dates.ts';
import { api } from '../lib/api.ts';
import { cx, fullName, initials } from '../lib/format.ts';
import { Avatar, Button, Checkbox, EmptyState, ErrorNote, Field, Input, Modal, Spinner, useFeedback } from '../ui.tsx';
import { overviewQuery } from './Layout.tsx';

/**
 * Donner un programme (ou un modèle) à un ou plusieurs clients : chacun reçoit sa propre copie. On touche les clients,
 * on valide, c'est fini. La première semaine part tout de suite, sauf si le coach préfère ajuster avant.
 */
export function GiveModal({ source, onClose }: { source: { id: string; title: string; clientId?: string | null } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useFeedback();
  const overview = useQuery({ ...overviewQuery, enabled: source !== null });
  const [chosen, setChosen] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(() => nextMonday(todayIso()));
  const [publish, setPublish] = useState(true);
  useEffect(() => setChosen([]), [source?.id]);

  const give = useMutation({
    mutationFn: () => api<{ clientId: string; programId: string }[]>(`/coach/programs/${source!.id}/give`, { body: { clientIds: chosen, startDate, publish } }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['coach'] });
      const first = clients.find((c) => c.id === res[0]?.clientId);
      toast(res.length === 1 ? `« ${source!.title} » donné à ${first?.firstName}.` : `« ${source!.title} » donné à ${res.length} clients.`);
      onClose();
      // Un seul client : on ouvre sa copie, pour l'ajuster tout de suite.
      if (res.length === 1) navigate(`/coach/programmes/${res[0].programId}`);
    },
  });

  if (!source) return null;
  const clients = (overview.data?.clients ?? []).filter((c) => c.status !== 'archived');
  const toggle = (id: string) => setChosen((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const replaced = clients.filter((c) => chosen.includes(c.id) && c.program).length;

  return (
    <Modal
      open
      onClose={onClose}
      title="Donner à…"
      footer={
        <Button variant="primary" className="w-full" busy={give.isPending} disabled={!chosen.length || !startDate} onClick={() => give.mutate()}>
          <UserPlus className="size-4" aria-hidden="true" />
          {chosen.length > 1 ? `Donner à ${chosen.length} clients` : chosen.length ? `Donner à ${clients.find((c) => c.id === chosen[0])?.firstName}` : 'Choisis un client'}
        </Button>
      }
    >
      {overview.isPending ? (
        <Spinner />
      ) : overview.isLoadingError ? (
        <ErrorNote error={overview.error} retry={() => overview.refetch()} />
      ) : clients.length === 0 ? (
        <EmptyState title="Aucun client">Crée d'abord la fiche d'un client.</EmptyState>
      ) : (
        <div role="group" aria-label="Clients" className="-mx-1 flex max-h-[38dvh] flex-col gap-1.5 overflow-y-auto px-1 py-0.5">
          {clients.map((c) => {
            const on = chosen.includes(c.id);
            return (
              <button key={c.id} type="button" aria-pressed={on} onClick={() => toggle(c.id)} className={cx('flex min-h-14 items-center gap-3 rounded-xl px-3 text-left', on ? 'ring-2 ring-ink' : 'ring-1 ring-line hover:bg-soft')}>
                <Avatar text={initials(c)} size="sm" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="break-words leading-snug font-semibold">{fullName(c)}</span>
                  <span className="truncate text-sm text-mute">{c.id === source.clientId ? 'Ce programme est le sien' : (c.program?.title ?? 'Sans programme')}</span>
                </span>
                <span aria-hidden="true" className={cx('flex size-6 shrink-0 items-center justify-center rounded-full', on ? 'bg-ink text-white' : 'ring-1 ring-line-2')}>
                  {on && <Check className="size-4" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <Field label="Début">
        <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      </Field>
      <Checkbox checked={publish} onChange={(e) => setPublish(e.target.checked)} label="Envoyer la semaine 1 tout de suite" />
      {replaced > 0 && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn-dark">{replaced > 1 ? `Leurs programmes en cours passent` : 'Son programme en cours passe'} dans l'historique.</p>}
      {give.isError && <ErrorNote error={give.error} />}
    </Modal>
  );
}
