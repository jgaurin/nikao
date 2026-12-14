import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Check, CircleAlert, ClipboardList, Copy, Eye, LoaderCircle, Plus, Send, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { CoachOverview, FormTemplateDto } from '../../../shared/api.ts';
import { QUESTION_TYPES, QUESTION_TYPE_LABELS, allQuestions, canBeCondition, conditionValues, isChoice, questionCount, type Answers, type AutoAssign, type FormSchema, type Question, type QuestionType } from '../../../shared/forms.ts';
import { uid } from '../../../shared/workout.ts';
import { api, errorMessage } from '../lib/api.ts';
import { cx, formatInstant, fullName, plural } from '../lib/format.ts';
import { SectionFields } from '../shared/FormFields.tsx';
import { ActionMenu, Badge, Button, Card, Checkbox, EmptyState, ErrorNote, Field, Input, Modal, PageTitle, Select, Spinner, Textarea, useFeedback } from '../ui.tsx';
import { formsQuery } from './ClientTabs.tsx';
import { overviewQuery } from './Layout.tsx';

const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

const autoLabel = (t: Pick<FormTemplateDto, 'autoAssign' | 'weeklyDay'>): string | null =>
  t.autoAssign === 'on_join' ? 'Envoyé à chaque nouveau client' : t.autoAssign === 'weekly' ? `Envoyé chaque ${WEEKDAYS[t.weeklyDay - 1]}` : null;

/** Où le client trouve un formulaire : à dire clairement, au coach comme dans l'aide. */
const WHERE_CLIENT_SEES_IT = "Ton client le trouve en haut de son accueil, dans l'app, la prochaine fois qu'il l'ouvre. Il n'y a pas encore d'e-mail ni de notification : pense à le prévenir.";

/* ───────── Liste des formulaires ───────── */

export function Forms() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useFeedback();
  const forms = useQuery(formsQuery);
  const create = useMutation({
    mutationFn: (body: { defaults?: boolean; sourceId?: string }) => api<{ id: string }>('/coach/forms', { body }),
    onSuccess: async ({ id }, body) => {
      await qc.invalidateQueries({ queryKey: formsQuery.queryKey });
      if (body.defaults) toast('Les trois formulaires de départ ont été ajoutés.');
      else if (body.sourceId) toast('Copie créée.');
      else navigate(`/coach/formulaires/${id}`);
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  return (
    <>
      <PageTitle
        title="Formulaires"
        subtitle="Tes questionnaires à envoyer à tes clients."
        actions={
          <Button variant="primary" busy={create.isPending} onClick={() => create.mutate({})}>
            <Plus className="size-4" aria-hidden="true" />
            <span>
              Nouveau<span className="max-sm:sr-only"> formulaire</span>
            </span>
          </Button>
        }
      />
      {forms.isPending ? (
        <Spinner />
      ) : forms.isLoadingError ? (
        <ErrorNote error={forms.error} retry={() => forms.refetch()} />
      ) : forms.data.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="size-5" aria-hidden="true" />}
          title="Aucun formulaire"
          action={
            <Button variant="primary" onClick={() => create.mutate({ defaults: true })}>
              Remettre les formulaires de départ
            </Button>
          }
        >
          Crée le tien, ou repars des trois formulaires fournis : bilan initial, bilan de la semaine, bilan de fin de programme.
        </EmptyState>
      ) : (
        <>
          <Card className="divide-y divide-line overflow-hidden">
            {forms.data.map((f) => {
              const auto = autoLabel(f);
              return (
                <div key={f.id} className="flex items-center gap-2 pr-3 transition hover:bg-soft sm:pr-4">
                  <Link to={`/coach/formulaires/${f.id}`} className="flex min-w-0 flex-1 flex-col gap-1 py-4 pl-4 sm:pl-5">
                    <span className="break-words leading-snug text-lg font-semibold">{f.name}</span>
                    <span className="text-sm text-mute">
                      {plural(questionCount(f.schema), 'question', 'questions')}{auto ? ` · ${auto.toLowerCase()}` : ''}
                    </span>
                  </Link>
                  {f.pending > 0 && <Badge tone="warn" className="max-sm:hidden">{f.pending} en attente</Badge>}
                  {f.submitted > 0 && <Badge tone="ok" className="max-sm:hidden">{f.submitted} reçu{f.submitted > 1 ? 's' : ''}</Badge>}
                  <Button size="sm" onClick={() => create.mutate({ sourceId: f.id })} className="shrink-0">
                    <Copy className="size-4" aria-hidden="true" />
                    <span className="max-sm:sr-only">Dupliquer</span>
                  </Button>
                </div>
              );
            })}
          </Card>
        </>
      )}
    </>
  );
}

/* ───────── Éditeur ───────── */

type Draft = { name: string; description: string; schema: FormSchema; autoAssign: AutoAssign; weeklyDay: number };

const toDraft = (t: FormTemplateDto): Draft => ({ name: t.name, description: t.description, schema: t.schema, autoAssign: t.autoAssign, weeklyDay: t.weeklyDay });

const newQuestion = (type: QuestionType): Question => ({ id: uid(), label: '', help: '', type, required: false, options: isChoice(type) ? ['', ''] : [], unit: '', showIf: null, maps: null });

/** Petit bouton à icône, avec son nom en infobulle et pour les lecteurs d'écran. */
function IconButton({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cx('flex size-11 items-center justify-center rounded-lg text-ink lg:size-9-2 hover:bg-soft disabled:opacity-30', danger && 'hover:text-danger')}>
      {children}
    </button>
  );
}

/** Une question : une ligne lisible quand elle est fermée, ses réglages quand on l'ouvre. */
function QuestionEditor({ q, number, isFirst, isLast, conditions, open, onToggle, onChange, onMove, onDuplicate, onRemove }: {
  q: Question;
  number: number;
  isFirst: boolean;
  isLast: boolean;
  /** Questions placées avant celle-ci et pouvant servir de condition. */
  conditions: Question[];
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<Question>) => void;
  onMove: (delta: number) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const source = q.showIf ? conditions.find((c) => c.id === q.showIf!.questionId) : undefined;
  const values = source ? conditionValues(source) : [];
  const [conditional, setConditional] = useState(q.showIf !== null);

  return (
    <div className={cx('rounded-xl border bg-white', open ? 'border-ink' : 'border-line')}>
      <div className="flex items-center gap-2 pr-2">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left">
          <span className="w-6 shrink-0 text-base font-bold text-mute">{number}.</span>
          <span className="flex min-w-0 flex-col">
            <span className={cx('text-base font-semibold', !q.label && 'text-mute')}>
              {q.label || 'Question sans titre'}
              {q.required && <span className="text-brand-dark"> *</span>}
            </span>
            <span className="text-sm text-mute">
              {QUESTION_TYPE_LABELS[q.type]}
              {source ? ` · seulement si « ${source.label || 'question sans titre'} » = ${q.showIf!.equals}` : ''}
            </span>
          </span>
        </button>
        <span className="flex shrink-0 items-center">
          <IconButton label={`Monter la question ${number}`} disabled={isFirst} onClick={() => onMove(-1)}>
            <ArrowUp className="size-4" aria-hidden="true" />
          </IconButton>
          <IconButton label={`Descendre la question ${number}`} disabled={isLast} onClick={() => onMove(1)}>
            <ArrowDown className="size-4" aria-hidden="true" />
          </IconButton>
        </span>
      </div>

      {open && (
        <div className="flex flex-col gap-4 border-t border-line p-4">
          <Field label="La question">
            <Input value={q.label} onChange={(e) => onChange({ label: e.target.value })} maxLength={300} autoFocus={!q.label} placeholder="Ex. Combien d'heures dors-tu par nuit ?" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type de réponse">
              <Select value={q.type} onChange={(e) => {
                const type = e.target.value as QuestionType;
                onChange({ type, options: isChoice(type) ? (q.options.length ? q.options : ['', '']) : q.options, maps: type === q.type ? q.maps : null });
              }}>
                {QUESTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {QUESTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
            {q.type === 'number' && (
              <Field label="Unité (facultatif)">
                <Input value={q.unit} onChange={(e) => onChange({ unit: e.target.value })} maxLength={12} placeholder="kg, cm, h…" />
              </Field>
            )}
          </div>

          {isChoice(q.type) && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold text-ink-2">Réponses proposées</span>
              {q.options.map((o, i) => (
                <span key={i} className="flex items-center gap-1.5">
                  <Input value={o} onChange={(e) => onChange({ options: q.options.map((x, j) => (j === i ? e.target.value : x)) })} aria-label={`Réponse ${i + 1}`} placeholder={`Réponse ${i + 1}`} maxLength={120} />
                  <button type="button" aria-label={`Retirer la réponse ${i + 1}`} onClick={() => onChange({ options: q.options.filter((_, j) => j !== i) })} className="flex size-11 shrink-0 items-center justify-center rounded-lg text-mute hover:bg-soft hover:text-danger">
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </span>
              ))}
              {q.options.length < 30 && (
                <button type="button" onClick={() => onChange({ options: [...q.options, ''] })} className="inline-flex min-h-11 items-center gap-1.5 self-start lg:min-h-9 rounded-lg px-2 text-sm font-semibold text-ink-2 hover:bg-soft">
                  <Plus className="size-4" aria-hidden="true" />
                  Ajouter une réponse
                </button>
              )}
            </div>
          )}

          <Field label="Aide sous la question (facultatif)">
            <Input value={q.help} onChange={(e) => onChange({ help: e.target.value })} maxLength={300} placeholder="Ex. 1 = très mauvais, 5 = excellent." />
          </Field>

          <Checkbox label="Réponse obligatoire" checked={q.required} onChange={(e) => onChange({ required: e.target.checked })} />

          {conditions.length > 0 && (
            <div className="flex flex-col gap-2">
              <Checkbox
                label="Ne la poser que selon une réponse précédente"
                checked={conditional}
                onChange={(e) => {
                  setConditional(e.target.checked);
                  if (!e.target.checked) onChange({ showIf: null });
                  else onChange({ showIf: { questionId: conditions[conditions.length - 1].id, equals: conditionValues(conditions[conditions.length - 1])[0] ?? '' } });
                }}
              />
              {conditional && q.showIf && (
                <div className="flex flex-wrap items-center gap-2 pl-8 text-base">
                  <span className="text-ink-2">Si</span>
                  <Select aria-label="Question qui décide" value={q.showIf.questionId} onChange={(e) => {
                    const next = conditions.find((c) => c.id === e.target.value)!;
                    onChange({ showIf: { questionId: next.id, equals: conditionValues(next)[0] ?? '' } });
                  }} className="w-auto max-w-full">
                    {conditions.map((c) => (
                      <option key={c.id} value={c.id}>
                        « {c.label || 'question sans titre'} »
                      </option>
                    ))}
                  </Select>
                  <span className="text-ink-2">=</span>
                  <Select aria-label="Réponse attendue" value={q.showIf.equals} onChange={(e) => onChange({ showIf: { questionId: q.showIf!.questionId, equals: e.target.value } })} className="w-auto max-w-full">
                    {!values.includes(q.showIf.equals) && <option value={q.showIf.equals}>{q.showIf.equals || 'Choisir…'}</option>}
                    {values.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <Button size="sm" onClick={onDuplicate}>
              <Copy className="size-4" aria-hidden="true" />
              Dupliquer
            </Button>
            <Button size="sm" variant="danger" onClick={onRemove}>
              <Trash2 className="size-4" aria-hidden="true" />
              Supprimer
            </Button>
            <Button variant="primary" className="ml-auto" onClick={onToggle}>
              <Check className="size-4" aria-hidden="true" />
              OK
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function PreviewModal({ open, onClose, draft }: { open: boolean; onClose: () => void; draft: Draft }) {
  const [answers, setAnswers] = useState<Answers>({});
  return (
    <Modal open={open} onClose={onClose} title="Ce que voit ton client" wide footer={<Button onClick={onClose}>Fermer</Button>}>
      <p className="rounded-xl bg-soft p-3 text-sm text-ink-2">Réponds pour essayer : rien n'est enregistré.</p>
      {draft.schema.sections.map((section) => (
        <div key={section.id} className="flex flex-col gap-4 border-t border-line pt-4 first:border-0">
          <h3 className="display text-xl">{section.title || 'Sans titre'}</h3>
          <SectionFields schema={draft.schema} section={section} answers={answers} onChange={(id, value) => setAnswers((a) => ({ ...a, [id]: value }))} missing={new Set()} />
        </div>
      ))}
    </Modal>
  );
}

type Recipient = { id: string; clientId: string; clientName: string; status: 'pending' | 'submitted'; createdAt: string; submittedAt: string | null; coachSeen: boolean };

function SendTab({ form, draft, onPatch, beforeSend }: { form: FormTemplateDto; draft: Draft; onPatch: (patch: Partial<Draft>) => void; beforeSend: () => Promise<boolean> }) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const overview = useQuery(overviewQuery);
  const recipientsKey = ['coach', 'forms', form.id, 'assignments'];
  const recipients = useQuery({ queryKey: recipientsKey, queryFn: () => api<Recipient[]>(`/coach/forms/${form.id}/assignments`) });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState('');
  const clients = (overview.data as CoachOverview | undefined)?.clients.filter((c) => c.status !== 'archived') ?? [];
  const waiting = new Set((recipients.data ?? []).filter((r) => r.status === 'pending').map((r) => r.clientId));

  const send = useMutation({
    mutationFn: async () => {
      if (!(await beforeSend())) throw new Error("Le formulaire n'a pas pu être enregistré. Vérifie ta connexion puis réessaie.");
      return api<{ sent: number }>(`/coach/forms/${form.id}/send`, { body: { clientIds: [...picked], message } });
    },
    onSuccess: ({ sent }) => {
      toast(sent > 1 ? `Formulaire envoyé à ${sent} clients.` : 'Formulaire envoyé.');
      setPicked(new Set());
      setMessage('');
      void qc.invalidateQueries({ queryKey: recipientsKey });
      void qc.invalidateQueries({ queryKey: formsQuery.queryKey });
    },
  });
  const toggle = (id: string) =>
    setPicked((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <Card className="flex flex-col gap-4 p-4 sm:p-6">
        <h2 className="display text-2xl">Envoyer</h2>
        <p className="rounded-xl bg-soft p-3.5 text-base text-ink-2">{WHERE_CLIENT_SEES_IT}</p>
        {overview.isPending ? (
          <Spinner />
        ) : overview.isLoadingError ? (
          <ErrorNote error={overview.error} retry={() => overview.refetch()} />
        ) : clients.length === 0 ? (
          <p className="text-base text-mute">Tu n'as pas encore de client.</p>
        ) : (
          <>
            <fieldset className="flex flex-col">
              <legend className="mb-1 text-sm font-semibold text-ink-2">À qui ?</legend>
              {clients.map((c) => (
                <Checkbox key={c.id} className="min-h-12 items-center rounded-lg px-1.5 hover:bg-soft" checked={picked.has(c.id)} onChange={() => toggle(c.id)} label={fullName(c)} hint={waiting.has(c.id) ? 'Déjà envoyé, pas encore répondu' : c.status === 'invited' ? 'Le verra quand il aura créé son compte' : undefined} />
              ))}
              {clients.length > 3 && (
                <button type="button" onClick={() => setPicked(picked.size === clients.length ? new Set() : new Set(clients.map((c) => c.id)))} className="self-start py-1.5 text-sm font-semibold text-brand-dark hover:underline">
                  {picked.size === clients.length ? 'Tout décocher' : 'Tout cocher'}
                </button>
              )}
            </fieldset>
            <Field label="Un mot pour lui (facultatif)">
              <Textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} placeholder="Ex. À remplir avant dimanche." />
            </Field>
            {send.isError && <ErrorNote error={send.error} />}
            <Button variant="primary" size="lg" busy={send.isPending} disabled={picked.size === 0} onClick={() => send.mutate()} className="self-start">
              <Send className="size-4" aria-hidden="true" />
              {picked.size === 0 ? 'Coche au moins un client' : picked.size === 1 ? 'Envoyer à 1 client' : `Envoyer à ${picked.size} clients`}
            </Button>
          </>
        )}
      </Card>

      <Card className="flex flex-col gap-3 p-4 sm:p-6">
        <h2 className="display text-2xl">Envoi automatique</h2>
        <Select aria-label="Envoi automatique" value={draft.autoAssign} onChange={(e) => onPatch({ autoAssign: e.target.value as AutoAssign })}>
          <option value="none">Non, je l'envoie moi-même</option>
          <option value="on_join">À chaque nouveau client, dès qu'il crée son compte</option>
          <option value="weekly">Chaque semaine, à tous mes clients</option>
        </Select>
        {draft.autoAssign === 'weekly' && (
          <Field label="Le">
            <Select value={String(draft.weeklyDay)} onChange={(e) => onPatch({ weeklyDay: Number(e.target.value) })}>
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i + 1}>
                  {d}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </Card>

      {(recipients.data?.length ?? 0) > 0 && (
        <Card className="flex flex-col px-4 py-4 sm:px-6">
          <h2 className="display pb-2 text-2xl">Réponses</h2>
          <ul className="divide-y divide-line">
            {recipients.data!.slice(0, 30).map((r) => (
              <li key={r.id}>
                <Link to={`/coach/clients/${r.clientId}/formulaires/${r.id}`} className="flex items-center gap-3 py-3 hover:text-brand-dark">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="break-words leading-snug font-semibold">{r.clientName}</span>
                    <span className="text-sm text-mute">{r.submittedAt ? `a répondu ${formatInstant(r.submittedAt)}` : `envoyé ${formatInstant(r.createdAt)}`}</span>
                  </span>
                  {r.status === 'submitted' ? <Badge tone={r.coachSeen ? 'ok' : 'info'}>{r.coachSeen ? 'Lu' : 'À lire'}</Badge> : <Badge>En attente</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

export function FormEditor() {
  const { formId = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast, confirm } = useFeedback();
  const key = ['coach', 'forms', formId];
  const query = useQuery({ queryKey: key, queryFn: () => api<FormTemplateDto>(`/coach/forms/${formId}`), staleTime: Infinity });

  const [draft, setDraft] = useState<Draft | null>(null);
  const [tab, setTab] = useState<'questions' | 'send'>('questions');
  const [openId, setOpenId] = useState('');
  const [preview, setPreview] = useState(false);
  const [state, setState] = useState<'saved' | 'saving' | 'error'>('saved');
  const version = useRef(0);
  const saved = useRef(0);
  const latest = useRef<Draft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const running = useRef<Promise<void> | null>(null);

  useEffect(() => {
    if (query.data && !latest.current) {
      latest.current = toDraft(query.data);
      setDraft(latest.current);
    }
  }, [query.data]);

  const save = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    if (running.current) await running.current;
    const body = latest.current;
    if (!body || version.current === saved.current) return true;
    const sent = version.current;
    setState('saving');
    const run = api(`/coach/forms/${formId}`, { method: 'PUT', body: { ...body, name: body.name.trim() || 'Formulaire sans nom' } })
      .then(() => {
        saved.current = sent;
        setState(version.current === sent ? 'saved' : 'saving');
      })
      .catch(() => setState('error'));
    running.current = run;
    await run;
    running.current = null;
    if (saved.current === sent && version.current !== sent) return save();
    return saved.current === version.current;
  }, [formId]);

  const patch = useCallback(
    (change: Partial<Draft>) => {
      if (!latest.current) return;
      latest.current = { ...latest.current, ...change };
      version.current++;
      setDraft(latest.current);
      setState('saving');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), 800);
    },
    [save],
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => version.current !== saved.current && e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      void save().then(() => {
        void qc.invalidateQueries({ queryKey: formsQuery.queryKey });
        qc.removeQueries({ queryKey: key, exact: true });
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formId]);

  const all = useMemo(() => (draft ? allQuestions(draft.schema) : []), [draft]);

  if (query.isPending || (!draft && !query.isLoadingError)) return <Spinner />;
  if (query.isLoadingError || !draft || !query.data) return <ErrorNote error={query.error ?? new Error('Formulaire introuvable.')} retry={() => query.refetch()} />;

  const sections = draft.schema.sections;
  const setSchema = (fn: (schema: FormSchema) => void) => {
    const schema = structuredClone(draft.schema);
    fn(schema);
    patch({ schema });
  };
  const addQuestion = (si: number, type: QuestionType) => {
    const q = newQuestion(type);
    setSchema((s) => void s.sections[si].questions.push(q));
    setOpenId(q.id);
  };
  const removeQuestion = (si: number, id: string) =>
    setSchema((s) => {
      s.sections[si].questions = s.sections[si].questions.filter((q) => q.id !== id);
      // Les questions qui dépendaient de celle-ci redeviennent toujours visibles.
      for (const sec of s.sections) for (const q of sec.questions) if (q.showIf?.questionId === id) q.showIf = null;
    });
  const removeSection = async (si: number) => {
    const section = sections[si];
    if (section.questions.length) {
      const ok = await confirm({ title: `Supprimer « ${section.title || 'cette partie'} » ?`, body: section.questions.length > 1 ? `Ses ${section.questions.length} questions seront supprimées.` : 'Ce qu\'elle contient sera supprimé.', confirmLabel: 'Supprimer', danger: true });
      if (!ok) return;
    }
    const ids = new Set(section.questions.map((q) => q.id));
    setSchema((s) => {
      s.sections.splice(si, 1);
      for (const sec of s.sections) for (const q of sec.questions) if (q.showIf && ids.has(q.showIf.questionId)) q.showIf = null;
    });
  };
  const removeForm = async () => {
    const ok = await confirm({ title: `Supprimer « ${draft.name} » ?`, body: 'Les formulaires déjà envoyés à tes clients, et leurs réponses, sont conservés.', confirmLabel: 'Supprimer', danger: true });
    if (!ok) return;
    try {
      await api(`/coach/forms/${formId}`, { method: 'DELETE' });
      clearTimeout(timer.current);
      saved.current = version.current; // plus rien à enregistrer en quittant la page
      await qc.invalidateQueries({ queryKey: formsQuery.queryKey, exact: true });
      toast('Formulaire supprimé.');
      navigate('/coach/formulaires', { replace: true });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  const moveSection = (si: number, delta: number) => setSchema((s) => void s.sections.splice(si + delta, 0, ...s.sections.splice(si, 1)));

  const answers = (query.data.pending ?? 0) + (query.data.submitted ?? 0);
  let counter = 0;

  return (
    <>
      <nav aria-label="Fil d'Ariane" className="text-sm">
        <Link to="/coach/formulaires" className="font-medium text-brand-dark hover:underline">
          ← Formulaires
        </Link>
      </nav>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Nom du formulaire</span>
          <input value={draft.name} onChange={(e) => patch({ name: e.target.value })} maxLength={120} placeholder="Nom du formulaire" className="display -ml-1 min-h-11 w-full max-w-2xl rounded-lg border border-transparent bg-transparent px-1 text-3xl hover:border-line-2 focus:border-ink focus:bg-white focus:outline-none sm:text-4xl" />
        </label>
        <div className="flex items-center gap-2.5 pt-2">
          {state === 'error' ? (
            <button type="button" onClick={() => void save()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-danger-soft px-3 text-sm font-semibold text-danger">
              <CircleAlert className="size-4" aria-hidden="true" />
              Non enregistré · Réessayer
            </button>
          ) : (
            <span role="status" className="inline-flex items-center gap-1.5 text-sm font-medium text-mute">
              {state === 'saving' ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4 text-ok" aria-hidden="true" />}
              <span className="max-sm:sr-only">{state === 'saving' ? 'Enregistrement…' : 'Enregistré'}</span>
            </span>
          )}
          <Button onClick={() => setPreview(true)}>
            <Eye className="size-4" aria-hidden="true" />
            Aperçu
          </Button>
          <Button onClick={() => void removeForm()} aria-label="Supprimer ce formulaire" title="Supprimer ce formulaire" className="w-11 shrink-0 px-0 hover:text-danger">
            <Trash2 className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div role="tablist" aria-label="Formulaire" className="flex gap-2 border-b border-line">
        {(
          [
            ['questions', `Questions (${all.length})`],
            ['send', answers ? `Envoi et réponses (${answers})` : 'Envoi'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cx('-mb-px min-h-12 border-b-[3px] px-3 text-base font-bold transition', tab === id ? 'border-brand text-ink' : 'border-transparent text-mute hover:text-ink')}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'send' ? (
        <SendTab form={query.data} draft={draft} onPatch={patch} beforeSend={save} />
      ) : (
        <div className="flex max-w-3xl flex-col gap-8">
          {sections.map((section, si) => (
            <section key={section.id} aria-label={section.title || `Partie ${si + 1}`} className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <label className="min-w-0 flex-1">
                  <span className="sr-only">Titre de la partie {si + 1}</span>
                  <input value={section.title} onChange={(e) => setSchema((s) => void (s.sections[si].title = e.target.value))} maxLength={120} placeholder={`Partie ${si + 1} : donne-lui un titre`} className="display -ml-1 h-11 w-full rounded-lg border border-transparent bg-transparent px-1 text-xl placeholder:text-mute hover:border-line-2 focus:border-ink focus:bg-white focus:outline-none" />
                </label>
                <span className="flex shrink-0 items-center">
                  <IconButton label={`Monter la partie ${si + 1}`} disabled={si === 0} onClick={() => moveSection(si, -1)}>
                    <ArrowUp className="size-4" aria-hidden="true" />
                  </IconButton>
                  <IconButton label={`Descendre la partie ${si + 1}`} disabled={si === sections.length - 1} onClick={() => moveSection(si, 1)}>
                    <ArrowDown className="size-4" aria-hidden="true" />
                  </IconButton>
                  {sections.length > 1 && (
                    <IconButton label={`Supprimer la partie ${si + 1}`} danger onClick={() => void removeSection(si)}>
                      <Trash2 className="size-4" aria-hidden="true" />
                    </IconButton>
                  )}
                </span>
              </div>

              {section.questions.map((q, qi) => {
                counter++;
                const first = all.findIndex((x) => x.id === q.id);
                return (
                  <QuestionEditor
                    key={q.id}
                    q={q}
                    number={counter}
                    isFirst={qi === 0}
                    isLast={qi === section.questions.length - 1}
                    conditions={all.slice(0, first).filter(canBeCondition)}
                    open={openId === q.id}
                    onToggle={() => setOpenId(openId === q.id ? '' : q.id)}
                    onChange={(change) => setSchema((s) => void Object.assign(s.sections[si].questions[qi], change))}
                    onMove={(delta) => setSchema((s) => void s.sections[si].questions.splice(qi + delta, 0, ...s.sections[si].questions.splice(qi, 1)))}
                    onDuplicate={() => {
                      const copy = { ...structuredClone(q), id: uid(), label: q.label ? `${q.label} (copie)` : '', maps: null };
                      setSchema((s) => void s.sections[si].questions.splice(qi + 1, 0, copy));
                      setOpenId(copy.id);
                    }}
                    onRemove={() => removeQuestion(si, q.id)}
                  />
                );
              })}

              <ActionMenu
                className="self-start"
                trigger={
                  <>
                    <Plus className="size-4" aria-hidden="true" />
                    Question
                  </>
                }
                actions={QUESTION_TYPES.map((t) => ({ label: QUESTION_TYPE_LABELS[t], onClick: () => addQuestion(si, t) }))}
              />
            </section>
          ))}

          {sections.length < 20 && (
            <button type="button" onClick={() => setSchema((s) => void s.sections.push({ id: uid(), title: '', questions: [] }))} className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-base font-semibold text-ink-2 hover:bg-soft">
              <Plus className="size-4" aria-hidden="true" />
              Ajouter une partie
            </button>
          )}
          <p className="text-sm text-mute">Tes modifications valent pour les prochains envois ; ce qui est déjà envoyé ne change pas.</p>
        </div>
      )}

      <PreviewModal open={preview} onClose={() => setPreview(false)} draft={draft} />
    </>
  );
}
