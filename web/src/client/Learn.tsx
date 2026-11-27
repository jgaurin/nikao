import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, Check, ChevronLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { LessonDto } from '../../../shared/api.ts';
import { estimate1Rm, formatNumber } from '../../../shared/parse.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { LessonIcon } from '../shared/LessonIcon.tsx';
import { Card, EmptyState, ErrorNote, Field, Input, Spinner } from '../ui.tsx';
import { useHome } from './data.ts';
import { ScreenHeader } from './Home.tsx';

const lessonsQuery = { queryKey: ['me', 'lessons'], queryFn: () => api<LessonDto[]>('/me/lessons') } as const;

/** L'onglet Apprendre : les mini-leçons du coach, à lire en 2 minutes, et l'outil pour calculer son max. */
export function Learn() {
  const lessons = useQuery(lessonsQuery);
  const coach = useHome().data?.coachFirstName ?? 'ton coach';
  const read = lessons.data?.filter((l) => l.read).length ?? 0;
  const total = lessons.data?.length ?? 0;
  return (
    <>
      <ScreenHeader title="Apprendre" subtitle={`Les leçons de ${coach}`} />
      <main className="flex flex-col gap-3 px-4">
        {lessons.isPending ? (
          <Spinner />
        ) : lessons.isError ? (
          <ErrorNote error={lessons.error} retry={() => lessons.refetch()} />
        ) : (
          <>
            {total > 0 && (
              <div className="flex items-center gap-3 rounded-[18px] bg-brand-soft p-3.5">
                <span className="relative size-12 shrink-0" aria-hidden="true">
                  <svg viewBox="0 0 36 36" className="size-12 -rotate-90">
                    <circle cx="18" cy="18" r="15" fill="none" stroke="#fff" strokeWidth="5" />
                    <circle cx="18" cy="18" r="15" fill="none" stroke="var(--color-brand)" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(read / total) * 94.2} 100`} />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center text-[12px] font-extrabold text-brand-dark">
                    {read}/{total}
                  </span>
                </span>
                <span className="flex-1 text-[14px] font-semibold text-brand-dark">{read === total ? 'Tu as tout lu. Relis-les quand tu veux !' : `Encore ${total - read} leçon${total - read > 1 ? 's' : ''} pour tout comprendre de ton programme.`}</span>
              </div>
            )}
            {total === 0 && <EmptyState title="Pas encore de leçon">{coach} n'a pas encore écrit de leçon.</EmptyState>}
            <section aria-label="Leçons" className="grid grid-cols-2 gap-2.5">
              {lessons.data.map((l) => (
                <Link key={l.id} to={`/apprendre/${l.id}`} className="flex flex-col gap-2 rounded-[18px] border border-line bg-white p-3.5 active:bg-soft">
                  <LessonIcon icon={l.icon} color={l.color} />
                  <strong className="text-[15px] leading-tight">{l.title}</strong>
                  <span className={cx('mt-auto flex items-center gap-1 text-[12px] font-semibold', l.read ? 'text-ok' : 'text-mute')}>
                    {l.read && <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />}
                    {l.read ? 'Lu' : 'À lire'} · {l.minutes} min
                  </span>
                </Link>
              ))}
              <Link to="/apprendre/calcul-1rm" className="flex flex-col gap-2 rounded-[18px] border border-line bg-white p-3.5 active:bg-soft">
                <LessonIcon icon="calculator" color="rest" />
                <strong className="text-[15px] leading-tight">Calcule ton max</strong>
                <span className="mt-auto text-[12px] font-semibold text-mute">Outil</span>
              </Link>
            </section>
          </>
        )}
      </main>
    </>
  );
}

/** Une leçon : ses étapes une par une, une petite question à la fin, et elle est marquée comme lue. */
export function LessonPage() {
  const { lessonId = '' } = useParams();
  const lessons = useQuery(lessonsQuery);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const lesson = lessons.data?.find((l) => l.id === lessonId);
  if (lessons.isPending) return <Spinner />;
  if (!lesson) {
    return (
      <>
        <ScreenHeader title="Leçon" back="/apprendre" />
        <main className="px-4">{lessons.isError ? <ErrorNote error={lessons.error} retry={() => lessons.refetch()} /> : <EmptyState title="Leçon introuvable">Elle a peut-être été retirée par ton coach.</EmptyState>}</main>
      </>
    );
  }
  const pages = lesson.steps.length + (lesson.quiz ? 1 : 0);
  const onQuiz = lesson.quiz && step === lesson.steps.length;
  const last = step === pages - 1;
  const next = async () => {
    if (!last) {
      setStep(step + 1);
      return;
    }
    if (!lesson.read) {
      await api(`/me/lessons/${lesson.id}/read`, { method: 'PUT', body: {} }).catch(() => undefined);
      await qc.invalidateQueries({ queryKey: lessonsQuery.queryKey });
    }
    navigate('/apprendre');
  };
  return (
    <div className="flex min-h-[calc(100dvh-90px)] flex-col">
      <header className="flex items-center gap-2 px-3 pt-4">
        <button type="button" onClick={() => (step ? setStep(step - 1) : navigate('/apprendre'))} aria-label={step ? 'Étape précédente' : 'Retour aux leçons'} className="flex size-11 items-center justify-center rounded-xl bg-white ring-1 ring-line">
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <div className="flex flex-1 gap-1" aria-label={`Étape ${step + 1} sur ${pages}`}>
          {Array.from({ length: pages }, (_, i) => (
            <span key={i} className={cx('h-1.5 flex-1 rounded-full', i <= step ? 'bg-brand' : 'bg-line-2')} />
          ))}
        </div>
        <span className="w-11" />
      </header>
      <main className="flex flex-1 flex-col gap-4 px-5 pt-5">
        <LessonIcon icon={lesson.icon} color={lesson.color} size="lg" />
        <h1 className="display text-[34px]">{lesson.title}</h1>
        {onQuiz && lesson.quiz ? (
          <Card className="flex flex-col gap-2.5 p-4">
            <strong className="text-[16px]">{lesson.quiz.question}</strong>
            <div className="flex flex-col gap-2">
              {lesson.quiz.options.map((o, i) => {
                const right = i === lesson.quiz!.answer;
                const picked = choice === i;
                return (
                  <button key={i} type="button" disabled={choice !== null} onClick={() => setChoice(i)} className={cx('min-h-12 rounded-xl px-3.5 text-left font-bold', choice === null ? 'bg-soft' : right ? 'bg-ok-soft text-ok ring-2 ring-ok' : picked ? 'bg-danger-soft text-danger' : 'bg-soft opacity-60')}>
                    {o}
                    {choice !== null && right && ' ✓'}
                  </button>
                );
              })}
            </div>
            {choice !== null && (
              <p className="text-[14px] text-ink-2">
                {choice === lesson.quiz.answer ? 'Bien vu ! ' : 'Pas tout à fait. '}
                {lesson.quiz.explain}
              </p>
            )}
          </Card>
        ) : (
          <p className="whitespace-pre-line text-[17px] leading-relaxed">{lesson.steps[step]}</p>
        )}
        <div className="mt-auto pb-6">
          <button type="button" disabled={!!onQuiz && choice === null} onClick={() => void next()} className="flex min-h-[54px] w-full items-center justify-center rounded-2xl bg-brand text-base font-extrabold text-on-brand disabled:opacity-40">
            {last ? 'Terminer' : 'Suivant'}
          </button>
        </div>
      </main>
    </div>
  );
}

/** L'outil « Calcule ton max » : le 1RM estimé à partir d'une série. */
export function OneRmTool() {
  const [load, setLoad] = useState('100');
  const [reps, setReps] = useState('8');
  const estimate = estimate1Rm(Number(load.replace(',', '.')), Number(reps));
  const unit = useHome().data?.unit ?? 'kg';
  return (
    <>
      <ScreenHeader title="Calcule ton max" back="/apprendre" />
      <main className="flex flex-col gap-4 px-4">
        <Card className="flex flex-col gap-3 p-4">
          <p className="text-ink-2">Ton 1RM est la charge que tu pourrais soulever une seule fois. Il s'estime à partir d'une série de 1 à 12 répétitions.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Charge (${unit})`}>
              <Input inputMode="decimal" value={load} onChange={(e) => setLoad(e.target.value.replace(/[^\d.,]/g, ''))} />
            </Field>
            <Field label="Répétitions (1 à 12)">
              <Input type="number" inputMode="numeric" min={1} max={12} value={reps} onChange={(e) => setReps(e.target.value)} />
            </Field>
          </div>
          <div className="flex items-baseline justify-between gap-3 rounded-xl bg-soft p-3.5">
            <span className="flex items-center gap-1.5 text-[13px] text-mute">
              <Calculator className="size-4" aria-hidden="true" />
              Ton max estimé
            </span>
            <span className="display text-[34px]">{estimate !== null ? `${formatNumber(estimate)} ${unit}` : '—'}</span>
          </div>
          <p className="text-[13px] text-mute">Poids ÷ (1,0278 − 0,0278 × répétitions), la formule de ton coach.</p>
        </Card>
      </main>
    </>
  );
}
