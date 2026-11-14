import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { ProgramSummary } from '../../../shared/api.ts';
import { nextMonday, todayIso } from '../../../shared/dates.ts';
import { api } from '../lib/api.ts';
import { Button, ErrorNote, Field, Input, Modal, Select } from '../ui.tsx';

export const templatesQuery = { queryKey: ['coach', 'programs', 'templates'], queryFn: () => api<ProgramSummary[]>('/coach/programs?status=template') } as const;

/**
 * Nouveau programme pour un client (ou nouveau modèle si `clientId` est vide) :
 * vide, à partir d'un modèle, ou en repartant d'un ancien programme du client.
 */
export function NewProgramModal({ open, onClose, clientId, clientName, past = [], hasActive = false }: { open: boolean; onClose: () => void; clientId: string | null; clientName?: string; past?: ProgramSummary[]; hasActive?: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const templates = useQuery({ ...templatesQuery, enabled: open });
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(() => nextMonday(todayIso()));
  const [source, setSource] = useState('');
  const [weeksCount, setWeeksCount] = useState(8);
  const [workoutsPerWeek, setWorkoutsPerWeek] = useState(3);

  const sources = [...(templates.data ?? []), ...past];
  const picked = sources.find((p) => p.id === source);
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
      {clientId && hasActive && <p className="rounded-xl bg-rest-soft p-3 text-sm text-rest-dark">Le programme en cours de {clientName} passera dans son historique. Ses séances déjà faites sont conservées.</p>}
      <Field label="Point de départ">
        <Select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">Programme vide</option>
          {(templates.data ?? []).length > 0 && (
            <optgroup label="Tes modèles">
              {templates.data!.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.weeksCount} sem.)
                </option>
              ))}
            </optgroup>
          )}
          {past.length > 0 && (
            <optgroup label={`Anciens programmes de ${clientName ?? 'ce client'}`}>
              {past.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.weeksCount} sem.)
                </option>
              ))}
            </optgroup>
          )}
        </Select>
      </Field>
      <Field label="Nom du programme">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={picked?.title ?? 'Ex. Hypertrophie'} maxLength={120} />
      </Field>
      {clientId && (
        <Field label="Début de la semaine 1" hint="Les semaines s'enchaînent de 7 jours en 7 jours à partir de cette date.">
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
      {source && <p className="text-sm text-mute">Les semaines et les séances sont recopiées telles quelles. Tu pourras tout modifier, et rien n'est envoyé au client tant que tu ne le décides pas.</p>}
      {create.isError && <ErrorNote error={create.error} />}
    </Modal>
  );
}
