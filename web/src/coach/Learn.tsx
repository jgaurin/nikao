import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUp, CircleHelp, Copy, Plus, Trash2, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChallengeDto, LessonDto, LessonQuiz } from '../../../shared/api.ts';
import { addDays, daysBetween, formatDayMonth, todayIso } from '../../../shared/dates.ts';
import { LESSON_ICONS } from '../../../shared/lessons.ts';
import { api, errorMessage } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { canonColor, COLOR_CHOICES, COLORS, ICONS, LessonIcon } from '../shared/LessonIcon.tsx';
import { Button, Card, Checkbox, EmptyState, ErrorNote, Field, Input, Modal, PageTitle, Pills, RareActions, Spinner, Textarea, useFeedback } from '../ui.tsx';

/** Le bouton « Nouveau » est en haut à droite, comme partout ; la liste ouvre la fenêtre. */
type Adding = { adding: boolean; onAdded: () => void };

/**
 * L'espace « Apprendre » du coach : les mini-leçons que ses clients lisent dans l'app (il part de leçons toutes
 * prêtes, les modifie, en écrit d'autres), et les défis qu'il lance (un mois sans sucre, 10 000 pas…).
 */
export function CoachLearn() {
  const [tab, setTab] = useState<'lessons' | 'challenges'>('lessons');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageTitle
        title="Apprendre"
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden="true" />
            {tab === 'lessons' ? 'Nouvelle leçon' : 'Nouveau défi'}
          </Button>
        }
      />
      <Pills
        label="Rubrique"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'lessons', label: 'Leçons' },
          { value: 'challenges', label: 'Défis' },
        ]}
      />
      {tab === 'lessons' ? <Lessons adding={adding} onAdded={() => setAdding(false)} /> : <Challenges adding={adding} onAdded={() => setAdding(false)} />}
    </>
  );
}

/* ───────── Leçons ───────── */

const lessonsKey = ['coach', 'lessons'];

function Lessons({ adding, onAdded }: Adding) {
  const qc = useQueryClient();
  const { toast, confirm } = useFeedback();
  const list = useQuery({ queryKey: lessonsKey, queryFn: () => api<LessonDto[]>('/coach/lessons') });
  const [editing, setEditing] = useState<LessonDto | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: lessonsKey });
  const order = useMutation({ mutationFn: (ids: string[]) => api('/coach/lessons-order', { method: 'PUT', body: { ids } }), onSuccess: refresh, onError: (e) => toast(errorMessage(e), 'error') });
  const duplicate = useMutation({
    mutationFn: (l: LessonDto) => api('/coach/lessons', { body: { title: `${l.title.slice(0, 72)} (copie)`, icon: l.icon, color: l.color, minutes: l.minutes, steps: l.steps, quiz: l.quiz } }),
    onSuccess: () => (toast('Leçon dupliquée.'), refresh()),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const remove = async (l: LessonDto) => {
    setEditing(null);
    if (!(await confirm({ title: `Supprimer « ${l.title} » ?`, body: 'Tes clients ne la verront plus.', confirmLabel: 'Supprimer', danger: true }))) return;
    await api(`/coach/lessons/${l.id}`, { method: 'DELETE' }).catch((e) => toast(errorMessage(e), 'error'));
    void refresh();
  };
  if (list.isPending) return <Spinner />;
  if (list.isLoadingError) return <ErrorNote error={list.error} retry={() => list.refetch()} />;
  const move = (i: number) => {
    const ids = list.data.map((l) => l.id);
    [ids[i], ids[i - 1]] = [ids[i - 1], ids[i]];
    qc.setQueryData<LessonDto[]>(lessonsKey, ids.map((id) => list.data.find((l) => l.id === id)!));
    order.mutate(ids);
  };
  return (
    <div className="flex flex-col gap-3">
      {list.data.length === 0 && <EmptyState title="Aucune leçon">Écris ta première leçon : tes clients la verront dans l'onglet Apprendre.</EmptyState>}
      <Card className="divide-y divide-line overflow-hidden">
        {list.data.map((l, i) => (
          <div key={l.id} className="flex items-center gap-3 px-3.5 py-3 transition hover:bg-soft">
            <LessonIcon icon={l.icon} color={l.color} />
            <button type="button" onClick={() => setEditing(l)} className="flex min-h-11 min-w-0 flex-1 flex-col justify-center text-left">
              <strong className="break-words leading-snug">{l.title}</strong>
              <span className="text-sm text-mute">
                {l.steps.length} étape{l.steps.length > 1 ? 's' : ''} · {l.minutes} min{l.quiz ? ' · une question' : ''}
              </span>
            </button>
            <div className="flex shrink-0">
              {/* Remonter suffit à tout ranger : une seule flèche. */}
              <IconAction label={`Remonter ${l.title}`} disabled={i === 0} onClick={() => move(i)}>
                <ArrowUp className="size-4" aria-hidden="true" />
              </IconAction>
              <IconAction label={`Dupliquer ${l.title}`} onClick={() => duplicate.mutate(l)}>
                <Copy className="size-4" aria-hidden="true" />
              </IconAction>
            </div>
          </div>
        ))}
      </Card>
      <LessonModal lesson={adding ? 'new' : editing} onDelete={(l) => void remove(l)} onClose={() => (setEditing(null), onAdded())} onSaved={() => (setEditing(null), onAdded(), void refresh())} />
    </div>
  );
}

function IconAction({ label, onClick, children, danger, disabled }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cx('flex size-11 items-center justify-center rounded-lg text-ink-2 lg:size-9 hover:bg-soft disabled:opacity-25', danger && 'hover:text-danger')}>
      {children}
    </button>
  );
}

const ICON_NAMES: Record<(typeof LESSON_ICONS)[number], string> = { gauge: 'Cadran', battery: 'Batterie', metronome: 'Rythme', crown: 'Couronne', hourglass: 'Sablier', calculator: 'Calculatrice', apple: 'Pomme', moon: 'Lune', flame: 'Flamme', heart: 'Cœur', book: 'Livre', target: 'Cible', footprints: 'Pas', droplet: 'Goutte', 'candy-off': 'Sans sucre', dumbbell: 'Haltère' };

function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div role="group" aria-label="Pictogramme" className="flex flex-wrap gap-1.5">
      {LESSON_ICONS.map((k) => {
        const Icon = ICONS[k];
        return (
          <button key={k} type="button" aria-pressed={value === k} aria-label={ICON_NAMES[k]} title={ICON_NAMES[k]} onClick={() => onChange(k)} className={cx('flex size-11 items-center justify-center rounded-xl', value === k ? 'bg-ink text-white' : 'bg-soft text-ink-2')}>
            <Icon className="size-5" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

const emptyQuiz = (): LessonQuiz => ({ question: '', options: ['', ''], answer: 0, explain: '' });

function LessonModal({ lesson, onDelete, onClose, onSaved }: { lesson: LessonDto | 'new' | null; onDelete: (l: LessonDto) => void; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState('book');
  const [color, setColor] = useState('brand');
  const [minutes, setMinutes] = useState(2);
  const [steps, setSteps] = useState<string[]>(['']);
  const [quiz, setQuiz] = useState<LessonQuiz | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (!lesson) return;
    const l = lesson === 'new' ? null : lesson;
    setTitle(l?.title ?? '');
    setIcon(l?.icon ?? 'book');
    setColor(l?.color ?? 'brand');
    setMinutes(l?.minutes ?? 2);
    setSteps(l?.steps.length ? l.steps : ['']);
    setQuiz(l?.quiz ?? null);
    setError(null);
  }, [lesson]);
  if (!lesson) return null;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = { title, icon, color, minutes, steps: steps.map((s) => s.trim()).filter(Boolean), quiz: quiz && quiz.question.trim() ? { ...quiz, options: quiz.options.map((o) => o.trim()).filter(Boolean) } : null };
      await api(lesson === 'new' ? '/coach/lessons' : `/coach/lessons/${lesson.id}`, { method: lesson === 'new' ? 'POST' : 'PUT', body });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={lesson === 'new' ? 'Nouvelle leçon' : 'Modifier la leçon'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" busy={busy} disabled={!title.trim() || !steps.some((s) => s.trim())} onClick={() => void save()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="flex items-end gap-3">
        <LessonIcon icon={icon} color={color} size="lg" />
        <div className="min-w-0 flex-1">
          <Field label="Titre">
            <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Bien dormir pour progresser" />
          </Field>
        </div>
      </div>
      <Field label="Pictogramme">
        <IconPicker value={icon} onChange={setIcon} />
      </Field>
      <div className="flex flex-wrap items-end gap-4">
        <Field label="Couleur">
          <div role="group" aria-label="Couleur" className="flex gap-1.5">
            {COLOR_CHOICES.map((c) => (
              <button key={c} type="button" aria-pressed={canonColor(color) === c} aria-label={{ brand: 'Vive', warmup: 'Pâle', ink: 'Noire' }[c]} onClick={() => setColor(c)} className={cx('size-11 rounded-full lg:size-9', COLORS[c], canonColor(color) === c && 'ring-2 ring-ink ring-offset-2')} />
            ))}
          </div>
        </Field>
        <Field label="Durée de lecture (min)">
          <Input type="number" min={1} max={30} value={minutes} onChange={(e) => setMinutes(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} className="w-24" />
        </Field>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-mute">Étapes (une page chacune)</span>
        {steps.map((s, i) => (
          <div key={i} className="flex items-start gap-2">
            <span className="mt-2.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-bold text-white">{i + 1}</span>
            <Textarea rows={3} value={s} maxLength={1500} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? e.target.value : x)))} placeholder="Une idée courte, à lire en 20 secondes." className="flex-1" />
            {steps.length > 1 && (
              <IconAction label={`Retirer l'étape ${i + 1}`} danger onClick={() => setSteps(steps.filter((_, j) => j !== i))}>
                <X className="size-4" aria-hidden="true" />
              </IconAction>
            )}
          </div>
        ))}
        {steps.length < 8 && (
          <button type="button" onClick={() => setSteps([...steps, ''])} className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm font-semibold text-ink-2 hover:bg-soft">
            <Plus className="size-4" aria-hidden="true" />
            Une étape
          </button>
        )}
      </div>
      <Checkbox checked={quiz !== null} onChange={(e) => setQuiz(e.target.checked ? emptyQuiz() : null)} label="Une petite question à la fin" hint="Le client choisit une réponse, puis voit ton explication." />
      {quiz && (
        <div className="flex flex-col gap-2.5 rounded-xl bg-soft p-3.5">
          <Field label="Question">
            <Input value={quiz.question} maxLength={200} onChange={(e) => setQuiz({ ...quiz, question: e.target.value })} placeholder="Ex. Tempo 2-0-1-0 : tu fais une pause en bas ?" />
          </Field>
          <span className="flex items-center gap-1.5 text-sm font-semibold text-ink-2">
            <CircleHelp className="size-4" aria-hidden="true" />
            Propositions : coche la bonne réponse
          </span>
          {quiz.options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
              <input type="radio" name="bonne-reponse" aria-label={`Réponse ${i + 1} : la bonne`} checked={quiz.answer === i} onChange={() => setQuiz({ ...quiz, answer: i })} className="size-5 accent-[var(--color-brand)]" />
              </label>
              <Input value={o} maxLength={80} onChange={(e) => setQuiz({ ...quiz, options: quiz.options.map((x, j) => (j === i ? e.target.value : x)) })} placeholder={`Réponse ${i + 1}`} className="flex-1" />
              {quiz.options.length > 2 && (
                <IconAction label={`Retirer la réponse ${i + 1}`} danger onClick={() => setQuiz({ ...quiz, options: quiz.options.filter((_, j) => j !== i), answer: quiz.answer >= i && quiz.answer > 0 ? quiz.answer - 1 : quiz.answer })}>
                  <X className="size-4" aria-hidden="true" />
                </IconAction>
              )}
            </div>
          ))}
          {quiz.options.length < 4 && (
            <button type="button" onClick={() => setQuiz({ ...quiz, options: [...quiz.options, ''] })} className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm font-semibold text-ink-2 hover:bg-white">
              <Plus className="size-4" aria-hidden="true" />
              Une réponse
            </button>
          )}
          <Field label="Explication (après la réponse)">
            <Input value={quiz.explain} maxLength={300} onChange={(e) => setQuiz({ ...quiz, explain: e.target.value })} placeholder="Ex. Le 2e chiffre est 0 : on enchaîne." />
          </Field>
        </div>
      )}
      {error !== null && <ErrorNote error={error} />}
      {lesson !== 'new' && (
        <RareActions>
          <Button onClick={() => onDelete(lesson)} className="hover:text-danger">
            <Trash2 className="size-4" aria-hidden="true" />
            Supprimer
          </Button>
        </RareActions>
      )}
    </Modal>
  );
}

/* ───────── Défis ───────── */

const challengesKey = ['coach', 'challenges'];

function endOfMonth(iso: string): string {
  const [y, m] = iso.split('-').map(Number);
  const next = new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1));
  return addDays(next.toISOString().slice(0, 10), -1);
}

function Challenges({ adding, onAdded }: Adding) {
  const qc = useQueryClient();
  const { toast, confirm } = useFeedback();
  const list = useQuery({ queryKey: challengesKey, queryFn: () => api<ChallengeDto[]>('/coach/challenges') });
  const [editing, setEditing] = useState<ChallengeDto | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: challengesKey });
  const today = todayIso();
  /** Le même défi, le mois prochain, sur la même durée. */
  const duplicate = useMutation({
    mutationFn: (c: ChallengeDto) => {
      const startsOn = addDays(endOfMonth(c.endsOn > today ? c.endsOn : today), 1);
      return api('/coach/challenges', { body: { title: c.title, description: c.description, icon: c.icon, startsOn, endsOn: addDays(startsOn, daysBetween(c.startsOn, c.endsOn)) } });
    },
    onSuccess: () => (toast('Défi relancé pour le mois prochain.'), refresh()),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const remove = async (c: ChallengeDto) => {
    setEditing(null);
    if (!(await confirm({ title: `Supprimer « ${c.title} » ?`, body: 'Les jours cochés par tes clients seront effacés.', confirmLabel: 'Supprimer', danger: true }))) return;
    await api(`/coach/challenges/${c.id}`, { method: 'DELETE' }).catch((e) => toast(errorMessage(e), 'error'));
    void refresh();
  };
  if (list.isPending) return <Spinner />;
  if (list.isLoadingError) return <ErrorNote error={list.error} retry={() => list.refetch()} />;
  return (
    <div className="flex flex-col gap-3">
      {list.data.length === 0 && <EmptyState title="Aucun défi">Lance un défi : un mois sans sucre, 10 000 pas par jour, 2 litres d'eau…</EmptyState>}
      <Card className="divide-y divide-line overflow-hidden">
        {[...list.data].reverse().map((c) => (
          <div key={c.id} className="flex items-center gap-3 px-3.5 py-3 transition hover:bg-soft">
            <LessonIcon icon={c.icon} color={c.endsOn < today ? 'ink' : 'warmup'} />
            <button type="button" onClick={() => setEditing(c)} className="flex min-h-11 min-w-0 flex-1 flex-col justify-center text-left">
              <strong className="break-words leading-snug">{c.title}</strong>
              <span className="text-sm text-mute">
                Du {formatDayMonth(c.startsOn)} au {formatDayMonth(c.endsOn)}
                {c.endsOn < today ? ' · terminé' : c.startsOn > today ? ' · à venir' : ' · en cours'}
              </span>
            </button>
            <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-mute">
              <Users className="size-4" aria-hidden="true" />
              {c.members}
            </span>
            <IconAction label={`Relancer ${c.title}`} onClick={() => duplicate.mutate(c)}>
              <Copy className="size-4" aria-hidden="true" />
            </IconAction>
          </div>
        ))}
      </Card>
      <ChallengeModal challenge={adding ? 'new' : editing} onDelete={(c) => void remove(c)} onClose={() => (setEditing(null), onAdded())} onSaved={() => (setEditing(null), onAdded(), void refresh())} />
    </div>
  );
}

function ChallengeModal({ challenge, onDelete, onClose, onSaved }: { challenge: ChallengeDto | 'new' | null; onDelete: (c: ChallengeDto) => void; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('target');
  const [startsOn, setStartsOn] = useState(todayIso());
  const [endsOn, setEndsOn] = useState(endOfMonth(todayIso()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (!challenge) return;
    const c = challenge === 'new' ? null : challenge;
    setTitle(c?.title ?? '');
    setDescription(c?.description ?? '');
    setIcon(c?.icon ?? 'target');
    setStartsOn(c?.startsOn ?? todayIso());
    setEndsOn(c?.endsOn ?? endOfMonth(todayIso()));
    setError(null);
  }, [challenge]);
  if (!challenge) return null;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(challenge === 'new' ? '/coach/challenges' : `/coach/challenges/${challenge.id}`, { method: challenge === 'new' ? 'POST' : 'PUT', body: { title, description, icon, startsOn, endsOn } });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={challenge === 'new' ? 'Nouveau défi' : 'Modifier le défi'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" busy={busy} disabled={!title.trim() || endsOn < startsOn} onClick={() => void save()}>
            {challenge === 'new' ? 'Lancer le défi' : 'Enregistrer'}
          </Button>
        </>
      }
    >
      <Field label="Nom du défi">
        <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Décembre sans sucre ajouté" />
      </Field>
      <Field label="Pictogramme">
        <IconPicker value={icon} onChange={setIcon} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Début">
          <Input type="date" value={startsOn} onChange={(e) => e.target.value && setStartsOn(e.target.value)} />
        </Field>
        <Field label="Fin">
          <Input type="date" value={endsOn} min={startsOn} onChange={(e) => e.target.value && setEndsOn(e.target.value)} />
        </Field>
      </div>
      <Field label="Explication (facultatif)">
        <Textarea rows={3} value={description} maxLength={400} onChange={(e) => setDescription(e.target.value)} placeholder="Ex. Pas de soda, pas de bonbons, pas de dessert sucré. Les fruits sont permis !" />
      </Field>
      {error !== null && <ErrorNote error={error} />}
      {challenge !== 'new' && (
        <RareActions>
          <Button onClick={() => onDelete(challenge)} className="hover:text-danger">
            <Trash2 className="size-4" aria-hidden="true" />
            Supprimer
          </Button>
        </RareActions>
      )}
    </Modal>
  );
}
