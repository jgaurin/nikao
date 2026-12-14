import { ArrowLeftRight, Send } from 'lucide-react';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { CommentDto, LogDetail } from '../../../shared/api.ts';
import { dateOfInstant, formatLongDate } from '../../../shared/dates.ts';
import { RPE_VERDICT_LABELS, lineParts, rpeVerdict, type ItemLog, type SetEntry } from '../../../shared/log.ts';
import { formatClock, formatLoad, formatMinutes, formatNumber, parseRange, type LoadUnit } from '../../../shared/parse.ts';
import { workoutContentSchema, blockTitle, filledBlocks, formatText, isCircuit, namedLines, prescriptionText, setPlanText, FORMAT_LABELS, type BlockKind, type WorkoutBlock, type WorkoutItem, type WorkoutLine } from '../../../shared/workout.ts';
import { SetTagBadge } from './SetTag.tsx';
import { cx, formatInstant, formatVolume, plural } from '../lib/format.ts';
import { BLOCK_DOT } from './blocks.ts';
import { Badge, Button, Card, Label, Textarea } from '../ui.tsx';


const blockHeading = (block: WorkoutBlock): string => (isCircuit(block) ? `${blockTitle(block)} · ${FORMAT_LABELS[block.format]}${formatText(block) ? ` : ${formatText(block)}` : ''}` : blockTitle(block));

/** « 90 kg × 8, 8, 8, 7 » quand la charge ne change pas ; sinon chaque série avec sa charge. */
export function describeSets(sets: SetEntry[], unit: LoadUnit = 'kg'): { main: string; rpe: string; drop: string } {
  const done = sets.filter((s) => s.done);
  if (!done.length) return { main: '', rpe: '', drop: '' };
  const reps = (s: SetEntry) => (s.reps === null ? '✓' : String(s.reps));
  const loads = new Set(done.map((s) => s.load));
  let main: string;
  if (loads.size === 1) {
    const load = done[0].load;
    const list = done.map(reps).join(', ');
    main = load !== null ? `${formatLoad(load, unit)} × ${list}` : done.every((s) => s.reps === null) ? `${done.length} × fait` : `${list} rép.`;
  } else {
    main = done.map((s) => (s.load !== null ? `${formatLoad(s.load, unit)} × ${reps(s)}` : reps(s))).join(' · ');
  }
  const rpes = done.filter((s) => s.rpe !== null).map((s) => formatNumber(s.rpe as number));
  const drops = done.filter((s) => s.dropReps !== null && s.dropReps > 0);
  const dropLoads = new Set(drops.map((s) => s.dropLoad));
  const drop = !drops.length
    ? ''
    : dropLoads.size === 1 && drops[0].dropLoad !== null
      ? `${formatLoad(drops[0].dropLoad, unit)} × ${drops.map((s) => s.dropReps).join(', ')}`
      : drops.map((s) => (s.dropLoad !== null ? `${formatLoad(s.dropLoad, unit)} × ${s.dropReps}` : String(s.dropReps))).join(' · ');
  return { main, rpe: rpes.length ? `RPE ${rpes.join(', ')}` : '', drop };
}

type Part = ReturnType<typeof lineParts>[number];

function lineVerdict(line: WorkoutLine, sets: SetEntry[]) {
  const target = parseRange(line.rpe);
  const rated = sets.filter((s) => s.done && s.rpe !== null);
  if (!target || !rated.length) return null;
  const deltas = rated.map((s) => ((s.rpe as number) > target.max ? (s.rpe as number) - target.max : (s.rpe as number) < target.min ? (s.rpe as number) - target.min : 0));
  return rpeVerdict(deltas.reduce((a, b) => a + b, 0) / deltas.length);
}

const VERDICT_TONE = { harder: 'warn', easier: 'info', as_planned: 'ok' } as const;

/** Une série faite : « 100 kg × 3 · RPE 9 ». */
const doneText = (s: SetEntry, unit: LoadUnit): string => [s.load !== null ? `${formatLoad(s.load, unit)} × ${s.reps ?? '✓'}` : s.reps !== null ? `${s.reps} rép.` : 'fait', s.rpe !== null ? `RPE ${formatNumber(s.rpe)}` : ''].filter(Boolean).join(' · ');

/** Séries détaillées : chaque série avec son rôle, ce qui était prévu et ce qui a été fait. */
function RowsResult({ part: { line, from, sets }, instead, skipped, unit }: { part: Part; instead: ReactNode; skipped: boolean; unit: LoadUnit }) {
  return (
    <div className="flex flex-col gap-1.5 py-2.5">
      <span className="font-semibold">{line.name}</span>
      {instead}
      {skipped ? (
        <span className="text-sm text-mute">Exercice passé</span>
      ) : (
        <ol className="flex flex-col gap-1">
          {line.rows!.map((row, i) => {
            const s = sets[i];
            return (
              <li key={row.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 text-sm">
                <span className="w-7 text-[13px] font-extrabold text-ink-2">S{from + i + 1}</span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                  {row.tag && <SetTagBadge tag={row.tag} />}
                  <span className={cx('font-semibold tabular-nums', !s?.done && 'text-mute')}>{s?.done ? doneText(s, unit) : 'pas faite'}</span>
                  {setPlanText(row) && <span className="text-[13px] text-mute">prévu : {setPlanText(row)}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function LineResult({ item, planned, part, log, unit }: { item: WorkoutItem; planned: WorkoutLine; part: Part; log: ItemLog | undefined; unit: LoadUnit }) {
  const { line, sets } = part;
  const instead = part.instead && (
    <span className="flex items-center gap-1.5 text-[13px] text-ink-2">
      <ArrowLeftRight className="size-3.5 shrink-0" aria-hidden="true" />À la place de {planned.name}
    </span>
  );
  if (line.rows) return <RowsResult part={part} instead={instead} skipped={log?.skipped ?? false} unit={unit} />;
  const result = describeSets(sets, unit);
  const verdict = lineVerdict(line, sets);
  const prescribed = prescriptionText(item, line);
  return (
    <div className="grid gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)]">
      <div className="flex min-w-0 flex-col">
        <span className="font-semibold">{line.name}</span>
        {instead}
        {prescribed && <span className="text-[13px] text-mute">Prévu : {prescribed}</span>}
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        {log?.skipped ? (
          <span className="text-sm text-mute">Exercice passé</span>
        ) : result.main ? (
          <>
            <span className="text-sm font-semibold tabular-nums">{result.main}</span>
            {result.drop && <span className="text-[13px] tabular-nums text-ink-2">Dégressive : {result.drop}</span>}
            {(result.rpe || verdict) && (
              <span className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
                {result.rpe}
                {verdict && <Badge tone={VERDICT_TONE[verdict]} className="px-2 py-0.5 text-xs">{RPE_VERDICT_LABELS[verdict]}</Badge>}
              </span>
            )}
          </>
        ) : (
          <span className="text-sm text-mute">Pas fait</span>
        )}
      </div>
    </div>
  );
}

function Thread({ log, comments, clientFirstName, placeholder, onSend }: { log: LogDetail; comments: CommentDto[]; clientFirstName: string | null; placeholder: string; onSend: (body: string) => Promise<unknown> }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError('');
    try {
      await onSend(body.trim());
      setBody('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible.');
    } finally {
      setBusy(false);
    }
  };
  // Le mot laissé par le client en fin de séance ouvre la conversation.
  const noteMine = clientFirstName === null;
  return (
    <Card className="flex flex-col gap-3 p-4 sm:p-5">
      <Label>Messages sur cette séance</Label>
      <div className="flex flex-col gap-2.5">
        {log.clientNote && <Bubble mine={noteMine} author={clientFirstName ?? 'Toi'} at={log.finishedAt ?? log.startedAt} body={log.clientNote} />}
        {comments.map((c) => (
          <Bubble key={c.id} mine={c.mine} author={c.mine ? 'Toi' : c.authorName} at={c.createdAt} body={c.body} />
        ))}
        {!log.clientNote && comments.length === 0 && <p className="text-sm text-mute">Aucun message pour l'instant.</p>}
      </div>
      <form onSubmit={submit} className="flex items-end gap-2">
        <label className="flex-1">
          <span className="sr-only">{placeholder}</span>
          <Textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} placeholder={placeholder} maxLength={2000} className="resize-none" />
        </label>
        <Button type="submit" variant="primary" busy={busy} disabled={!body.trim()} aria-label="Envoyer le message" className="min-h-[60px]">
          <Send className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">Envoyer</span>
        </Button>
      </form>
      {error && <p className="text-sm font-medium text-danger">{error}</p>}
    </Card>
  );
}

function Bubble({ mine, author, at, body }: { mine: boolean; author: string; at: string; body: string }) {
  return (
    <div className={cx('flex max-w-[88%] flex-col gap-1 rounded-2xl px-3.5 py-2.5', mine ? 'self-end bg-ink text-white' : 'self-start bg-soft text-ink')}>
      <span className={cx('text-xs font-semibold', mine ? 'text-white/70' : 'text-mute')}>
        {author} · {formatInstant(at)}
      </span>
      <span className="whitespace-pre-wrap break-words text-[15px]">{body}</span>
    </div>
  );
}

/**
 * Détail d'une séance faite : ce qui était prévu, ce qui a été fait, puis la conversation.
 * `clientFirstName` est renseigné quand c'est le coach qui regarde.
 */
export function LogView({ log: raw, clientFirstName, coachFirstName, onSend, hideTitle }: { log: LogDetail; clientFirstName: string | null; coachFirstName?: string; onSend: (body: string) => Promise<unknown>; hideTitle?: boolean }) {
  // Une séance gardée hors-ligne par une ancienne version de l'app peut avoir l'ancienne forme : on la relit.
  const log = useMemo(() => ({ ...raw, content: workoutContentSchema.parse(raw.content), unit: raw.unit ?? 'kg' }), [raw]);
  const day = dateOfInstant(log.finishedAt ?? log.startedAt);
  const verdict = rpeVerdict(log.rpeDelta);
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3 p-4 sm:p-5">
        {!hideTitle && (
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="display text-[28px]">{log.title}</h2>
            <span className="text-sm text-mute">
              {log.programTitle} · semaine {log.weekPosition}
            </span>
          </div>
        )}
        <p className="text-sm text-ink-2">
          {log.status === 'done' ? `Faite ${formatLongDate(day)}` : `Commencée ${formatLongDate(day)}, pas encore terminée`}
          {log.durationS ? ` · ${formatMinutes(log.durationS)}` : ''}
        </p>
        <div className="flex flex-wrap gap-2">
          <Badge>
            {plural(log.setsDone, 'série', 'séries')} sur {log.setsPlanned}
          </Badge>
          {log.volumeKg > 0 && <Badge>{formatVolume(log.volumeKg)} soulevés</Badge>}
          {log.sessionRpe !== null && <Badge>Difficulté ressentie : {log.sessionRpe} / 10</Badge>}
          {verdict && <Badge tone={VERDICT_TONE[verdict]}>{RPE_VERDICT_LABELS[verdict]}</Badge>}
        </div>
      </Card>

      {filledBlocks(log.content).map((block) => (
        <Card key={block.id} className="flex flex-col px-4 py-3 sm:px-5">
          <h3 className="flex items-center gap-2 py-1 text-xs font-bold uppercase tracking-wide text-mute">
            <span className={cx('size-2.5 shrink-0 rounded-full', BLOCK_DOT[block.kind])} aria-hidden="true" />
            {blockHeading(block)}
            {log.data.times?.[block.id] !== undefined && <span className="ml-auto normal-case tracking-normal text-ink">Temps : {formatClock(log.data.times[block.id])}</span>}
          </h3>
          <div className="divide-y divide-line">
            {block.items.flatMap((item) => namedLines(item).flatMap((line) => lineParts(line, log.data.items[item.id]?.lines[line.id]).map((part) => <LineResult key={`${line.id}-${part.from}`} item={item} planned={line} part={part} log={log.data.items[item.id]} unit={log.unit} />)))}
          </div>
        </Card>
      ))}

      <Thread log={log} comments={log.comments} clientFirstName={clientFirstName} placeholder={clientFirstName ? `Répondre à ${clientFirstName}…` : `Écrire à ${coachFirstName ?? 'ton coach'}…`} onSend={onSend} />
    </div>
  );
}
