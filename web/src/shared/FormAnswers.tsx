import { answerText, isVisible, type Answers, type FormSchema } from '../../../shared/forms.ts';
import { Card } from '../ui.tsx';

/** Réponses d'un formulaire, partie par partie : seules les questions réellement posées apparaissent. */
export function FormAnswers({ schema, answers }: { schema: FormSchema; answers: Answers }) {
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
                return (
                  <div key={q.id} className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                    <dt className="text-sm text-mute">{q.label || 'Question sans titre'}</dt>
                    <dd className={text ? 'whitespace-pre-wrap break-words font-medium' : 'text-sm text-mute'}>{text || 'Pas de réponse'}</dd>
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
