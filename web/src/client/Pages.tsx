import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronRight, Download, LogOut, Smartphone, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ClientStats, CommentDto, FormAssignmentDto, LogDetail, LogListItem } from '../../../shared/api.ts';
import { dateOfInstant, formatRelativeDay, todayIso } from '../../../shared/dates.ts';
import { missingRequired, type Answer, type Answers } from '../../../shared/forms.ts';
import { RPE_HINTS } from '../../../shared/log.ts';
import { estimate1Rm, formatKg, formatNumber, type LoadUnit } from '../../../shared/parse.ts';
import { api, errorMessage } from '../lib/api.ts';
import { useAuth, useUser } from '../lib/auth.tsx';
import { cx, formatDate } from '../lib/format.ts';
import { FormAnswers } from '../shared/FormAnswers.tsx';
import { SectionFields, visibleInSection } from '../shared/FormFields.tsx';
import { LogView } from '../shared/LogView.tsx';
import { StatsView } from '../shared/StatsView.tsx';
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Input, Modal, Pills, Progress as ProgressBar, SectionTitle, Spinner, useFeedback } from '../ui.tsx';
import { homeQuery, useHome } from './data.ts';
import { ScreenHeader } from './Home.tsx';

/* ───────── Historique ───────── */

export function History() {
  const logs = useQuery({ queryKey: ['me', 'logs'], queryFn: () => api<LogListItem[]>('/me/logs') });
  return (
    <>
      <ScreenHeader title="Mes séances" back="/accueil" />
      <main className="flex flex-col gap-3 px-4">
        {logs.isPending ? (
          <Spinner />
        ) : logs.isError ? (
          <ErrorNote error={logs.error} retry={() => logs.refetch()} />
        ) : logs.data.length === 0 ? (
          <EmptyState title="Aucune séance pour l'instant">Tes séances terminées apparaîtront ici, avec le détail de ce que tu as fait et tes échanges avec ton coach.</EmptyState>
        ) : (
          <Card className="divide-y divide-line overflow-hidden">
            {logs.data.map((log) => (
              <Link key={log.id} to={log.id} className="flex items-center gap-3 px-3.5 py-3 active:bg-soft">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-bold">{log.title}</span>
                  <span className="truncate text-[13px] text-mute">
                    {log.programTitle} · sem. {log.weekPosition} · {log.status === 'done' ? formatRelativeDay(dateOfInstant(log.finishedAt ?? log.startedAt)) : 'en cours'}
                  </span>
                </span>
                {log.unread > 0 && <Badge tone="info">{log.unread} message{log.unread > 1 ? 's' : ''}</Badge>}
                <ChevronRight className="size-4 shrink-0 text-mute" aria-hidden="true" />
              </Link>
            ))}
          </Card>
        )}
      </main>
    </>
  );
}

export function MyLog() {
  const { logId = '' } = useParams();
  return (
    <>
      <ScreenHeader title="Séance" back="/historique" />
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
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
        <Field label="Poids (kg)">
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
                <button type="button" aria-label={`Supprimer la pesée du ${formatDate(w.on)}`} onClick={() => remove.mutate(w.on)} className="flex size-9 items-center justify-center rounded-lg text-mute hover:text-danger">
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[13px] text-mute">Facultatif. Pèse-toi toujours dans les mêmes conditions (au réveil, à jeun) pour que la courbe ait du sens.</p>
    </div>
  );
}

export function ProgressPage() {
  const stats = useQuery({ queryKey: ['me', 'stats'], queryFn: () => api<ClientStats>('/me/stats') });
  return (
    <>
      <ScreenHeader title="Tes progrès" />
      <main className="flex flex-col gap-4 px-4">
        {stats.isPending ? <Spinner /> : stats.isError ? <ErrorNote error={stats.error} retry={() => stats.refetch()} /> : <StatsView stats={stats.data} you weightSlot={<WeightForm weights={stats.data.weights} />} />}
        <Link to="/historique" className="self-start py-2 text-sm font-semibold text-brand-dark">
          Voir toutes mes séances faites
        </Link>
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

/* ───────── Infos : les repères du coach ───────── */

export function Infos() {
  const [load, setLoad] = useState('100');
  const [reps, setReps] = useState('8');
  const estimate = estimate1Rm(Number(load.replace(',', '.')), Number(reps));
  const unit = useHome().data?.unit ?? 'kg';
  const rpe: [number, string][] = [6, 7, 8, 9, 10].map((n) => [n, RPE_HINTS[n]]);
  return (
    <>
      <ScreenHeader title="Infos" subtitle="Les repères de ton coach" />
      <main className="flex flex-col gap-4 px-4">
        <Card className="flex flex-col gap-3 p-4">
          <SectionTitle>Le RPE</SectionTitle>
          <p className="text-ink-2">Le RPE est un chiffre de 1 à 10 qui indique la difficulté visée pour tes séries. Il te permet d'adapter ta charge à ta forme du jour.</p>
          <ul className="flex flex-col divide-y divide-line">
            {rpe.map(([n, text]) => (
              <li key={n} className="flex items-center gap-3 py-2">
                <span className="display flex size-10 shrink-0 items-center justify-center rounded-xl bg-ink text-xl text-white">{n}</span>
                <span className="font-medium">{text}</span>
              </li>
            ))}
          </ul>
          <p className="rounded-xl bg-soft p-3 text-sm text-ink-2">
            <strong>Exemple :</strong> 3 × 10 à RPE 7 → choisis une charge qui te permet de faire 10 répétitions proprement, en sentant que tu aurais pu en faire environ 3 de plus. Le RPE est une cible, pas un objectif à dépasser : si ta série ressemble à un RPE 9, baisse un peu la charge ; si elle est trop facile, monte-la.
          </p>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <SectionTitle>Ton 1RM</SectionTitle>
          <p className="text-ink-2">Le 1RM est la charge maximale que tu peux soulever une seule fois avec une bonne technique. Il sert de référence : une série à 80 % d'un 1RM de 100 kg se fait à 80 kg. Pas besoin de le tester au maximum : il s'estime à partir d'une série.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Charge (${unit})`}>
              <Input inputMode="decimal" value={load} onChange={(e) => setLoad(e.target.value.replace(/[^\d.,]/g, ''))} />
            </Field>
            <Field label="Répétitions (1 à 12)">
              <Input type="number" inputMode="numeric" min={1} max={12} value={reps} onChange={(e) => setReps(e.target.value)} />
            </Field>
          </div>
          <div className="flex items-baseline justify-between gap-3 rounded-xl bg-soft p-3.5">
            <span className="text-[13px] text-mute">Poids ÷ (1,0278 − 0,0278 × répétitions)</span>
            <span className="display text-[30px]">{estimate !== null ? `${formatNumber(estimate)} ${unit}` : '—'}</span>
          </div>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <SectionTitle>Lire ta séance</SectionTitle>
          <ul className="flex flex-col gap-2.5 text-ink-2">
            <li>
              <strong>Tempo 3010</strong> : 3 s pour descendre, 0 s de pause, 1 s pour remonter, 0 s de pause. X = le plus vite possible.
            </li>
            <li>
              <strong>Série dégressive</strong> : juste après ta série, tu baisses la charge et tu enchaînes sans repos.
            </li>
            <li>
              <strong>Top set et back off</strong> : la top set est ta série la plus lourde ; les back off suivent, plus légères.
            </li>
            <li>
              <strong>Biset</strong> : deux exercices à la suite, puis la récupération.
            </li>
            <li>
              <strong>RIR 2</strong> : il doit te rester 2 répétitions « en réserve » à la fin de la série.
            </li>
            <li>
              <strong>%1RM</strong> : pourcentage de ton 1RM. L'app calcule la charge pour toi quand ton 1RM est connu.
            </li>
            <li>
              <strong>AMRAP, EMOM, fractionné</strong> : des circuits. AMRAP = le plus de tours possible dans le temps donné ; EMOM = au début de chaque minute ; fractionné = effort puis récup. L'app lance le chrono pour toi.
            </li>
          </ul>
        </Card>
      </main>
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

function InstallCard() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (standalone) return null;
  return (
    <Card className="flex flex-col gap-2.5 p-4">
      <SectionTitle className="flex items-center gap-2">
        <Smartphone className="size-5" aria-hidden="true" />
        Installer l'app
      </SectionTitle>
      <p className="text-sm text-ink-2">Ajoute l'app à ton écran d'accueil : elle s'ouvre en plein écran, comme une vraie app, et marche aussi sans réseau à la salle.</p>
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
  const answered = (forms.data ?? []).filter((f) => f.status === 'submitted');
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
          <p className="text-[15px] text-ink-2">L'unité de tes séances : charges proposées, saisie et historique.</p>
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

        {answered.length > 0 && (
          <Card className="flex flex-col px-4 py-3">
            <SectionTitle className="py-1.5">Mes formulaires envoyés</SectionTitle>
            <ul className="divide-y divide-line">
              {answered.map((f) => (
                <li key={f.id}>
                  <Link to={`/formulaires/${f.id}`} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="font-semibold">{f.name}</span>
                    <span className="flex items-center gap-1.5 text-[13px] text-mute">
                      {f.submittedAt ? formatDate(dateOfInstant(f.submittedAt)) : ''}
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}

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
