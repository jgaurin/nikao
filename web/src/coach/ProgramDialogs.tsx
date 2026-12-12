import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { ProgramSummary } from '../../../shared/api.ts';
import { nextMonday, todayIso } from '../../../shared/dates.ts';
import { api } from '../lib/api.ts';
import { Button, ErrorNote, Field, Input, Modal, Select } from '../ui.tsx';

/** Tous les programmes d'où partir : modèles et programmes en cours des clients. */
export const sourcesQuery = { queryKey: ['coach', 'program-targets'], queryFn: () => api<ProgramSummary[]>('/coach/program-targets') } as const;

/** Le choix d'un programme à recopier, rangé par origine. `empty` : le texte du premier choix. */
export function SourceSelect({ value, onChange, sources, past = [], clientId = null, clientName, empty }: { value: string; onChange: (id: string) => void; sources: ProgramSummary[]; past?: ProgramSummary[]; clientId?: string | null; clientName?: string; empty: string }) {
  const ready = sources.filter((p) => p.workoutsCount > 0);
  const groups: [string, ProgramSummary[], (p: ProgramSummary) => string][] = [
    ['Tes modèles', ready.filter((p) => p.status === 'template'), (p) => p.title],
    [`Programmes de ${clientName ?? 'ce client'}`, past, (p) => p.title],
    ['Programmes de tes clients', ready.filter((p) => p.status !== 'template' && p.clientId !== clientId), (p) => `${p.clientName} · ${p.title}`],
  ];
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {groups
        .filter(([, list]) => list.length > 0)
        .map(([label, list, text]) => (
          <optgroup key={label} label={label}>
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {text(p)} ({p.weeksCount} sem.)
              </option>
            ))}
          </optgroup>
        ))}
    </Select>
  );
}

export const templatesQuery = { queryKey: ['coach', 'programs', 'templates'], queryFn: () => api<ProgramSummary[]>('/coach/programs?status=template') } as const;

/**
 * Nouveau programme pour un client (ou nouveau modèle si `clientId` est vide) :
 * vide, à partir d'un modèle, ou en repartant d'un ancien programme du client.
 */
export function NewProgramModal({ open, onClose, clientId, clientName, past = [], hasActive = false }: { open: boolean; onClose: () => void; clientId: string | null; clientName?: string; past?: ProgramSummary[]; hasActive?: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const all = useQuery({ ...sourcesQuery, enabled: open });
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(() => nextMonday(todayIso()));
  const [source, setSource] = useState('');
  const [weeksCount, setWeeksCount] = useState(8);
  const [workoutsPerWeek, setWorkoutsPerWeek] = useState(3);

  const picked = [...(all.data ?? []), ...past].find((p) => p.id === source);
  const create = useMutation({
    mutationFn: () =>
      api<{ id: string }>('/coach/programs', {
        body: { clientId, title: title.trim() || picked?.title || '', startDate: clientId ? startDate : null, weeksCount, workoutsPerWeek, sourceProgramId: source || null },
      }),
    onSuccess: ({ id }) => {
      void qc.invalidateQueries({ queryKey: ['coach'] });
      onClose();
      navigate(`/coach/programmes/${id}`);
    },
  });
  const ready = (title.trim() || picked) && (!clientId || startDate);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={clientId ? 'Nouveau programme' : 'Nouveau modèle'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" busy={create.isPending} disabled={!ready} onClick={() => create.mutate()}>
            Créer
          </Button>
        </>
      }
    >
      {clientId && hasActive && <p className="rounded-xl bg-rest-soft p-3 text-sm text-rest-dark">Le programme en cours de {clientName} passe dans son historique.</p>}
      <Field label="Point de départ">
        <SourceSelect value={source} onChange={setSource} sources={all.data ?? []} past={past} clientId={clientId} clientName={clientName} empty="Programme vide" />
      </Field>
      <Field label="Nom du programme">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={picked?.title ?? 'Ex. Hypertrophie'} maxLength={120} />
      </Field>
      {clientId && (
        <Field label="Début de la semaine 1">
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
      )}
      {!source && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Nombre de semaines">
            <Input type="number" inputMode="numeric" min={1} max={52} value={weeksCount} onChange={(e) => setWeeksCount(Math.min(52, Math.max(1, Number(e.target.value) || 1)))} />
          </Field>
          <Field label="Séances par semaine">
            <Input type="number" inputMode="numeric" min={1} max={14} value={workoutsPerWeek} onChange={(e) => setWorkoutsPerWeek(Math.min(14, Math.max(1, Number(e.target.value) || 1)))} />
          </Field>
        </div>
      )}
      {create.isError && <ErrorNote error={create.error} />}
    </Modal>
  );
}
