import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Play, Send, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { AnswerHistory, ClientStats, CommentDto, FormAssignmentDto, FormAssignmentSummary, FormTemplateDto, LogDetail, MediaDto } from '../../../shared/api.ts';
import { questionCount } from '../../../shared/forms.ts';
import { api } from '../lib/api.ts';
import { formatDate, formatInstant, plural } from '../lib/format.ts';
import { FormAnswers } from '../shared/FormAnswers.tsx';
import { LogView } from '../shared/LogView.tsx';
import { StatsView } from '../shared/StatsView.tsx';
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Modal, SectionTitle, Select, Spinner, Textarea, useFeedback } from '../ui.tsx';
import { clientLogsQuery, LogRow, OneRmCard, useClient, worthShowing } from './ClientPage.tsx';

export const formsQuery = { queryKey: ['coach', 'forms'], queryFn: () => api<FormTemplateDto[]>('/coach/forms') } as const;

const BackLink = ({ to, children }: { to: string; children: string }) => (
  <Link to={to} relative="path" className="-my-2 inline-flex min-h-11 items-center gap-1 self-start pr-2 text-sm font-semibold text-brand-dark hover:underline">
    <ChevronLeft className="size-4" aria-hidden="true" />
    {children}
  </Link>
);

/* ───────── Séances ───────── */

export function ClientLogs() {
  const client = useClient();
  const logs = useQuery(clientLogsQuery(client.id));
  if (logs.isPending) return <Spinner />;
  if (logs.isLoadingError) return <ErrorNote error={logs.error} retry={() => logs.refetch()} />;
  if (!logs.data.length) return <EmptyState title="Aucune séance pour l'instant">Dès que {client.firstName} terminera une séance, tu la verras ici avec le détail de ce qui était prévu et de ce qu'il a fait.</EmptyState>;
  return (
    <Card className="divide-y divide-line overflow-hidden">
      {logs.data.filter(worthShowing).map((log) => (
        <LogRow key={log.id} log={log} to={log.id} />
      ))}
    </Card>
  );
}

export function ClientLog() {
  const client = useClient();
  const { logId = '' } = useParams();
  const qc = useQueryClient();
  const key = ['coach', 'client', client.id, 'log', logId];
  const log = useQuery({ queryKey: key, queryFn: () => api<LogDetail>(`/coach/clients/${client.id}/logs/${logId}`) });

  // Ouvrir une séance la marque comme vue : le tableau de bord et la liste doivent suivre.
  const openedId = log.data?.id;
  useEffect(() => {
    if (!openedId) return;
    void qc.invalidateQueries({ queryKey: ['coach', 'overview'] });
    void qc.invalidateQueries({ queryKey: ['coach', 'client', client.id, 'logs'] });
  }, [openedId, qc, client.id]);

  const send = async (body: string) => {
    const comments = await api<CommentDto[]>(`/coach/clients/${client.id}/logs/${logId}/comments`, { body: { body } });
    qc.setQueryData<LogDetail>(key, (old) => (old ? { ...old, comments } : old));
  };

  return (
    <div className="flex flex-col gap-4">
      <BackLink to="..">Toutes les séances</BackLink>
      {log.isPending ? <Spinner /> : log.isLoadingError ? <ErrorNote error={log.error} retry={() => log.refetch()} /> : <LogView log={log.data} clientFirstName={client.firstName} onSend={send} />}
    </div>
  );
}

/* ───────── Progrès ───────── */

export function ClientProgress() {
  const client = useClient();
  const stats = useQuery({ queryKey: ['coach', 'client', client.id, 'stats'], queryFn: () => api<ClientStats>(`/coach/clients/${client.id}/stats`) });
  if (stats.isPending) return <Spinner />;
  if (stats.isLoadingError) return <ErrorNote error={stats.error} retry={() => stats.refetch()} />;
  return (
    <div className="flex flex-col gap-4">
      <OneRmCard client={client} />
      <SharedMedia clientId={client.id} firstName={client.firstName} />
      <StatsView stats={stats.data} you={false} />
    </div>
  );
}

/** Les photos et vidéos que le client a partagées (avant / après, technique). */
function SharedMedia({ clientId, firstName }: { clientId: string; firstName: string }) {
  const media = useQuery({ queryKey: ['coach', 'client', clientId, 'media'], queryFn: () => api<MediaDto[]>(`/coach/clients/${clientId}/media`) });
  const [open, setOpen] = useState<MediaDto | null>(null);
  if (!media.data?.length) return null;
  return (
    <Card className="flex flex-col gap-3 p-4">
      <SectionTitle>Photos et vidéos de {firstName}</SectionTitle>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {media.data.map((m) => (
          <button key={m.id} type="button" onClick={() => setOpen(m)} className="flex flex-col gap-1 text-left">
            <span className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-ink-2">
              {m.kind === 'photo' ? <img src={m.url} alt={m.caption} loading="lazy" className="size-full object-cover" /> : <Play className="absolute inset-0 m-auto size-8 fill-white text-white" aria-hidden="true" />}
            </span>
            <span className="truncate text-xs font-semibold">
              {formatDate(m.takenOn)}
              {m.caption ? ` · ${m.caption}` : ''}
            </span>
          </button>
        ))}
      </div>
      <Modal open={open !== null} onClose={() => setOpen(null)} title={open ? `${open.caption || (open.kind === 'photo' ? 'Photo' : 'Vidéo')} · ${formatDate(open.takenOn)}` : ''} wide>
        {open && (open.kind === 'photo' ? <img src={open.url} alt={open.caption} className="max-h-[70dvh] w-full rounded-xl object-contain" /> : <video src={open.url} controls playsInline className="max-h-[70dvh] w-full rounded-xl bg-ink" />)}
      </Modal>
    </Card>
  );
}

/* ───────── Formulaires ───────── */

const clientFormsKey = (id: string) => ['coach', 'client', id, 'forms'];

function SendFormModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const client = useClient();
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const templates = useQuery({ ...formsQuery, enabled: open });
  const [templateId, setTemplateId] = useState('');
  const [message, setMessage] = useState('');
  const chosen = templateId || templates.data?.[0]?.id || '';
  const send = useMutation({
    mutationFn: () => api(`/coach/forms/${chosen}/send`, { body: { clientIds: [client.id], message } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: clientFormsKey(client.id) });
      void qc.invalidateQueries({ queryKey: ['coach', 'forms'] });
      toast(`Formulaire envoyé à ${client.firstName}.`);
      setMessage('');
      onClose();
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Envoyer un formulaire"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" busy={send.isPending} disabled={!chosen} onClick={() => send.mutate()}>
            <Send className="size-4" aria-hidden="true" />
            Envoyer à {client.firstName}
          </Button>
        </>
      }
    >
      {templates.isPending ? (
        <Spinner />
      ) : templates.isLoadingError ? (
        <ErrorNote error={templates.error} retry={() => templates.refetch()} />
      ) : (
        <>
          <Field label="Formulaire" hint="Tu peux modifier tes formulaires dans le menu « Formulaires ».">
            <Select value={chosen} onChange={(e) => setTemplateId(e.target.value)}>
              {(templates.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({plural(questionCount(t.schema), 'question', 'questions')})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Petit mot (facultatif)">
            <Textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Ex. À remplir avant notre prochain rendez-vous." maxLength={500} />
          </Field>
          <p className="text-sm text-mute">{client.firstName} le trouvera sur l'accueil de son app. {client.status === 'invited' && "Il le verra dès qu'il aura créé son compte."}</p>
        </>
      )}
      {send.isError && <ErrorNote error={send.error} />}
    </Modal>
  );
}

export function ClientForms() {
  const client = useClient();
  const [sending, setSending] = useState(false);
  const forms = useQuery({ queryKey: clientFormsKey(client.id), queryFn: () => api<FormAssignmentSummary[]>(`/coach/clients/${client.id}/forms`) });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle>Formulaires de {client.firstName}</SectionTitle>
        <Button variant="primary" onClick={() => setSending(true)}>
          <Send className="size-4" aria-hidden="true" />
          Envoyer un formulaire
        </Button>
      </div>
      {forms.isPending ? (
        <Spinner />
      ) : forms.isLoadingError ? (
        <ErrorNote error={forms.error} retry={() => forms.refetch()} />
      ) : forms.data.length === 0 ? (
        <EmptyState title="Aucun formulaire envoyé">Envoie ton bilan initial pour connaître son objectif, sa santé et ses disponibilités, ou un bilan de la semaine pour faire le point.</EmptyState>
      ) : (
        <Card className="divide-y divide-line overflow-hidden">
          {forms.data.map((f) => (
            <Link key={f.id} to={f.id} className="flex items-center gap-3 px-4 py-3 transition hover:bg-soft sm:px-5">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="break-words leading-snug font-semibold">{f.name}</span>
                <span className="text-sm text-mute">{f.submittedAt ? `Répondu ${formatInstant(f.submittedAt)}` : `Envoyé ${formatInstant(f.createdAt)}`}</span>
              </span>
              {f.status === 'submitted' ? <Badge tone={f.coachSeen ? 'ok' : 'info'}>{f.coachSeen ? 'Reçu' : 'À lire'}</Badge> : <Badge>{f.started ? 'En cours' : 'En attente'}</Badge>}
              <ChevronRight className="size-4 shrink-0 text-mute" aria-hidden="true" />
            </Link>
          ))}
        </Card>
      )}
      <SendFormModal open={sending} onClose={() => setSending(false)} />
    </div>
  );
}

export function ClientFormAnswers() {
  const client = useClient();
  const { assignmentId = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { confirm, toast } = useFeedback();
  const form = useQuery({ queryKey: ['coach', 'form-assignment', assignmentId], queryFn: () => api<FormAssignmentDto & { history: AnswerHistory }>(`/coach/form-assignments/${assignmentId}`) });
  // Ouvrir des réponses les marque comme lues : le tableau de bord et la liste doivent suivre.
  const openedId = form.data?.id;
  useEffect(() => {
    if (!openedId) return;
    void qc.invalidateQueries({ queryKey: ['coach', 'overview'] });
    void qc.invalidateQueries({ queryKey: clientFormsKey(client.id) });
  }, [openedId, qc, client.id]);
  const remove = useMutation({
    mutationFn: () => api(`/coach/form-assignments/${assignmentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: clientFormsKey(client.id) });
      void qc.invalidateQueries({ queryKey: ['coach', 'forms'] });
      toast('Formulaire retiré.');
      navigate('..', { relative: 'path', replace: true });
    },
    onError: (err) => toast(err.message, 'error'),
  });

  const onRemove = async () => {
    const pending = form.data?.status === 'pending';
    const ok = await confirm({
      title: pending ? "Annuler l'envoi ?" : 'Supprimer ces réponses ?',
      body: pending ? `${client.firstName} ne verra plus ce formulaire.` : 'Les réponses seront effacées définitivement.',
      confirmLabel: pending ? "Annuler l'envoi" : 'Supprimer',
      danger: true,
    });
    if (ok) remove.mutate();
  };

  return (
    <div className="flex flex-col gap-4">
      <BackLink to="..">Tous ses formulaires</BackLink>
      {form.isPending ? (
        <Spinner />
      ) : form.isLoadingError ? (
        <ErrorNote error={form.error} retry={() => form.refetch()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-1">
              <SectionTitle>{form.data.name}</SectionTitle>
              <span className="text-sm text-mute">{form.data.submittedAt ? `Répondu ${formatInstant(form.data.submittedAt)}` : `Envoyé ${formatInstant(form.data.createdAt)} · pas encore de réponse`}</span>
            </div>
            <Button variant="danger" size="sm" onClick={onRemove} busy={remove.isPending}>
              <Trash2 className="size-4" aria-hidden="true" />
              {form.data.status === 'pending' ? "Annuler l'envoi" : 'Supprimer'}
            </Button>
          </div>
          {form.data.status === 'pending' && (
            <p className="rounded-xl bg-soft p-3.5 text-sm text-ink-2">
              {form.data.started ? `${client.firstName} a commencé à répondre, mais n'a pas encore envoyé. Voici son brouillon.` : `${client.firstName} n'a pas encore ouvert ce formulaire. Voici les questions qu'il verra.`}
            </p>
          )}
          <FormAnswers schema={form.data.schema} answers={form.data.answers} history={form.data.history} />
        </>
      )}
    </div>
  );
}
