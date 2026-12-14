import { ArrowDown, ArrowUp, Check, ChevronUp, Copy, CornerLeftDown, Flag, GripVertical, History, Hourglass, Link2, MessageSquareText, Pencil, Play, Plus, Repeat, Search, Timer, Trash2, Weight, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ExerciseDto, PreviousPerf } from '../../../shared/api.ts';
import { bankImages, exerciseImages, searchBank, type BankEntry } from '../../../shared/bank.ts';
import { formatDayMonth } from '../../../shared/dates.ts';
import { formatLoad, formatNumber, normalizeLoad, parseLoad, prettyDuration, type LoadUnit } from '../../../shared/parse.ts';
import { PROGRESS_STEPS, bumpLoad } from '../../../shared/progress.ts';
import {
  BLOCK_FORMATS,
  BLOCK_KINDS,
  BLOCK_LABELS,
  FIELD_KEYS,
  FORMAT_HINTS,
  FORMAT_LABELS,
  SET_TAGS,
  SET_TAG_LABELS,
  blockTitle,
  cloneBlock,
  formatText,
  insertBlock,
  isCircuit,
  newBlock,
  newItem,
  newLine,
  newSetRow,
  uid,
  withRows,
  type BlockKind,
  type FieldKey,
  type SetKey,
  type SetRow,
  type SetTag,
  type WorkoutBlock,
  type WorkoutContent,
  type WorkoutItem,
  type WorkoutLine,
} from '../../../shared/workout.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { ExerciseImages, Photo, PhotoPicker, savePhoto, type PhotoChoice } from '../shared/Media.tsx';
import { BLOCK_DOT } from '../shared/blocks.ts';
import { TAG_ICON, TAG_STYLE } from '../shared/SetTag.tsx';
import { ActionMenu, Button, ErrorNote, Field, GrowField, Input, Modal, useFeedback } from '../ui.tsx';
import { exercisesQuery } from './ClientPage.tsx';

/**
 * L'éditeur d'une séance (maquette v4 validée le 16/11/2026) : les blocs en sections, chaque exercice tient sur
 * une ligne (vignette, nom, résumé) ; un clic le déplie pour écrire **toutes ses séries, une par ligne**.
 * Des icônes plutôt que du texte : consigne, biset, dupliquer, supprimer. « Ajouter un exercice » en bas de chaque
 * bloc ouvre une fenêtre de recherche (ta liste, puis la banque d'images). On déplace un exercice par sa poignée.
 */

type FieldDef = { label: string; hint: string; width: string; duration?: boolean };
const FIELDS: Record<FieldKey, FieldDef> = {
  sets: { label: 'Séries', hint: '3', width: 'w-16' },
  reps: { label: 'Rép.', hint: '8', width: 'w-[68px]' },
  time: { label: 'Durée', hint: '45 s', width: 'w-20', duration: true },
  distance: { label: 'Distance', hint: '400 m', width: 'w-20' },
  load: { label: 'Charge', hint: '60', width: 'w-[88px]' },
  intensity: { label: 'Intensité', hint: 'zone 2', width: 'w-24' },
  rpe: { label: 'RPE', hint: '8', width: 'w-14' },
  rir: { label: 'RIR', hint: '2', width: 'w-14' },
  pctRm: { label: '%1RM', hint: '75', width: 'w-16' },
  tempo: { label: 'Tempo', hint: '3010', width: 'w-[76px]' },
  rest: { label: 'Récup', hint: '2 min', width: 'w-[84px]', duration: true },
};
const FIELD_HELP: Partial<Record<FieldKey, string>> = {
  rpe: 'RPE : effort ressenti sur 10',
  rir: 'RIR : répétitions en réserve',
  tempo: 'Tempo : descente, pause, montée, pause (X = explosif)',
  pctRm: '%1RM : pourcentage du 1RM',
};

/** Colonnes de départ, selon le bloc ; « + » dans l'en-tête en ajoute. */
const DEFAULT_KEYS: Record<BlockKind, SetKey[]> = { warmup: ['reps', 'time'], main: ['reps', 'load', 'rpe', 'tempo', 'rest'], cooldown: ['time', 'reps'] };
const CIRCUIT_KEYS: Record<BlockKind, SetKey[]> = { warmup: ['reps', 'time'], main: ['reps', 'load'], cooldown: ['reps', 'time'] };
const CARDIO_KEYS: SetKey[] = ['time', 'distance', 'intensity', 'rest'];
const ROW_KEYS = FIELD_KEYS.filter((k): k is SetKey => k !== 'sets');

const UnitContext = createContext<LoadUnit>('kg');
/** Ce que le client a fait la dernière fois, par exercice. */
const PreviousContext = createContext<Record<string, PreviousPerf>>({});

const lineHas = (line: WorkoutLine, k: SetKey): boolean => (k !== 'rest' && (line[k] ?? '') !== '') || (line.rows ?? []).some((r) => (r[k] ?? '') !== '');

/**
 * Les colonnes d'un exercice : celles choisies par le coach, plus celles déjà remplies. Pour un biset, la récup est
 * commune, et chaque exercice du biset a ses propres colonnes (`line`).
 */
function columnsOf(item: WorkoutItem, block: WorkoutBlock, line?: WorkoutLine): SetKey[] {
  const own = line && item.lines.length > 1 ? line.fields : null;
  const chosen = ((own ?? item.fields)?.filter((k): k is SetKey => k !== 'sets') ?? (isCircuit(block) ? CIRCUIT_KEYS : DEFAULT_KEYS)[block.kind]).slice();
  const lines = line && item.lines.length > 1 ? [line] : item.lines;
  const keys = ROW_KEYS.filter((k) => chosen.includes(k) || lines.some((l) => lineHas(l, k)));
  return item.lines.length > 1 || isCircuit(block) ? keys.filter((k) => k !== 'rest') : keys;
}

/* ───────── Petits éléments ───────── */

function IconBtn({ label, onClick, children, danger, className }: { label: string; onClick: () => void; children: ReactNode; danger?: boolean; className?: string }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={cx('flex size-11 shrink-0 items-center justify-center rounded-[10px] text-ink-2 hover:bg-soft lg:size-9', danger && 'hover:text-danger', className)}>
      {children}
    </button>
  );
}

const pill = 'inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-[13px] font-semibold';
const chip = `${pill} bg-soft`;

/** Une case du tableau des séries : les durées s'écrivent en mots, la charge reçoit son unité. */
function Cell({ k, value, onChange, label }: { k: SetKey; value: string; onChange: (v: string) => void; label: string }) {
  const unit = useContext(UnitContext);
  const def = FIELDS[k];
  const [editing, setEditing] = useState(false);
  return (
    <input
      value={def.duration && !editing ? prettyDuration(value) : value}
      aria-label={label}
      placeholder={def.hint}
      onChange={(e) => onChange(e.target.value)}
      onFocus={() => setEditing(true)}
      onBlur={() => {
        setEditing(false);
        if (def.duration && value && prettyDuration(value) !== value) onChange(prettyDuration(value));
        if (k === 'load' && value && normalizeLoad(value, unit) !== value) onChange(normalizeLoad(value, unit));
      }}
      maxLength={40}
      autoComplete="off"
      className={cx(
        'h-11 rounded-lg border px-1.5 text-center text-[15px] lg:h-10 placeholder:text-transparent focus:border-ink focus:bg-white focus:outline-none focus:placeholder:text-mute/50',
        def.width,
        value ? 'border-line-2 bg-white' : 'border-line bg-paper',
        k === 'tempo' && 'font-semibold tracking-[0.12em]',
      )}
    />
  );
}

/** Le numéro d'une série, avec son rôle (montée, top set, back off, dégressive) : on le touche pour le changer. */
function SetNumber({ n, tag, onChange }: { n: number; tag: SetTag | null; onChange: (tag: SetTag | null) => void }) {
  const Icon = tag ? TAG_ICON[tag] : null;
  return (
    <ActionMenu
      label={`Type de la série ${n}`}
      triggerClass={cx('flex h-11 w-[52px] items-center lg:h-10 justify-center gap-0.5 rounded-lg text-[13px] font-extrabold', tag ? TAG_STYLE[tag] : 'bg-soft text-ink-2 hover:bg-line')}
      trigger={
        <>
          {n}
          {Icon && <Icon className="size-3.5" aria-hidden="true" />}
        </>
      }
      actions={[
        { label: 'Série normale', onClick: () => onChange(null) },
        ...SET_TAGS.map((t) => {
          const TagIcon = TAG_ICON[t];
          return { label: SET_TAG_LABELS[t], icon: <TagIcon className="size-4" aria-hidden="true" />, onClick: () => onChange(t) };
        }),
      ]}
    />
  );
}

/** Le résumé d'un exercice replié : « 3 × 8 · 70 kg · RPE 8 · 2 min », ou ses séries quand elles diffèrent. */
function Summary({ item, block }: { item: WorkoutItem; block: WorkoutBlock }) {
  const line = item.lines[0];
  const rows = line.rows;
  const icon = 'size-3.5 text-mute';
  const values = (v: Partial<SetRow>, withCount?: number) => (
    <>
      {v.reps && <span className={chip}>{withCount ? `${withCount} × ${v.reps}` : <><Repeat className={icon} aria-hidden="true" />{v.reps}</>}</span>}
      {!v.reps && withCount && withCount > 1 && <span className={chip}>{withCount} séries</span>}
      {v.time && <span className={chip}><Timer className={icon} aria-hidden="true" />{prettyDuration(v.time)}</span>}
      {v.distance && <span className={chip}>{v.distance}</span>}
      {v.load && <span className={chip}><Weight className={icon} aria-hidden="true" />{v.load}</span>}
      {v.intensity && <span className={chip}>{v.intensity}</span>}
      {v.rpe && <span className={chip}>RPE {v.rpe}</span>}
      {v.rir && <span className={chip}>RIR {v.rir}</span>}
      {v.pctRm && <span className={chip}>{v.pctRm.replace(/\s*%$/, '')} %1RM</span>}
      {v.tempo && <span className={chip}>{v.tempo}</span>}
      {v.rest && <span className={chip}><Hourglass className={icon} aria-hidden="true" />{prettyDuration(v.rest)}</span>}
    </>
  );
  let body: ReactNode;
  if (!rows || isCircuit(block)) body = values(line);
  else {
    const same = rows.every((r) => r.tag === null && ROW_KEYS.every((k) => r[k] === rows[0][k]));
    body = same
      ? values(rows[0], rows.length)
      : rows.slice(0, 5).map((r, i) => {
          const Icon = r.tag ? TAG_ICON[r.tag] : null;
          return (
            <span key={r.id} className={r.tag ? cx(pill, TAG_STYLE[r.tag]) : chip}>
              {Icon && <Icon className="size-3.5" aria-hidden="true" />}
              {[r.reps || r.time && prettyDuration(r.time), r.load].filter(Boolean).join(' × ') || `S${i + 1}`}
            </span>
          );
        });
    if (!same && rows.length > 5) body = <>{body}<span className={chip}>+{rows.length - 5}</span></>;
  }
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {body}
      {item.note && (
        <span className={chip} title={item.note}>
          <MessageSquareText className={icon} aria-label="Consigne" />
        </span>
      )}
    </span>
  );
}

/* ───────── La dernière fois : ce que le client a vraiment fait, sous les yeux du coach quand il écrit ───────── */

const doneText = (s: PreviousPerf['sets'][number], unit: LoadUnit): string => `${s.loadKg ? `${formatLoad(s.loadKg, unit)} × ${s.reps}` : `${s.reps} rép.`}${s.rpe !== null ? ` · RPE ${formatNumber(s.rpe)}` : ''}`;

/** La meilleure série de la dernière fois : la plus lourde, puis la plus longue. */
const topSet = (perf: PreviousPerf) => [...perf.sets].sort((a, b) => (b.loadKg ?? -1) - (a.loadKg ?? -1) || b.reps - a.reps)[0];

function LastTop({ perf }: { perf: PreviousPerf }) {
  const unit = useContext(UnitContext);
  return (
    <span title={`La dernière fois, le ${formatDayMonth(perf.on)}`} className="flex items-center gap-1 text-[13px] text-mute">
      <History className="size-3.5 shrink-0" aria-label="La dernière fois" />
      {doneText(topSet(perf), unit)}
    </span>
  );
}

function LastTime({ perf, onReuse }: { perf: PreviousPerf; onReuse?: () => void }) {
  const unit = useContext(UnitContext);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
      <span className="flex items-center gap-1 font-semibold text-mute">
        <History className="size-3.5 shrink-0" aria-hidden="true" />
        Fait le {formatDayMonth(perf.on)}
      </span>
      {perf.sets.slice(0, 8).map((s, i) => (
        <span key={i} className={chip}>
          {doneText(s, unit)}
        </span>
      ))}
      {onReuse && (
        <button type="button" onClick={onReuse} title="Mettre ces charges dans les séries" className="inline-flex h-11 items-center gap-1 rounded-lg px-2 font-semibold text-ink-2 hover:bg-soft lg:h-8">
          <CornerLeftDown className="size-3.5" aria-hidden="true" />
          Reprendre
        </button>
      )}
    </div>
  );
}

/* ───────── Ajouter des exercices : ta liste, puis la banque d'images ───────── */

let bankIndex: Promise<BankEntry[]> | null = null;
const loadBank = (): Promise<BankEntry[]> => (bankIndex ??= fetch('/banque/index.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('Banque indisponible.')))).catch((err) => ((bankIndex = null), Promise.reject(err))));

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

type Pick = { name: string; exerciseId: string | null; category: string };

function AddExerciseModal({ target, library, onClose, onAdd }: { target: { title: string } | null; library: ExerciseDto[]; onClose: () => void; onAdd: (picks: Pick[]) => void }) {
  const qc = useQueryClient();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [chosen, setChosen] = useState<Map<string, { pick: Pick; bank?: BankEntry }>>(new Map());
  const bank = useQuery({ queryKey: ['banque'], queryFn: loadBank, staleTime: Infinity, enabled: target !== null });
  useEffect(() => {
    if (target) {
      setQuery('');
      setCategory('');
      setChosen(new Map());
    }
  }, [target]);

  const active = library.filter((e) => !e.archived);
  const categories = [...new Set(active.map((e) => e.category).filter(Boolean))];
  const q = norm(query.trim());
  const mine = active.filter((e) => (!category || e.category === category) && (!q || norm(e.name).includes(q))).slice(0, 40);
  const known = new Set(active.map((e) => e.bankId).filter(Boolean));
  const fromBank = q && bank.data ? searchBank(bank.data, query, 12).filter((e) => !known.has(e.id)) : [];
  const exact = active.some((e) => norm(e.name) === q);

  const toggle = (key: string, value: { pick: Pick; bank?: BankEntry }) =>
    setChosen((old) => {
      const next = new Map(old);
      if (next.has(key)) next.delete(key);
      else next.set(key, value);
      return next;
    });
  const add = useMutation({
    mutationFn: async () => {
      const picks: Pick[] = [];
      for (const { pick, bank: entry } of chosen.values()) {
        // Une image de la banque devient un exercice de ta liste (nom en français s'il est connu).
        if (entry) {
          const created = await api<ExerciseDto>('/coach/exercises', { body: { name: pick.name, category: '', videoUrl: '', cues: '', bankId: entry.id } }).catch(() => null);
          picks.push({ ...pick, exerciseId: created?.id ?? null });
        } else picks.push(pick);
      }
      return picks;
    },
    onSuccess: (picks) => {
      void qc.invalidateQueries({ queryKey: exercisesQuery.queryKey });
      onAdd(picks);
      onClose();
    },
  });
  const card = (key: string, name: string, images: string[], value: { pick: Pick; bank?: BankEntry }, detail?: string) => {
    const on = chosen.has(key);
    return (
      <li key={key}>
        <button type="button" aria-pressed={on} onClick={() => toggle(key, value)} className={cx('relative flex w-full flex-col overflow-hidden rounded-xl bg-white text-left transition', on ? 'ring-2 ring-ink' : 'ring-1 ring-line hover:ring-line-2')}>
          <ExerciseImages images={images.slice(0, 1)} className="aspect-square w-full rounded-none" />
          {on && (
            <span className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-ink text-white">
              <Check className="size-4" strokeWidth={3} aria-hidden="true" />
            </span>
          )}
          <span data-extrait className="line-clamp-3 break-words px-2.5 pt-2 text-[14px] font-semibold leading-tight">{name}</span>
          <span className="truncate px-2.5 pb-2 text-xs text-mute">{detail}</span>
        </button>
      </li>
    );
  };
  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      wide
      title={`Ajouter à « ${target?.title ?? ''} »`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" disabled={!chosen.size} busy={add.isPending} onClick={() => add.mutate()}>
            <Plus className="size-4" aria-hidden="true" />
            Ajouter{chosen.size > 1 ? ` (${chosen.size})` : ''}
          </Button>
        </>
      }
    >
      <label className="relative flex items-center">
        <span className="sr-only">Chercher un exercice</span>
        <Search className="pointer-events-none absolute left-3 size-4 text-mute" aria-hidden="true" />
        <Input autoFocus type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Squat, développé couché…" className="pl-9" />
      </label>
      {categories.length > 0 && (
        <div className="flex gap-1.5 max-sm:-mx-5 max-sm:overflow-x-auto max-sm:px-5 max-sm:[scrollbar-width:none] sm:flex-wrap">
          {['', ...categories].map((c) => (
            <button key={c || 'tous'} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={cx('min-h-11 shrink-0 rounded-full px-3.5 text-[13px] lg:min-h-8 font-semibold', category === c ? 'bg-ink text-white' : 'bg-soft hover:bg-line')}>
              {c || 'Tous'}
            </button>
          ))}
        </div>
      )}
      <div className="-mx-1 flex max-h-[52vh] flex-col gap-4 overflow-y-auto px-1 pb-1">
        {mine.length > 0 && <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">{mine.map((e) => card(e.id, e.name, exerciseImages(e), { pick: { name: e.name, exerciseId: e.id, category: e.category } }, e.category))}</ul>}
        {fromBank.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-bold uppercase tracking-wide text-mute">Dans la banque d'images</span>
            <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">{fromBank.map((e) => card(`bank-${e.id}`, e.f || e.n, bankImages(e.id, e.i), { pick: { name: e.f || e.n, exerciseId: null, category: '' }, bank: e }, [e.m, e.e].filter(Boolean).join(' · ')))}</ul>
          </div>
        )}
        {!mine.length && !fromBank.length && <p className="text-[15px] text-mute">{q ? 'Aucun exercice ne correspond.' : 'Ta liste est vide.'}</p>}
        {q && !exact && (
          <button type="button" onClick={() => toggle(`new-${q}`, { pick: { name: query.trim(), exerciseId: null, category: '' } })} className={cx('flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[14px]', chosen.has(`new-${q}`) ? 'bg-ink text-white' : 'bg-soft hover:bg-line')}>
            <Pencil className="size-4 shrink-0" aria-hidden="true" />
            Pas trouvé ? <strong>Créer « {query.trim()} »</strong>
          </button>
        )}
      </div>
      {add.isError && <ErrorNote error={add.error} />}
    </Modal>
  );
}

/* ───────── La vidéo et l'image d'un exercice ───────── */

function MediaModal({ target, onClose }: { target: { name: string; known?: ExerciseDto } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const [url, setUrl] = useState('');
  const [photo, setPhoto] = useState<PhotoChoice>(null);
  useEffect(() => {
    if (target) {
      setUrl(target.known?.videoUrl ?? '');
      setPhoto(null);
    }
  }, [target]);
  const urlOk = url.trim() === '' || /^https?:\/\/\S+$/.test(url.trim());
  const changed = url.trim() !== (target?.known?.videoUrl ?? '') || photo !== null;
  const save = useMutation({
    mutationFn: async () => {
      // L'enregistrement automatique de la séance a pu ajouter l'exercice à la liste entre-temps : on relit la liste.
      const name = target!.name.trim();
      const list = await api<ExerciseDto[]>('/coach/exercises');
      const existing = list.find((e) => e.name.toLowerCase() === name.toLowerCase());
      const saved = existing
        ? await api<ExerciseDto>(`/coach/exercises/${existing.id}`, { method: 'PATCH', body: { videoUrl: url.trim() } })
        : await api<ExerciseDto>('/coach/exercises', { body: { name, category: '', videoUrl: url.trim(), cues: '' } });
      await savePhoto(saved.id, photo);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: exercisesQuery.queryKey });
      toast('Enregistré.');
      onClose();
    },
  });
  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      title={target?.name.trim() ?? ''}
      wide
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" busy={save.isPending} disabled={!urlOk || !changed} onClick={() => save.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <PhotoPicker current={target?.known} value={photo} onChange={setPhoto} name={target?.name ?? ''} />
      <Field label="Lien de la vidéo (facultatif)" hint="YouTube se lit dans l'app ; les autres liens s'ouvrent à part.">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" inputMode="url" />
      </Field>
      {save.isError && <ErrorNote error={save.error} />}
    </Modal>
  );
}

/* ───────── Les réglages d'un bloc ───────── */

type ParamKey = 'rounds' | 'duration' | 'every' | 'work' | 'rest' | 'restRounds';
const PARAMS: Record<Exclude<WorkoutBlock['format'], 'classic'>, { key: ParamKey; label: string; hint: string; duration?: boolean }[]> = {
  circuit: [
    { key: 'rounds', label: 'Tours', hint: '3' },
    { key: 'rest', label: 'Récup entre les tours', hint: '2 min', duration: true },
  ],
  fortime: [
    { key: 'rounds', label: 'Tours', hint: '3' },
    { key: 'duration', label: 'Temps limite', hint: '12 min', duration: true },
  ],
  amrap: [{ key: 'duration', label: 'Durée', hint: '12 min', duration: true }],
  emom: [
    { key: 'duration', label: 'Durée totale', hint: '10 min', duration: true },
    { key: 'every', label: 'Toutes les', hint: '1 min', duration: true },
  ],
  intervals: [
    { key: 'rounds', label: 'Tours', hint: '8' },
    { key: 'work', label: 'Effort', hint: '30 s', duration: true },
    { key: 'rest', label: 'Récup', hint: '15 s', duration: true },
    { key: 'restRounds', label: 'Entre les tours', hint: '1 min', duration: true },
  ],
};

function BlockModal({ block, canMove, onClose, onChange, onMove, onRemove, onDuplicate }: { block: WorkoutBlock | null; canMove: { up: boolean; down: boolean }; onClose: () => void; onChange: (patch: Partial<WorkoutBlock>) => void; onMove: (delta: number) => void; onRemove: () => void; onDuplicate: () => void }) {
  const params = block && block.format !== 'classic' ? PARAMS[block.format] : [];
  return (
    <Modal
      open={block !== null}
      onClose={onClose}
      title={block ? blockTitle(block) : ''}
      footer={
        <>
          <div className="mr-auto flex gap-2">
            <Button onClick={onRemove} aria-label="Supprimer le bloc" title="Supprimer le bloc" className="w-11 px-0 hover:text-danger">
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
            <Button onClick={onDuplicate}>
              <Copy className="size-4" aria-hidden="true" />
              Dupliquer
            </Button>
          </div>
          <Button variant="primary" onClick={onClose}>
            OK
          </Button>
        </>
      }
    >
      {block && (
        <>
          <Field label="Nom du bloc">
            <Input value={block.title} onChange={(e) => onChange({ title: e.target.value })} placeholder={BLOCK_LABELS[block.kind]} maxLength={60} />
          </Field>
          <div className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold">Format</span>
            <div className="flex flex-wrap gap-1.5">
              {BLOCK_FORMATS.map((f) => (
                <button key={f} type="button" aria-pressed={block.format === f} onClick={() => onChange({ format: f, every: f === 'emom' && !block.every ? '1 min' : block.every })} className={cx('min-h-11 rounded-full border px-3.5 text-[13px] lg:min-h-9 font-semibold', block.format === f ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white hover:bg-soft')}>
                  {FORMAT_LABELS[f]}
                </button>
              ))}
            </div>
            <span className="text-[13px] text-mute">{FORMAT_HINTS[block.format]}</span>
          </div>
          {params.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              {params.map((p) => (
                <Field key={p.key} label={p.label}>
                  <Input
                    value={p.duration ? prettyDuration(block[p.key]) : block[p.key]}
                    onChange={(e) => onChange({ [p.key]: e.target.value })}
                    onBlur={(e) => p.duration && e.target.value && onChange({ [p.key]: prettyDuration(e.target.value) })}
                    placeholder={p.hint}
                    maxLength={20}
                  />
                </Field>
              ))}
            </div>
          )}
          {(canMove.up || canMove.down) && (
            <div className="flex gap-2">
              <Button size="sm" disabled={!canMove.up} onClick={() => onMove(-1)}>
                <ArrowUp className="size-4" aria-hidden="true" />
                Monter
              </Button>
              <Button size="sm" disabled={!canMove.down} onClick={() => onMove(1)}>
                <ArrowDown className="size-4" aria-hidden="true" />
                Descendre
              </Button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

/* ───────── Un exercice : replié (une ligne) ou déplié (ses séries) ───────── */

type RowProps = {
  item: WorkoutItem;
  block: WorkoutBlock;
  library: ExerciseDto[];
  open: boolean;
  first: boolean;
  last: boolean;
  onToggle: () => void;
  /** `removed` : ce qui vient d'être supprimé, pour proposer « Annuler ». */
  update: (fn: (item: WorkoutItem) => void, removed?: string) => void;
  remove: () => void;
  move: (delta: number) => void;
  duplicate: () => void;
  addToSuperset: () => void;
  openMedia: (line: WorkoutLine) => void;
  dragProps: { onGrip: () => void };
};

function ExerciseRow({ item, block, library, open, first, last, onToggle, update, remove, duplicate, move, addToSuperset, openMedia, dragProps }: RowProps) {
  const known = (line: WorkoutLine) => library.find((e) => (line.exerciseId && e.id === line.exerciseId) || e.name.toLowerCase() === line.name.trim().toLowerCase());
  const lines = item.lines;
  const main = lines[0];
  const circuit = isCircuit(block);
  const unit = useContext(UnitContext);
  const previous = useContext(PreviousContext);
  const lastOf = (line: WorkoutLine): PreviousPerf | undefined => (block.kind === 'main' ? previous[line.exerciseId ?? known(line)?.id ?? ''] : undefined);
  /** Toutes les charges chiffrées de l'exercice, un pas de plus ou de moins. */
  const step = PROGRESS_STEPS[unit][1];
  const hasLoads = !circuit && lines.some((l) => l.rows?.some((r) => parseLoad(r.load)));
  const shiftLoads = (delta: number) =>
    update((it) => {
      for (const l of it.lines) for (const r of l.rows ?? []) r.load = bumpLoad(r.load, delta, unit);
    });
  const name = lines.map((l) => l.name).filter(Boolean).join(' + ') || 'Exercice';

  const thumb = (line: WorkoutLine, size = 'size-11') => {
    const ex = known(line);
    const images = exerciseImages(ex);
    return (
      <button type="button" onClick={(e) => (e.stopPropagation(), openMedia(line))} aria-label={`Vidéo et image : ${line.name || 'exercice'}`} title="Vidéo et image" className={cx('group relative shrink-0 overflow-hidden rounded-[10px] bg-soft', size)}>
        <Photo src={images[0]} />
        {ex?.videoUrl && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/25">
            <Play className="size-4 fill-white text-white" aria-hidden="true" />
          </span>
        )}
      </button>
    );
  };
  const biset = lines.length > 1;
  // Biset : chaque exercice a ses colonnes et ses séries ; seul, l'exercice garde les siennes au niveau de l'exercice.
  const addColumn = (li: number, keys: SetKey[], k: SetKey) =>
    update((it) => {
      const next = [...keys, k].filter((x, i, a) => a.indexOf(x) === i);
      if (biset) it.lines[li].fields = next;
      else it.fields = next;
    });
  const removeColumn = (li: number, keys: SetKey[], k: SetKey) =>
    update(
      (it) => {
        const next = keys.filter((x) => x !== k);
        if (biset) it.lines[li].fields = next;
        else it.fields = next;
        for (const l of biset ? [it.lines[li]] : it.lines) {
          if (k !== 'rest') l[k] = '';
          for (const r of l.rows ?? []) r[k] = '';
        }
      },
      `Colonne ${FIELDS[k].label} retirée.`,
    );

  const action = 'inline-flex h-11 items-center lg:h-9 gap-1.5 rounded-lg px-2 text-[13px] font-semibold text-ink-2 hover:bg-soft';
  /** Une série de plus, sur le modèle de la dernière (après une top set : une back off). */
  const addSet = (only?: number) =>
    update((it) => {
      for (const l of only === undefined ? it.lines : [it.lines[only]]) {
        const list = (l.rows ??= []);
        const prev = list[list.length - 1];
        list.push(newSetRow(prev ? { ...prev, id: uid(), tag: prev.tag === 'top' ? 'backoff' : prev.tag } : {}));
      }
    });

  if (!open) {
    return (
      <div role="button" tabIndex={0} onClick={onToggle} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onToggle())} className="group flex cursor-pointer items-center gap-3 px-2.5 py-2.5 hover:bg-paper/70 sm:px-3">
        <span onPointerDown={dragProps.onGrip} onClick={(e) => e.stopPropagation()} className="hidden cursor-grab text-line-2 hover:text-mute sm:block" title="Glisser pour déplacer">
          <GripVertical className="size-4" aria-hidden="true" />
        </span>
        {thumb(main)}
        <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
          <span className="min-w-0 sm:w-56 sm:shrink-0">
            <strong className="block break-words text-[16px] leading-snug">{main.name || <span className="font-normal text-mute">Exercice sans nom</span>}</strong>
            {lines.length > 1 && (
              <span className="flex items-start gap-1 text-[12px] font-semibold text-ink-2">
                <Link2 className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {lines.slice(1).map((l) => l.name || '…').join(' + ')}
              </span>
            )}
            {lastOf(main) && <LastTop perf={lastOf(main)!} />}
          </span>
          <Summary item={item} block={block} />
        </span>
      </div>
    );
  }

  const tableFor = (line: WorkoutLine, li: number) => {
    const keys = columnsOf(item, block, line);
    const addable = ROW_KEYS.filter((k) => !keys.includes(k) && !((biset || circuit) && k === 'rest'));
    const rows = line.rows ?? [newSetRow()];
    const grid = { gridTemplateColumns: `${circuit ? '' : '52px '}${keys.map((k) => FIELDS[k].width.replace('w-[', '').replace(']', '').replace('w-', '')).map((w) => (/^\d+$/.test(w) ? `${Number(w) * 4}px` : w)).join(' ')} 40px` };
    const header = (
      <>
        {!circuit && <span />}
        {keys.map((k) => (
          <span key={k} title={FIELD_HELP[k]} className="group/col flex items-center gap-0.5 text-[12px] font-semibold text-mute">
            {FIELDS[k].label}
            {keys.length > 1 && (
              <button type="button" onClick={() => removeColumn(li, keys, k)} aria-label={`Retirer la colonne ${FIELDS[k].label}`} className="rounded p-0.5 text-mute/70 opacity-0 hover:text-danger group-hover/col:opacity-100 focus:opacity-100">
                <X className="size-3" aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
        {addable.length > 0 ? (
          <ActionMenu label="Ajouter une colonne" triggerClass="flex h-8 w-10 max-lg:h-11 items-center justify-center rounded-lg text-mute hover:bg-soft hover:text-ink" trigger={<Plus className="size-4" aria-label="Ajouter une colonne" />} actions={addable.map((k) => ({ label: FIELD_HELP[k] ?? FIELDS[k].label, onClick: () => addColumn(li, keys, k) }))} />
        ) : (
          <span />
        )}
      </>
    );
    if (circuit) {
      return (
        <div className="grid w-fit items-center gap-x-2 gap-y-1.5" style={grid}>
          {header}
          {keys.filter((k): k is Exclude<SetKey, 'rest'> => k !== 'rest').map((k) => (
            <Cell key={k} k={k} label={`${FIELDS[k].label} · ${line.name}`} value={line[k] ?? ''} onChange={(v) => update((it) => void (it.lines[li][k] = v))} />
          ))}
          <span />
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-1.5">
        <div className="grid w-fit items-center gap-x-2 gap-y-1.5" style={grid}>
          {header}
          {rows.map((row, i) => (
            <RowCells
              key={row.id}
              row={row}
              n={i + 1}
              keys={keys}
              name={line.name}
              canRemove={rows.length > 1}
              onRow={(patch) => update((it) => void Object.assign(it.lines[li].rows![i], patch))}
              onRemove={() => update((it) => void it.lines[li].rows!.splice(i, 1), `Série ${i + 1} supprimée.`)}
            />
          ))}
        </div>
        {biset && (
          <button type="button" onClick={() => addSet(li)} className={cx(action, '-ml-2 self-start')}>
            <Plus className="size-4" aria-hidden="true" />
            Série
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="relative rounded-2xl bg-white ring-2 ring-ink">
      <div onClick={(e) => e.target === e.currentTarget && onToggle()} title="Replier" className="flex cursor-pointer flex-wrap items-center gap-2 px-2.5 pt-2.5 sm:flex-nowrap sm:gap-3 sm:px-3">
        <span onPointerDown={dragProps.onGrip} className="hidden cursor-grab text-line-2 hover:text-mute sm:block" title="Glisser pour déplacer">
          <GripVertical className="size-4" aria-hidden="true" />
        </span>
        {thumb(main)}
        <div className="flex min-w-0 flex-1 flex-col">
        <GrowField
          label="Nom de l'exercice"
          value={main.name}
          onValue={(name) => {
            const match = library.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
            update((it) => void Object.assign(it.lines[0], { name, exerciseId: match?.id ?? null }));
          }}
          placeholder="Nom de l'exercice"
          maxLength={120}
          className="text-[17px] font-bold"
        />
          <GrowField label="Consigne pour le client" value={item.note} onValue={(note) => update((it) => void (it.note = note))} placeholder="Consigne : coudes serrés, amplitude complète…" maxLength={400} className="text-[14px] text-ink-2 placeholder:text-mute" />
        </div>
        <div className="flex shrink-0 items-center justify-end max-sm:w-full max-sm:border-b max-sm:border-line max-sm:pb-1">
          <IconBtn label="Monter" onClick={() => move(-1)} className={cx('sm:hidden', first && 'pointer-events-none opacity-25')}>
            <ArrowUp className="size-[18px]" aria-hidden="true" />
          </IconBtn>
          <IconBtn label="Descendre" onClick={() => move(1)} className={cx('sm:hidden', last && 'pointer-events-none opacity-25')}>
            <ArrowDown className="size-[18px]" aria-hidden="true" />
          </IconBtn>
          <IconBtn label={`Dupliquer ${name}`} onClick={duplicate}>
            <Copy className="size-[18px]" aria-hidden="true" />
          </IconBtn>
          <IconBtn label={`Supprimer ${name}`} danger onClick={remove}>
            <Trash2 className="size-[18px]" aria-hidden="true" />
          </IconBtn>
          <IconBtn label="Replier" onClick={onToggle}>
            <ChevronUp className="size-[18px]" aria-hidden="true" />
          </IconBtn>
        </div>
      </div>

      <div className="flex flex-col gap-3 px-2.5 pb-3 pt-2 sm:pl-[88px] sm:pr-3">
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          {lines.map((line, li) => (
            <div key={line.id} className={cx('flex flex-col gap-2', li > 0 && 'mt-3 border-t border-line pt-3')}>
              {lines.length > 1 && (
                <div className="flex items-center gap-2">
                  {li > 0 && thumb(line, 'size-8')}
                  {li === 0 ? (
                    <>
                      <span className="flex items-center gap-1 text-[13px] font-bold text-ink-2">
                        <Link2 className="size-4" aria-hidden="true" />
                        Biset : enchaîne sans repos
                      </span>
                      <IconBtn label={`Retirer ${line.name || 'cet exercice'} du biset`} danger onClick={() => update((it) => unlink(it, 0), `${line.name || 'Exercice'} retiré du biset.`)} className="ml-auto">
                        <X className="size-4" aria-hidden="true" />
                      </IconBtn>
                    </>
                  ) : (
                    <>
                      <input value={line.name} onChange={(e) => update((it) => void Object.assign(it.lines[li], { name: e.target.value, exerciseId: library.find((x) => x.name.toLowerCase() === e.target.value.trim().toLowerCase())?.id ?? null }))} aria-label={`Exercice ${li + 1} du biset`} className="min-w-0 rounded-lg border border-transparent px-1.5 py-1 text-[15px] font-bold hover:border-line-2 focus:border-ink focus:outline-none" />
                      <IconBtn label={`Retirer ${line.name || 'cet exercice'} du biset`} danger onClick={() => update((it) => unlink(it, li), `${line.name || 'Exercice'} retiré du biset.`)}>
                        <X className="size-4" aria-hidden="true" />
                      </IconBtn>
                    </>
                  )}
                </div>
              )}
              {lastOf(line) && (
                <LastTime
                  perf={lastOf(line)!}
                  onReuse={
                    line.rows?.length === lastOf(line)!.sets.length && lastOf(line)!.sets.some((s) => s.loadKg)
                      ? () =>
                          update((it) => {
                            const done = lastOf(line)!.sets;
                            it.lines[li].rows!.forEach((r, i) => {
                              const kg = done[i].loadKg;
                              if (kg) r.load = formatLoad(kg, unit);
                            });
                            // La colonne « Charge » réapparaît si le coach l'avait retirée.
                            const fields = lines.length > 1 ? it.lines[li].fields : it.fields;
                            if (fields && !fields.includes('load')) fields.push('load');
                          })
                      : undefined
                  }
                />
              )}
              {tableFor(line, li)}
            </div>
          ))}
        </div>
        <div className="-ml-2 flex flex-wrap gap-1">
          {!circuit && !biset && (
            <button type="button" onClick={() => addSet()} className={action}>
              <Plus className="size-4" aria-hidden="true" />
              Série
            </button>
          )}
          {lines.length < 4 && !circuit && (
            <button type="button" onClick={addToSuperset} className={action}>
              <Plus className="size-4" aria-hidden="true" />
              Enchaîner un exercice (biset)
            </button>
          )}
          {hasLoads && (
            <span role="group" aria-label="Toutes les charges" className="flex items-center rounded-lg ring-1 ring-line-2">
              <button type="button" onClick={() => shiftLoads(-step)} aria-label={`Baisser toutes les charges de ${formatNumber(step)} ${unit}`} title="Toutes les charges" className={action}>
                −{formatNumber(step)}
              </button>
              <Weight className="size-4 text-mute" aria-hidden="true" />
              <button type="button" onClick={() => shiftLoads(step)} aria-label={`Monter toutes les charges de ${formatNumber(step)} ${unit}`} title="Toutes les charges" className={action}>
                +{formatNumber(step)} {unit}
              </button>
            </span>
          )}
        </div>
        {lines.length > 1 && !circuit && (
          <label className="flex items-center gap-2 text-[13px] font-semibold text-mute">
            <Hourglass className="size-4" aria-hidden="true" />
            Récup après le biset
            <Cell k="rest" label="Récup après le biset" value={item.rest} onChange={(v) => update((it) => void (it.rest = v))} />
          </label>
        )}
      </div>
    </div>
  );
}

function RowCells({ row, n, keys, name, canRemove, onRow, onRemove }: { row: SetRow; n: number; keys: SetKey[]; name: string; canRemove: boolean; onRow: (patch: Partial<SetRow>) => void; onRemove: () => void }) {
  return (
    <>
      <SetNumber n={n} tag={row.tag} onChange={(tag) => onRow({ tag })} />
      {keys.map((k) => (
        <Cell key={k} k={k} label={`${FIELDS[k].label}, série ${n}${name ? `, ${name}` : ''}`} value={row[k] ?? ''} onChange={(v) => onRow({ [k]: v })} />
      ))}
      {canRemove ? (
        <button type="button" onClick={onRemove} aria-label={`Retirer la série ${n}`} className="flex h-8 w-10 items-center justify-center rounded-lg text-mute hover:bg-soft hover:text-danger max-lg:h-11">
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : (
        <span />
      )}
    </>
  );
}

/* ───────── La séance ───────── */

/** Un exercice tout neuf, prêt à remplir : 3 séries dans un bloc classique, une ligne de valeurs dans un circuit. */
/** Retire un exercice d'un biset ; s'il n'en reste qu'un, ses colonnes redeviennent celles de l'exercice. */
function unlink(item: WorkoutItem, li: number) {
  item.lines.splice(li, 1);
  if (item.lines.length === 1 && item.lines[0].fields) {
    item.fields = item.lines[0].fields;
    item.lines[0].fields = null;
  }
}

function freshItem(pick: { name: string; exerciseId: string | null; category: string }, block: WorkoutBlock): WorkoutItem {
  const cardio = pick.category === 'Cardio';
  const item = newItem({ lines: [newLine({ name: pick.name, exerciseId: pick.exerciseId })], fields: cardio && !isCircuit(block) ? [...CARDIO_KEYS] : null });
  if (!isCircuit(block)) item.lines[0].rows = Array.from({ length: cardio ? 1 : 3 }, () => newSetRow());
  return item;
}

const NO_PREVIOUS: Record<string, PreviousPerf> = {};

export function WorkoutGrid({ content: raw, onChange, library, unit = 'kg', previous = NO_PREVIOUS }: { content: WorkoutContent; onChange: (next: WorkoutContent) => void; library: ExerciseDto[]; unit?: LoadUnit; previous?: Record<string, PreviousPerf> }) {
  const { toast } = useFeedback();
  // Dans un bloc classique, chaque série s'écrit en entier : les anciennes séances sont dépliées à l'affichage.
  const content = useMemo(() => withRows(raw), [raw]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ bi: number; superset?: string } | null>(null);
  const [blockEdit, setBlockEdit] = useState<number | null>(null);
  const [media, setMedia] = useState<{ name: string; known?: ExerciseDto } | null>(null);
  const drag = useRef<{ bi: number; i: number } | null>(null);
  const [over, setOver] = useState<{ bi: number; i: number } | null>(null);

  // Supprimer ne demande rien, mais se rattrape d'un geste : « Annuler » remet la séance telle qu'elle était juste
  // avant. Dès qu'on modifie autre chose (ou qu'on change de séance), il disparaît : il n'efface jamais un travail fait après.
  const closeUndo = useRef<(() => void) | null>(null);
  useEffect(() => () => closeUndo.current?.(), []);
  const mutate = (fn: (draft: WorkoutContent) => void, removed?: string) => {
    closeUndo.current?.();
    closeUndo.current = null;
    const draft = structuredClone(content);
    fn(draft);
    onChange(draft);
    if (removed) closeUndo.current = toast(removed, 'ok', { label: 'Annuler', onClick: () => onChange(content) });
  };
  const moveItem = (from: { bi: number; i: number }, to: { bi: number; i: number }) =>
    mutate((d) => {
      const [moved] = d.blocks[from.bi].items.splice(from.i, 1);
      const target = from.bi === to.bi && to.i > from.i ? to.i - 1 : to.i;
      d.blocks[to.bi].items.splice(target, 0, moved);
    });
  const removeBlock = (bi: number) => {
    setBlockEdit(null);
    mutate((d) => void d.blocks.splice(bi, 1), `Bloc « ${blockTitle(content.blocks[bi])} » supprimé.`);
  };
  const editing = blockEdit !== null ? content.blocks[blockEdit] : null;

  return (
    <UnitContext.Provider value={unit}>
    <PreviousContext.Provider value={previous}>
      <div className="flex flex-col gap-7">
        {content.blocks.map((block, bi) => (
          <section key={block.id} aria-label={blockTitle(block)} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setBlockEdit(bi)} title="Réglages du bloc" className="group/bloc flex min-h-11 items-center gap-2 rounded-lg pr-2 hover:bg-soft lg:min-h-9">
                <span aria-hidden="true" className={cx('h-4 w-1 rounded-full', BLOCK_DOT[block.kind])} />
                <span className="display text-[19px]">{blockTitle(block)}</span>
                <Pencil className="size-3.5 text-mute" aria-hidden="true" />
              </button>
              {isCircuit(block) && (
                <button type="button" onClick={() => setBlockEdit(bi)} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line-2 bg-white lg:min-h-8 px-2.5 text-[13px] font-semibold hover:bg-soft">
                  <Flag className="size-3.5" aria-hidden="true" />
                  {FORMAT_LABELS[block.format]}
                  {formatText(block) ? ` · ${formatText(block)}` : ''}
                </button>
              )}
            </div>
            <div
              className="divide-y divide-line rounded-2xl bg-white ring-1 ring-line"
              onDragOver={(e) => {
                if (!drag.current) return;
                e.preventDefault();
                if (!block.items.length) setOver({ bi, i: 0 });
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (drag.current && over) moveItem(drag.current, over);
                drag.current = null;
                setOver(null);
              }}
            >
              {block.items.map((item, i) => (
                <div
                  key={item.id}
                  draggable={openId !== item.id}
                  onDragStart={(e) => {
                    // On ne déplace un exercice que par sa poignée.
                    if (drag.current?.bi !== bi || drag.current.i !== i) return e.preventDefault();
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', item.id);
                  }}
                  onDragEnd={() => {
                    drag.current = null;
                    setOver(null);
                  }}
                  onPointerUp={() => (drag.current = null)}
                  onDragOver={(e) => {
                    if (!drag.current) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    setOver({ bi, i: e.clientY > r.top + r.height / 2 ? i + 1 : i });
                  }}
                  className={cx('relative', over?.bi === bi && over.i === i && 'before:absolute before:inset-x-3 before:-top-px before:h-0.5 before:rounded before:bg-brand', over?.bi === bi && over.i === i + 1 && i === block.items.length - 1 && 'after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:rounded after:bg-brand')}
                >
                  <ExerciseRow
                    item={item}
                    block={block}
                    library={library}
                    open={openId === item.id}
                    first={i === 0}
                    last={i === block.items.length - 1}
                    onToggle={() => setOpenId(openId === item.id ? null : item.id)}
                    update={(fn, removed) => mutate((d) => fn(d.blocks[bi].items[i]), removed)}
                    remove={() => mutate((d) => void d.blocks[bi].items.splice(i, 1), `« ${item.lines.map((l) => l.name).filter(Boolean).join(' + ') || 'Exercice'} » supprimé.`)}
                    duplicate={() => {
                      const [copy] = cloneBlock({ ...block, items: [item] }).items;
                      mutate((d) => void d.blocks[bi].items.splice(i + 1, 0, copy));
                      setOpenId(copy.id);
                    }}
                    move={(delta) => moveItem({ bi, i }, { bi, i: delta > 0 ? i + 2 : i - 1 })}
                    addToSuperset={() => setAdding({ bi, superset: item.id })}
                    openMedia={(line) => setMedia({ name: line.name, known: library.find((e) => (line.exerciseId && e.id === line.exerciseId) || e.name.toLowerCase() === line.name.trim().toLowerCase()) })}
                    dragProps={{ onGrip: () => (drag.current = { bi, i }) }}
                  />
                </div>
              ))}
              <button type="button" onClick={() => setAdding({ bi })} className="flex w-full items-center gap-2 rounded-b-2xl px-4 py-3 text-left text-[14px] font-semibold text-mute hover:bg-paper/70 hover:text-ink">
                <Plus className="size-4" aria-hidden="true" />
                Ajouter un exercice
              </button>
            </div>
          </section>
        ))}

        <ActionMenu
          label="Ajouter un bloc"
          className="self-start"
          triggerClass="inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-[14px] font-semibold text-mute hover:bg-soft hover:text-ink"
          trigger={
            <>
              <Plus className="size-4" aria-hidden="true" />
              Ajouter un bloc
            </>
          }
          actions={BLOCK_KINDS.map((kind) => ({ label: BLOCK_LABELS[kind], onClick: () => mutate((d) => insertBlock(d, newBlock(kind))) }))}
        />
      </div>

      <AddExerciseModal
        target={adding ? { title: blockTitle(content.blocks[adding.bi]) } : null}
        library={library}
        onClose={() => setAdding(null)}
        onAdd={(picks) => {
          if (!adding) return;
          const { bi, superset } = adding;
          if (superset) {
            // Biset : les exercices choisis s'enchaînent avec celui-ci, avec autant de séries.
            mutate((d) => {
              const item = d.blocks[bi].items.find((x) => x.id === superset);
              if (!item) return;
              for (const p of picks.slice(0, 4 - item.lines.length)) {
                const line = newLine({ name: p.name, exerciseId: p.exerciseId });
                if (item.lines[0].rows) line.rows = item.lines[0].rows.map(() => newSetRow());
                item.lines.push(line);
              }
              for (const l of item.lines) for (const r of l.rows ?? []) r.rest = '';
            });
            return;
          }
          const items = picks.map((p) => freshItem(p, content.blocks[bi]));
          mutate((d) => void d.blocks[bi].items.push(...items));
          if (items.length === 1) setOpenId(items[0].id);
        }}
      />
      <BlockModal
        block={editing}
        canMove={{ up: (blockEdit ?? 0) > 0, down: blockEdit !== null && blockEdit < content.blocks.length - 1 }}
        onClose={() => setBlockEdit(null)}
        onChange={(patch) =>
          blockEdit !== null &&
          mutate((d) => {
            const block = d.blocks[blockEdit];
            // Classique → circuit : chaque exercice garde les valeurs de sa première série.
            if (patch.format && patch.format !== 'classic' && block.format === 'classic') {
              for (const item of block.items) {
                for (const line of item.lines) {
                  const first = line.rows?.[0];
                  if (first) for (const k of ROW_KEYS) if (k !== 'rest' && !line[k]) line[k] = first[k];
                }
              }
            }
            Object.assign(block, patch);
          })
        }
        onMove={(delta) => {
          if (blockEdit === null) return;
          mutate((d) => void d.blocks.splice(blockEdit + delta, 0, ...d.blocks.splice(blockEdit, 1)));
          setBlockEdit(blockEdit + delta);
        }}
        onRemove={() => blockEdit !== null && removeBlock(blockEdit)}
        onDuplicate={() => {
          if (blockEdit === null) return;
          mutate((d) => void d.blocks.splice(blockEdit + 1, 0, cloneBlock(d.blocks[blockEdit])));
          setBlockEdit(null);
          toast('Bloc dupliqué, juste en dessous.');
        }}
      />
      <MediaModal target={media} onClose={() => setMedia(null)} />
    </PreviousContext.Provider>
    </UnitContext.Provider>
  );
}
