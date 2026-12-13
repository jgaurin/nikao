import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, Calculator, Check, ChevronDown, ChevronRight, Download, Equal, LogOut, Smartphone, Trash2, Trophy, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { ClientStats, CommentDto, FormAssignmentDto, HistoryItem, LogDetail, LogListItem, RecordDto } from '../../../shared/api.ts';
import { dateOfInstant, formatDayMonth, formatLongDate, formatRelativeDay, todayIso } from '../../../shared/dates.ts';
import { missingRequired, type Answer, type Answers } from '../../../shared/forms.ts';
import { RPE_HINTS } from '../../../shared/log.ts';
import { estimate1Rm, formatKg, formatLoad, formatMinutes, formatNumber, toUnit, type LoadUnit } from '../../../shared/parse.ts';
import { api, errorMessage } from '../lib/api.ts';
import { useAuth, useUser } from '../lib/auth.tsx';
import { cx, formatDate, plural } from '../lib/format.ts';
import { FormAnswers } from '../shared/FormAnswers.tsx';
import { SectionFields, visibleInSection } from '../shared/FormFields.tsx';
import { LogView } from '../shared/LogView.tsx';
import { ColumnChart, LineChart } from '../shared/charts.tsx';
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Input, Modal, Pills, Progress as ProgressBar, SectionTitle, Spinner, useFeedback } from '../ui.tsx';
import { homeQuery, useHome } from './data.ts';
import { Challenges, MediaLibrary } from './Extras.tsx';
import { ScreenHeader } from './Home.tsx';

/* ───────── Une séance faite (historique) ───────── */

export function MyLog() {
  const { logId = '' } = useParams();
  return (
    <>
      <ScreenHeader title="Séance" back="/progres?onglet=seances" />
      <main className="px-4">
        <LogPanel logId={logId} />
      </main>
    </>
  );
}

/** Ce que le client a fait (prévu / réalisé) et ses messages avec le coach. */
export function LogPanel({ logId, hideTitle }: { logId: string; hideTitle?: boolean }) {
  const qc = useQueryClient();
  const home = useHome();
  const key = ['me', 'log', logId];
  const log = useQuery({ queryKey: key, queryFn: () => api<LogDetail>(`/me/logs/${logId}`) });

  // Ouvrir la séance marque les réponses du coach comme lues : l'accueil doit suivre.
  const openedId = log.data?.id;
  useEffect(() => {
    if (!openedId) return;
    void qc.invalidateQueries({ queryKey: homeQuery.queryKey });
    void qc.invalidateQueries({ queryKey: ['me', 'logs'] });
  }, [openedId, qc]);

  const send = async (body: string) => {
    const comments = await api<CommentDto[]>(`/me/logs/${logId}/comments`, { body: { body } });
    qc.setQueryData<LogDetail>(key, (old) => (old ? { ...old, comments } : old));
  };

  if (log.isPending) return <Spinner />;
  if (log.isError) return <ErrorNote error={log.error} retry={() => log.refetch()} />;
  return <LogView log={log.data} clientFirstName={null} coachFirstName={home.data?.coachFirstName} onSend={send} hideTitle={hideTitle} />;
}

/* ───────── Progrès ───────── */

function WeightForm({ weights }: { weights: ClientStats['weights'] }) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const [kg, setKg] = useState('');
  const [on, setOn] = useState(todayIso());
  const value = Number(kg.replace(',', '.'));
  const refresh = () => qc.invalidateQueries({ queryKey: ['me', 'stats'] });
  const add = useMutation({
    mutationFn: () => api('/me/weights', { method: 'PUT', body: { on, kg: value } }),
    onSuccess: () => {
      setKg('');
      void refresh();
      toast('Pesée enregistrée.');
    },
  });
  const remove = useMutation({ mutationFn: (day: string) => api(`/me/weights/${day}`, { method: 'DELETE' }), onSuccess: refresh, onError: (err) => toast(errorMessage(err), 'error') });
  const recent = [...weights].reverse().slice(0, 4);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-[1fr_1.3fr_auto] items-end gap-2">
        <Field label="kg">
          <Input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="76,5" />
        </Field>
        <Field label="Date">
          <Input type="date" value={on} max={todayIso()} onChange={(e) => setOn(e.target.value)} />
        </Field>
        <Button variant="dark" busy={add.isPending} disabled={!(value >= 20 && value <= 400) || !on} onClick={() => add.mutate()}>
          Ajouter
        </Button>
      </div>
      {add.isError && <ErrorNote error={add.error} />}
      {recent.length > 0 && (
        <ul className="flex flex-col divide-y divide-line text-sm">
          {recent.map((w) => (
            <li key={w.on} className="flex items-center justify-between gap-2 py-1.5">
              <span className="text-mute">{formatDate(w.on)}</span>
              <span className="flex items-center gap-1 font-semibold tabular-nums">
                {formatKg(w.kg)}
                <button type="button" aria-label={`Supprimer la pesée du ${formatDate(w.on)}`} onClick={() => remove.mutate(w.on)} className="-mr-2 flex size-11 items-center justify-center rounded-lg text-mute hover:text-danger">
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const statsQuery = { queryKey: ['me', 'stats'], queryFn: () => api<ClientStats>('/me/stats') } as const;

type ProgressTab = 'records' | 'seances' | 'corps' | 'defis';

const TREND: Record<HistoryItem['exercises'][number]['trend'], { icon: typeof ArrowUpRight; cls: string; label: string }> = {
  up: { icon: ArrowUpRight, cls: 'text-ok', label: 'en progrès' },
  same: { icon: Equal, cls: 'text-mute', label: 'comme la dernière fois' },
  down: { icon: ArrowDownRight, cls: 'text-brand-dark', label: 'en dessous de la dernière fois' },
  new: { icon: Equal, cls: 'text-ink-2', label: 'première fois' },
};

function delta(e: HistoryItem['exercises'][number], unit: LoadUnit): string {
  if (e.trend === 'new' || e.trend === 'same') return '';
  if (e.deltaKg) return ` (${e.deltaKg > 0 ? '+' : '−'}${formatNumber(Math.abs(toUnit(e.deltaKg, unit)))})`;
  if (e.deltaReps) return ` (${e.deltaReps > 0 ? '+' : '−'}${Math.abs(e.deltaReps)} rép.)`;
  return '';
}

function Records({ unit }: { unit: LoadUnit }) {
  const records = useQuery({ queryKey: ['me', 'records'], queryFn: () => api<RecordDto[]>('/me/records') });
  const stats = useQuery(statsQuery);
  const [open, setOpen] = useState<string | null>(null);
  if (records.isPending) return <Spinner />;
  if (records.isError) return <ErrorNote error={records.error} retry={() => records.refetch()} />;
  if (!records.data.length) return <EmptyState title="Pas encore de record">Ils arrivent dès tes premières séries avec une charge.</EmptyState>;
  return (
    <Card className="flex flex-col divide-y divide-line overflow-hidden">
      {records.data.map((r) => {
        const series = stats.data?.exercises.find((e) => e.key === r.key)?.series ?? [];
        const expanded = open === r.key;
        return (
          <div key={r.key} className="flex flex-col">
            <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : r.key)} className="flex min-h-16 items-center gap-3 px-3.5 py-2.5 text-left">
              <span className={cx('flex size-10 shrink-0 items-center justify-center rounded-xl', r.kind === 'real' ? 'bg-brand-soft text-brand-dark' : 'bg-soft text-ink-2')}>
                <Trophy className="size-5" aria-hidden="true" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <strong className="break-words leading-snug">{r.name}</strong>
                <span className="text-[13px] text-mute">
                  {r.kind === 'real' ? `le ${formatDayMonth(r.on)}` : `${formatLoad(r.loadKg, unit)} × ${r.reps}`}
                  {r.isNew && <span className="ml-1.5 rounded bg-brand-soft px-1.5 py-0.5 text-[12px] font-bold text-brand-dark">nouveau</span>}
                </span>
              </span>
              <span className="display shrink-0 text-[24px]" aria-label={`${formatLoad(r.valueKg, unit)}${r.kind === 'estimated' ? ', estimé' : ''}`}>
                {r.kind === 'estimated' ? '≈ ' : ''}
                {formatLoad(r.valueKg, unit)}
              </span>
              <ChevronDown className={cx('size-5 shrink-0 text-mute transition', expanded && 'rotate-180')} aria-hidden="true" />
            </button>
            {expanded && (
              <div className="px-3.5 pb-3.5">
                {stats.isPending ? (
                  <Spinner />
                ) : series.length > 1 ? (
                  <LineChart title={`Max estimé, ${r.name}, par semaine`} unit={unit} columns={['Semaine du', 'Max estimé']} points={series.map((p) => ({ label: formatDayMonth(p.week), value: toUnit(p.e1rm, unit), detail: `Semaine du ${formatDayMonth(p.week)}` }))} />
                ) : (
                  <p className="text-[14px] text-mute">La courbe arrive à ta prochaine séance.</p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </Card>
  );
}

/** Le poids total soulevé chaque semaine, au-dessus des séances. */
function VolumeCard() {
  const stats = useQuery(statsQuery);
  if (!stats.data || stats.data.totals.sessions === 0) return null;
  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-bold">Tonnes par semaine</h2>
        <span className="text-[13px] font-semibold text-mute">{plural(stats.data.totals.sessions, 'séance', 'séances')}</span>
      </div>
      <ColumnChart title="Volume soulevé par semaine, en tonnes" unit="t" columns={['Semaine du', 'Volume']} points={stats.data.weeks.map((w) => ({ label: formatDayMonth(w.week), value: Math.round(w.volumeKg / 100) / 10, detail: `Semaine du ${formatDayMonth(w.week)} · ${w.sessions} séance${w.sessions > 1 ? 's' : ''}` }))} />
    </Card>
  );
}

function WeightCard() {
  const stats = useQuery(statsQuery);
  if (stats.isPending) return <Spinner />;
  if (stats.isError) return <ErrorNote error={stats.error} retry={() => stats.refetch()} />;
  const weights = stats.data.weights;
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-bold">Poids</h2>
        {weights.length > 0 && <span className="display text-2xl">{formatKg(weights[weights.length - 1].kg)}</span>}
      </div>
      {weights.length > 1 && <LineChart title="Poids de corps" unit="kg" columns={['Date', 'Poids']} height={150} points={weights.map((w) => ({ label: formatDayMonth(w.on), value: w.kg, detail: `Le ${formatDate(w.on)}` }))} />}
      <WeightForm weights={weights} />
    </Card>
  );
}

function HistoryList({ unit }: { unit: LoadUnit }) {
  const history = useQuery({ queryKey: ['me', 'history'], queryFn: () => api<HistoryItem[]>('/me/history') });
  const [open, setOpen] = useState<string | null>(null);
  if (history.isPending) return <Spinner />;
  if (history.isError) return <ErrorNote error={history.error} retry={() => history.refetch()} />;
  if (!history.data.length) return <EmptyState title="Aucune séance faite">Ta première séance terminée arrivera ici.</EmptyState>;
  return (
    <section aria-label="Séances faites" className="flex flex-col gap-2">
      {history.data.map((h, n) => {
        const ups = h.exercises.filter((e) => e.trend === 'up').length;
        const expanded = open === h.logId || (open === null && n === 0);
        return (
          <Card key={h.logId} className="flex flex-col gap-2 p-3.5">
            <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? '' : h.logId)} className="flex min-h-11 items-center justify-between gap-2 text-left">
              <span className="flex min-w-0 flex-col">
                <strong className="break-words leading-snug">{h.title}</strong>
                <span className="text-[13px] text-mute first-letter:uppercase">
                  {formatLongDate(h.on)}
                  {h.durationS ? ` · ${formatMinutes(h.durationS)}` : ''}
                </span>
              </span>
              {ups > 0 ? (
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-ok-soft px-2.5 py-1 text-[12px] font-bold text-ok">
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  {ups} progrès
                </span>
              ) : (
                <ChevronDown className={cx('size-5 shrink-0 text-mute transition', expanded && 'rotate-180')} aria-hidden="true" />
              )}
            </button>
            {expanded && (
              <ul className="flex flex-col gap-1.5 border-t border-line pt-2">
                {h.exercises.map((e, i) => {
                  const t = TREND[e.trend];
                  const Icon = t.icon;
                  return (
                    <li key={i} className="flex items-center justify-between gap-2 text-[14px]">
                      <span className="min-w-0 break-words">{e.name}</span>
                      <span className={cx('flex shrink-0 items-center gap-1 font-semibold tabular-nums', t.cls, e.trend !== 'same' && 'font-bold')} title={t.label}>
                        {e.trend !== 'new' && <Icon className="size-4" aria-label={t.label} />}
                        {e.loadKg !== null ? `${formatLoad(e.loadKg, unit)} × ${e.reps}` : `${e.reps} rép.`}
                        <span className="font-semibold">{delta(e, unit)}</span>
                      </span>
                    </li>
                  );
                })}
                <li>
                  <Link to={`/historique/${h.logId}`} className="inline-flex min-h-11 items-center gap-1 text-[14px] font-bold text-brand-dark">
                    Détail et messages
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </Link>
                </li>
              </ul>
            )}
          </Card>
        );
      })}
    </section>
  );
}

const TABS: { value: ProgressTab; label: string }[] = [
  { value: 'records', label: 'Records' },
  { value: 'seances', label: 'Séances' },
  { value: 'corps', label: 'Corps' },
  { value: 'defis', label: 'Défis' },
];

export function ProgressPage() {
  const unit = useHome().data?.unit ?? 'kg';
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.value === params.get('onglet'))?.value ?? 'records';
  return (
    <>
      <ScreenHeader title="Progrès" />
      <main className="flex flex-col gap-4 px-4">
        <div role="tablist" aria-label="Progrès" className="grid grid-cols-4 gap-1 rounded-2xl bg-line/70 p-1">
          {TABS.map((t) => (
            <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} onClick={() => setParams({ onglet: t.value }, { replace: true })} className={cx('min-h-11 rounded-xl text-[14px] font-bold', tab === t.value ? 'bg-white text-ink shadow-sm' : 'text-ink-2')}>
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'records' && <Records unit={unit} />}
        {tab === 'seances' && (
          <>
            <VolumeCard />
            <HistoryList unit={unit} />
          </>
        )}
        {tab === 'corps' && (
          <>
            <WeightCard />
            <MediaLibrary />
          </>
        )}
        {tab === 'defis' && <Challenges />}
      </main>
    </>
  );
}

/* ───────── Formulaire à remplir ───────── */

export function FormFill() {
  const { assignmentId = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useFeedback();
  const key = ['me', 'form', assignmentId];
  const form = useQuery({ queryKey: key, queryFn: () => api<FormAssignmentDto>(`/me/forms/${assignmentId}`), staleTime: Infinity });

  const [answers, setAnswers] = useState<Answers | null>(null);
  const [step, setStep] = useState(0);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const latest = useRef<Answers>({});
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (form.data && answers === null) {
      latest.current = form.data.answers;
      setAnswers(form.data.answers);
    }
  }, [form.data, answers]);

  /** Brouillon enregistré au fil de l'eau : on peut fermer l'app et reprendre plus tard. */
  const saveDraft = async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return true;
    dirty.current = false;
    setSaveState('saving');
    try {
      await api(`/me/forms/${assignmentId}`, { method: 'PUT', body: { answers: latest.current } });
      setSaveState(dirty.current ? 'saving' : 'saved');
      return true;
    } catch {
      dirty.current = true;
      setSaveState('error');
      return false;
    }
  };
  useEffect(
    () => () => {
      void saveDraft().then(() => qc.invalidateQueries({ queryKey: homeQuery.queryKey }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const submit = useMutation({
    mutationFn: () => api<FormAssignmentDto>(`/me/forms/${assignmentId}`, { method: 'PUT', body: { answers: latest.current, submit: true } }),
    onSuccess: (data) => {
      dirty.current = false;
      qc.setQueryData(key, data);
      void qc.invalidateQueries({ queryKey: ['me'] });
      toast('Merci ! Tes réponses sont envoyées.');
      navigate('/accueil', { replace: true });
    },
  });

  // Seules les parties qui contiennent au moins une question à poser sont montrées.
  const sections = useMemo(() => (form.data && answers ? form.data.schema.sections.filter((s) => visibleInSection(form.data.schema, s, answers).length > 0) : []), [form.data, answers]);

  if (form.isPending || (form.data && answers === null)) return <Spinner />;
  if (form.isError || !form.data || !answers) {
    return (
      <>
        <ScreenHeader title="Formulaire" back="/accueil" />
        <main className="px-4">
          <ErrorNote error={form.error} retry={() => form.refetch()} />
        </main>
      </>
    );
  }

  if (form.data.status === 'submitted') {
    return (
      <>
        <ScreenHeader title={form.data.name} subtitle="Tes réponses envoyées" back="/accueil" />
        <main className="flex flex-col gap-3 px-4">
          <p className="flex items-center gap-2 rounded-xl bg-ok-soft p-3 text-sm font-semibold text-ok">
            <Check className="size-5" strokeWidth={3} aria-hidden="true" />
            Envoyé le {form.data.submittedAt ? formatDate(dateOfInstant(form.data.submittedAt)) : ''}
          </p>
          <FormAnswers schema={form.data.schema} answers={form.data.answers} />
        </main>
      </>
    );
  }

  const index = Math.min(step, Math.max(sections.length - 1, 0));
  const section = sections[index];
  const last = index >= sections.length - 1;

  const onChange = (id: string, value: Answer) => {
    const next = { ...latest.current, [id]: value };
    latest.current = next;
    dirty.current = true;
    setAnswers(next);
    if (missing.has(id)) setMissing((old) => new Set([...old].filter((x) => x !== id)));
    setSaveState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveDraft(), 1200);
  };

  const checkSection = (): boolean => {
    const ids = new Set(visibleInSection(form.data.schema, section, answers).map((q) => q.id));
    const lacking = missingRequired(form.data.schema, answers).filter((q) => ids.has(q.id));
    setMissing(new Set(lacking.map((q) => q.id)));
    if (lacking.length) document.getElementById(`field-${lacking[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return lacking.length === 0;
  };
  const next = () => {
    if (!checkSection()) return;
    if (!last) {
      setStep(index + 1);
      window.scrollTo({ top: 0 });
      return;
    }
    const lacking = missingRequired(form.data.schema, answers);
    if (lacking.length) {
      // Une question obligatoire d'une partie précédente est apparue entre-temps : on y retourne.
      const target = sections.findIndex((s) => s.questions.some((q) => q.id === lacking[0].id));
      setStep(Math.max(target, 0));
      setMissing(new Set(lacking.map((q) => q.id)));
      return;
    }
    submit.mutate();
  };

  return (
    <>
      <ScreenHeader title={form.data.name} subtitle={saveState === 'error' ? 'Brouillon non enregistré : vérifie ta connexion' : saveState === 'saving' ? 'Enregistrement…' : 'Brouillon enregistré : tu peux finir plus tard'} back="/accueil" />
      <main className="flex flex-col gap-5 px-4 pb-28">
        {form.data.message && index === 0 && <p className="rounded-xl bg-soft p-3.5 text-ink-2">« {form.data.message} »</p>}
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2 text-[13px] font-bold">
            <span>
              Partie {index + 1} sur {sections.length} · {section?.title || 'Sans titre'}
            </span>
          </div>
          <ProgressBar value={index + 1} max={sections.length} />
        </div>
        {section ? <SectionFields schema={form.data.schema} section={section} answers={answers} onChange={onChange} missing={missing} /> : <p className="text-mute">Ce formulaire ne contient aucune question.</p>}
        {submit.isError && <ErrorNote error={submit.error} />}
      </main>
      <div className="fixed inset-x-0 bottom-[76px] z-20 mx-auto grid max-w-xl grid-cols-[1fr_2fr] gap-2 border-t border-line bg-paper/95 px-4 py-2 backdrop-blur">
        <Button size="lg" disabled={index === 0} onClick={() => (setStep(index - 1), window.scrollTo({ top: 0 }))}>
          Précédent
        </Button>
        <Button size="lg" variant="primary" busy={submit.isPending} onClick={next}>
          {last ? 'Envoyer mes réponses' : 'Suivant'}
        </Button>
      </div>
    </>
  );
}

/* ───────── Profil ───────── */

type InstallPrompt = Event & { prompt: () => Promise<void> };
let deferredInstall: InstallPrompt | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e as InstallPrompt;
  });
}

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const HIDE_INSTALL = 'niikao.install-plus-tard';

/** Sur l'accueil : une invitation à installer l'app. La croix la cache ; l'option reste dans le profil. */
export function InstallBanner() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_INSTALL) === '1';
    } catch {
      return false;
    }
  });
  if (hidden || isStandalone()) return null;
  const later = () => {
    try {
      localStorage.setItem(HIDE_INSTALL, '1');
    } catch {
      /* navigation privée : tant pis, le bandeau reviendra */
    }
    setHidden(true);
  };
  return (
    <section aria-label="Installer l'app" className="flex flex-col gap-2 rounded-[18px] bg-warmup-soft p-3.5 text-warmup-dark">
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white">
          <Smartphone className="size-5" aria-hidden="true" />
        </span>
        <span className="flex-1 text-[15px] font-bold leading-snug">Installe l'app sur ton téléphone</span>
        <button type="button" onClick={later} aria-label="Fermer : installer l'app" className="-mr-1.5 -mt-1.5 flex size-11 shrink-0 items-center justify-center self-start rounded-xl">
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="flex justify-end gap-2">
        {deferredInstall ? (
          <button type="button" onClick={() => void deferredInstall?.prompt()} className="min-h-11 rounded-xl bg-white px-4 text-[14px] font-bold">
            Installer
          </button>
        ) : (
          <Link to="/profil" className="flex min-h-11 items-center rounded-xl bg-white px-4 text-[14px] font-bold">
            Comment faire
          </Link>
        )}
      </div>
    </section>
  );
}

function InstallCard() {
  const standalone = isStandalone();
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (standalone) return null;
  return (
    <Card className="flex flex-col gap-2.5 p-4">
      <SectionTitle className="flex items-center gap-2">
        <Smartphone className="size-5" aria-hidden="true" />
        Installer l'app
      </SectionTitle>
      {deferredInstall ? (
        <Button variant="dark" className="self-start" onClick={() => void deferredInstall?.prompt()}>
          Installer
        </Button>
      ) : (
        <p className="rounded-xl bg-soft p-3 text-sm text-ink-2">{ios ? 'Sur iPhone : dans Safari, touche le bouton Partager, puis « Sur l’écran d’accueil ».' : 'Sur Android : ouvre le menu ⋮ de Chrome, puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».'}</p>
      )}
    </Card>
  );
}

export function Profile() {
  const user = useUser();
  const { refresh, logout } = useAuth();
  const { toast } = useFeedback();
  const home = useHome();
  const forms = useQuery({ queryKey: ['me', 'forms'], queryFn: () => api<{ id: string; name: string; status: string; submittedAt: string | null }[]>('/me/forms') });
  const [profile, setProfile] = useState({ firstName: user.firstName, lastName: user.lastName, email: user.email ?? '' });
  const [passwords, setPasswords] = useState({ current: '', next: '' });
  const [deleting, setDeleting] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');

  const saveProfile = useMutation({
    mutationFn: () => api('/auth/profile', { method: 'PATCH', body: profile }),
    onSuccess: async () => {
      await refresh();
      toast('Profil enregistré.');
    },
  });
  const savePassword = useMutation({
    mutationFn: () => api('/auth/password', { body: passwords }),
    onSuccess: () => {
      setPasswords({ current: '', next: '' });
      toast('Mot de passe changé.');
    },
  });
  const remove = useMutation({
    mutationFn: () => api('/me/delete-account', { body: { password: confirmPassword } }),
    onSuccess: async () => {
      await logout();
    },
  });
  const listed = forms.data ?? [];
  const [allForms, setAllForms] = useState(false);
  const qc = useQueryClient();
  const saveUnit = useMutation({
    mutationFn: (unit: LoadUnit) => api('/me/settings', { method: 'PUT', body: { unit } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['me'] });
      toast('Unité enregistrée.');
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  return (
    <>
      <ScreenHeader title="Mon profil" subtitle={home.data ? `Suivi par ${home.data.coachFirstName}` : undefined} back="/accueil" />
      <main className="flex flex-col gap-4 px-4">
        {listed.length > 0 && (
          <Card className="flex flex-col px-4 py-3">
            <SectionTitle className="py-1.5">Mes bilans</SectionTitle>
            <ul className="divide-y divide-line">
              {(allForms ? listed : listed.slice(0, 3)).map((f) => (
                <li key={f.id}>
                  <Link to={`/formulaires/${f.id}`} className="flex min-h-11 items-center justify-between gap-3 py-2.5">
                    <span className="font-semibold">{f.name}</span>
                    <span className="flex items-center gap-1.5 text-[13px] text-mute">
                      {f.submittedAt ? formatDate(dateOfInstant(f.submittedAt)) : <span className="font-bold text-warmup-dark">À remplir</span>}
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {!allForms && listed.length > 3 && (
              <button type="button" onClick={() => setAllForms(true)} className="min-h-11 self-start text-[14px] font-bold text-brand-dark">
                Tout voir ({listed.length})
              </button>
            )}
          </Card>
        )}

        <InstallCard />

        <Card className="flex flex-col gap-3.5 p-4">
          <SectionTitle>Mes informations</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Prénom">
              <Input value={profile.firstName} onChange={(e) => setProfile({ ...profile, firstName: e.target.value })} autoComplete="given-name" />
            </Field>
            <Field label="Nom">
              <Input value={profile.lastName} onChange={(e) => setProfile({ ...profile, lastName: e.target.value })} autoComplete="family-name" />
            </Field>
          </div>
          <Field label="Adresse e-mail" hint="C'est ton identifiant de connexion.">
            <Input type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} autoComplete="email" />
          </Field>
          {saveProfile.isError && <ErrorNote error={saveProfile.error} />}
          <Button variant="dark" className="self-start" busy={saveProfile.isPending} disabled={!profile.firstName.trim() || !profile.email.trim()} onClick={() => saveProfile.mutate()}>
            Enregistrer
          </Button>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <SectionTitle>Mes charges</SectionTitle>
          <Pills
            label="Unité des charges"
            value={home.data?.unit ?? 'kg'}
            onChange={(unit) => saveUnit.mutate(unit)}
            options={[
              { value: 'kg', label: 'Kilos (kg)' },
              { value: 'lb', label: 'Livres (lb)' },
            ]}
          />
        </Card>

        <Card className="flex flex-col gap-3.5 p-4">
          <SectionTitle>Mot de passe</SectionTitle>
          <Field label="Mot de passe actuel">
            <Input type="password" autoComplete="current-password" value={passwords.current} onChange={(e) => setPasswords({ ...passwords, current: e.target.value })} />
          </Field>
          <Field label="Nouveau mot de passe" hint="8 caractères minimum.">
            <Input type="password" autoComplete="new-password" value={passwords.next} onChange={(e) => setPasswords({ ...passwords, next: e.target.value })} />
          </Field>
          {savePassword.isError && <ErrorNote error={savePassword.error} />}
          <Button variant="dark" className="self-start" busy={savePassword.isPending} disabled={!passwords.current || passwords.next.length < 8} onClick={() => savePassword.mutate()}>
            Changer le mot de passe
          </Button>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <SectionTitle>Mes données</SectionTitle>
          <p className="text-sm text-ink-2">
            Seuls toi et {home.data?.coachFirstName ?? 'ton coach'} voyez tes données.{' '}
            <Link to="/confidentialite" className="font-semibold text-brand-dark underline">
              En savoir plus
            </Link>
          </p>
          <div className="flex flex-wrap gap-2">
            <a href="/api/me/export" download="mes-donnees.json" className={cx('inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-line-2 bg-white px-4 text-sm font-semibold')}>
              <Download className="size-4" aria-hidden="true" />
              Télécharger mes données
            </a>
            <Button variant="danger" onClick={() => setDeleting(true)}>
              <Trash2 className="size-4" aria-hidden="true" />
              Supprimer mon compte
            </Button>
          </div>
        </Card>

        <Button size="lg" onClick={() => void logout()}>
          <LogOut className="size-4" aria-hidden="true" />
          Se déconnecter
        </Button>
      </main>

      <Modal
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Supprimer mon compte"
        footer={
          <>
            <Button onClick={() => setDeleting(false)}>Annuler</Button>
            <Button variant="danger" busy={remove.isPending} disabled={!confirmPassword} onClick={() => remove.mutate()}>
              Supprimer définitivement
            </Button>
          </>
        }
      >
        <p className="text-ink-2">Ton compte, tes séances, tes messages et tes formulaires seront effacés définitivement. Cette action est irréversible.</p>
        <Field label="Confirme avec ton mot de passe">
          <Input type="password" autoComplete="current-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
        </Field>
        {remove.isError && <ErrorNote error={remove.error} />}
      </Modal>
    </>
  );
}
