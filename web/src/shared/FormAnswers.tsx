import { answerText, isVisible, type Answers, type FormSchema } from '../../../shared/forms.ts';
import type { AnswerHistory } from '../../../shared/api.ts';
import { formatDayMonth } from '../../../shared/dates.ts';
import { Card } from '../ui.tsx';
import { Sparkline } from './charts.tsx';

/**
 * Réponses d'un formulaire, partie par partie : seules les questions réellement posées apparaissent.
 * `history` (le coach) : à côté d'un chiffre, son évolution sur les derniers envois du même bilan.
 */
export function FormAnswers({ schema, answers, history }: { schema: FormSchema; answers: Answers; history?: AnswerHistory }) {
  const byId = new Map(schema.sections.flatMap((s) => s.questions).map((q) => [q.id, q]));
  return (
    <div className="flex flex-col gap-3">
      {schema.sections.map((section) => {
        const questions = section.questions.filter((q) => isVisible(q, answers, byId));
        if (!questions.length) return null;
        return (
          <Card key={section.id} className="flex flex-col gap-1 p-4 sm:p-5">
            <h3 className="display text-xl">{section.title || 'Sans titre'}</h3>
            <dl className="divide-y divide-line">
              {questions.map((q) => {
                const text = answerText(q, answers[q.id]);
                const past = history?.[q.id];
                return (
                  <div key={q.id} className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                    <dt className="text-sm text-mute">{q.label || 'Question sans titre'}</dt>
                    <dd className={text ? 'flex items-center gap-4 whitespace-pre-wrap break-words font-medium' : 'text-sm text-mute'}>
                      {past ? <span className="min-w-16 tabular-nums">{text}</span> : text || 'Pas de réponse'}
                      {past && <Sparkline name={q.label} range={q.type === 'scale' ? [1, 5] : undefined} points={past.map((p) => ({ label: formatDayMonth(p.on), value: p.value }))} />}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </Card>
        );
      })}
    </div>
  );
}
