import { useEffect, useState } from 'react';
import { NO, YES, isVisible, type Answer, type Answers, type FormSchema, type Question, type Section } from '../../../shared/forms.ts';
import { cx } from '../lib/format.ts';
import { Input, Textarea } from '../ui.tsx';

/** Champs d'un formulaire tels que le client les voit (aussi utilisés pour l'aperçu du coach). */

const choice = (on: boolean) => cx('flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3.5 font-semibold transition', on ? 'border-2 border-ink bg-brand-soft' : 'border-line-2 bg-white hover:bg-soft');

function NumberField({ q, value, onChange, labelId }: { q: Question; value: Answer | undefined; onChange: (v: Answer) => void; labelId: string }) {
  const [text, setText] = useState(typeof value === 'number' ? String(value).replace('.', ',') : '');
  useEffect(() => {
    // Réponse rechargée depuis le serveur (reprise d'un brouillon).
    if (typeof value === 'number' && Number(text.replace(',', '.')) !== value) setText(String(value).replace('.', ','));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <span className="flex items-center gap-2">
      <Input
        aria-labelledby={labelId}
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          const raw = e.target.value.replace(/[^\d.,]/g, '');
          setText(raw);
          const n = Number(raw.replace(',', '.'));
          onChange(raw.trim() !== '' && Number.isFinite(n) ? n : null);
        }}
        className="max-w-36"
      />
      {q.unit && <span className="font-semibold text-ink-2">{q.unit}</span>}
    </span>
  );
}

export function QuestionField({ q, value, onChange, missing }: { q: Question; value: Answer | undefined; onChange: (v: Answer) => void; missing: boolean }) {
  const labelId = `q-${q.id}`;
  const options = q.type === 'yesno' ? [YES, NO] : q.options.filter(Boolean);
  const list = Array.isArray(value) ? value : [];

  let field;
  switch (q.type) {
    case 'short':
      field = <Input aria-labelledby={labelId} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} maxLength={400} />;
      break;
    case 'long':
      field = <Textarea aria-labelledby={labelId} rows={3} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} maxLength={4000} />;
      break;
    case 'number':
      field = <NumberField q={q} value={value} onChange={onChange} labelId={labelId} />;
      break;
    case 'date':
      field = <Input aria-labelledby={labelId} type="date" value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || null)} className="max-w-52" />;
      break;
    case 'scale':
      field = (
        <div role="radiogroup" aria-labelledby={labelId} className="grid max-w-sm grid-cols-5 gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => onChange(value === n ? null : n)} className={cx('min-h-12 rounded-xl border text-lg font-extrabold transition', value === n ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white hover:bg-soft')}>
              {n}
            </button>
          ))}
        </div>
      );
      break;
    case 'single':
    case 'yesno':
      field = (
        <div role="radiogroup" aria-labelledby={labelId} className={cx('grid gap-2', q.type === 'yesno' || options.every((o) => o.length <= 12) ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1')}>
          {options.map((o) => (
            <label key={o} className={choice(value === o)}>
              <input type="radio" name={labelId} checked={value === o} onChange={() => onChange(o)} className="size-5 shrink-0 accent-brand" />
              {o}
            </label>
          ))}
        </div>
      );
      break;
    case 'multi':
      field = (
        <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-2">
          {options.map((o) => {
            const on = list.includes(o);
            return (
              <label key={o} className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition', on ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white hover:bg-soft')}>
                <input type="checkbox" checked={on} onChange={() => onChange(on ? list.filter((x) => x !== o) : [...list, o])} className="size-4 accent-brand" />
                {o}
              </label>
            );
          })}
        </div>
      );
      break;
  }

  return (
    <div className={cx('flex flex-col gap-2.5 rounded-2xl p-0', missing && 'bg-danger-soft/60 p-3 ring-1 ring-danger/40')} id={`field-${q.id}`}>
      <div className="flex flex-col gap-1">
        <span id={labelId} className="text-[17px] font-bold leading-snug">
          {q.label || 'Question sans titre'}
          {q.required ? <span className="text-brand-dark"> *</span> : <span className="text-sm font-medium text-mute"> (facultatif)</span>}
        </span>
        {q.help && <span className="text-sm text-mute">{q.help}</span>}
      </div>
      {field}
      {missing && <span className="text-sm font-semibold text-danger">Cette réponse est obligatoire.</span>}
    </div>
  );
}

/** Les questions visibles d'une partie, compte tenu des réponses déjà données. */
export function visibleInSection(schema: FormSchema, section: Section, answers: Answers): Question[] {
  const byId = new Map(schema.sections.flatMap((s) => s.questions).map((q) => [q.id, q]));
  return section.questions.filter((q) => isVisible(q, answers, byId));
}

export function SectionFields({ schema, section, answers, onChange, missing }: { schema: FormSchema; section: Section; answers: Answers; onChange: (id: string, value: Answer) => void; missing: Set<string> }) {
  const questions = visibleInSection(schema, section, answers);
  return (
    <div className="flex flex-col gap-6">
      {questions.map((q) => (
        <QuestionField key={q.id} q={q} value={answers[q.id]} onChange={(v) => onChange(q.id, v)} missing={missing.has(q.id)} />
      ))}
      {questions.length === 0 && <p className="text-mute">Aucune question dans cette partie pour l'instant.</p>}
    </div>
  );
}
