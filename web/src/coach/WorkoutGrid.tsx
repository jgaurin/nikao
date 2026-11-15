import { ArrowDown, ArrowUp, ChevronDown, Copy, Library, ListOrdered, Plus, Rows3, Trash2, Video, X } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { ExerciseDto } from '../../../shared/api.ts';
import { normalizeLoad, parseCount, prettyDuration, type LoadUnit } from '../../../shared/parse.ts';
import {
  BLOCK_FORMATS,
  BLOCK_KINDS,
  BLOCK_LABELS,
  FIELD_KEYS,
  FORMAT_HINTS,
  FORMAT_LABELS,
  SET_KEYS,
  SET_TAGS,
  SET_TAG_LABELS,
  insertBlock,
  isCircuit,
  newBlock,
  newItem,
  newLine,
  newSetRow,
  uid,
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
import { TAG_ICON, TAG_STYLE } from '../shared/SetTag.tsx';
import { ExerciseThumb, PhotoPicker, savePhoto, type PhotoChoice } from '../shared/Media.tsx';
import { cx } from '../lib/format.ts';
import { ActionMenu, Button, ErrorNote, Field, Input, Modal, useFeedback } from '../ui.tsx';
import { api } from '../lib/api.ts';
import { exercisesQuery } from './ClientPage.tsx';

/**
 * Une séance, exercice par exercice : chaque exercice est une fiche avec des champs nommés en clair.
 * Le coach choisit les champs de chaque exercice (il en ajoute, il en retire) : séries et charge pour la
 * musculation, %RM et RPE pour la force, durée, distance et intensité pour le cardio et la perte de poids.
 * Aucun code à connaître : les durées s'écrivent en mots, et chaque champ explique ce qu'il attend.
 */

type ItemKey = 'sets' | 'rest';
type LineKey = Exclude<FieldKey, ItemKey>;
type FieldDef = { label: string; short?: string; hint: string; help: string; width: string; narrow?: string; duration?: boolean };

const FIELDS: Record<FieldKey, FieldDef> = {
  sets: { label: 'Séries', hint: '3', help: 'Nombre de séries (ou de tours). Tu peux écrire « 1 par bras ».', width: 'w-24' },
  reps: { label: 'Répétitions', hint: '8 à 12', help: 'Un nombre, une fourchette (« 8 à 12 ») ou « max ».', width: 'w-24', narrow: 'w-16', short: 'Rép.' },
  time: { label: 'Durée', hint: '3 min', help: 'Par exemple « 45 s », « 20 min » ou « 1 à 2 min ».', width: 'w-24', narrow: 'w-20', duration: true },
  distance: { label: 'Distance', hint: '5 km', help: 'En km ou en m : « 5 km », « 400 m ».', width: 'w-24', narrow: 'w-20', short: 'Dist.' },
  load: { label: 'Charge', hint: '90', help: 'En kg ou en livres (« 90 », « 200 lb ») ; l’unité s’ajoute toute seule. Ou en mots : « élastique », « poids du corps ».', width: 'w-28', narrow: 'w-20' },
  intensity: { label: 'Intensité', hint: 'zone 2', help: 'Allure, vitesse, fréquence cardiaque ou zone : « 10 km/h », « 140 bpm », « zone 2 ».', width: 'w-28', narrow: 'w-20', short: 'Intens.' },
  rpe: { label: 'RPE', hint: '8', help: 'Effort ressenti sur 10 : 10 = plus aucune répétition possible.', width: 'w-16', narrow: 'w-14' },
  rir: { label: 'RIR', hint: '2', help: 'Répétitions en réserve : combien il doit en rester « dans le réservoir » à la fin de la série.', width: 'w-16', narrow: 'w-14' },
  pctRm: { label: '%1RM', hint: '75 %', help: 'Pourcentage du 1RM (charge maximale sur une répétition). La charge est calculée pour le client si son 1RM est connu.', width: 'w-20', narrow: 'w-16' },
  tempo: { label: 'Tempo', hint: '3010', help: '4 chiffres, en secondes : descente, pause en bas, montée, pause en haut. X = explosif.', width: 'w-20', narrow: 'w-16' },
  rest: { label: 'Récup', hint: '2 min', help: 'Repos après la série : « 90 s », « 2 min », « 1 à 3 min ».', width: 'w-28', narrow: 'w-20', duration: true },
};

/** L'unité des charges du client : « 90 » tapé par le coach devient « 90 kg » ou « 90 lb ». */
const UnitContext = createContext<LoadUnit>('kg');

const isItemKey = (k: FieldKey): k is ItemKey => k === 'sets' || k === 'rest';

/** Champs affichés par défaut, tant que le coach n'a rien choisi pour l'exercice. */
const DEFAULT_FIELDS: Record<BlockKind, FieldKey[]> = {
  warmup: ['sets', 'reps', 'time'],
  main: ['sets', 'reps', 'load', 'tempo', 'rest'],
  cooldown: ['time', 'sets', 'reps'],
};
/** Dans un circuit, les tours et la récup sont ceux du bloc : un exercice n'a que ses répétitions, sa durée, sa charge… */
const CIRCUIT_FIELDS: Record<BlockKind, FieldKey[]> = { warmup: ['reps', 'time'], main: ['reps', 'load'], cooldown: ['reps', 'time'] };
/** Un exercice de la catégorie « Cardio » démarre avec ces champs (perte de poids, endurance). */
const CARDIO_FIELDS: FieldKey[] = ['sets', 'time', 'distance', 'intensity', 'rest'];

// Les séances écrites avant l'ajout d'un champ ne l'ont pas encore : absent = vide.
const lineHas = (line: WorkoutLine, k: SetKey): boolean => (k !== 'rest' && (line[k] ?? '') !== '') || (line.rows ?? []).some((r) => (r[k] ?? '') !== '');
const hasValue = (item: WorkoutItem, k: FieldKey): boolean => (k === 'sets' ? (item.sets ?? '') !== '' : (k === 'rest' && (item.rest ?? '') !== '') || item.lines.some((l) => lineHas(l, k as SetKey)));
const isBlank = (item: WorkoutItem): boolean => !FIELD_KEYS.some((k) => hasValue(item, k));
const visibleFields = (item: WorkoutItem, block: WorkoutBlock): FieldKey[] => {
  const circuit = isCircuit(block);
  const chosen = item.fields ?? (circuit ? CIRCUIT_FIELDS : DEFAULT_FIELDS)[block.kind];
  return FIELD_KEYS.filter((k) => (chosen.includes(k) || hasValue(item, k)) && !(circuit && isItemKey(k)));
};
const isDetailed = (item: WorkoutItem): boolean => item.lines.some((l) => l.rows !== null);

const ACCENT: Record<BlockKind, string> = { warmup: 'bg-warmup', main: 'bg-brand', cooldown: 'bg-cooldown' };

/* ───────── Suggestions d'exercices : liste positionnée en fixe pour ne jamais être rognée ───────── */

function useAnchorRect(anchor: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (!open || !anchor.current) return setRect(null);
    const el = anchor.current;
    setRect(el.getBoundingClientRect());
    const follow = () => {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) onClose();
      else setRect(r);
    };
    const close = () => onClose();
    window.addEventListener('resize', close);
    window.addEventListener('scroll', follow, true);
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', follow, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return rect;
}

function ExerciseInput({ value, onChange, library, autoFocus, onEnter, label, onPickList, onVideo }: { value: string; onChange: (name: string) => void; library: ExerciseDto[]; autoFocus: boolean; onEnter: () => void; label: string; onPickList: () => void; onVideo: (known: ExerciseDto | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const rect = useAnchorRect(input, open, () => setOpen(false));

  const matches = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return [];
    const active = library.filter((e) => !e.archived);
    const starts = active.filter((e) => e.name.toLowerCase().startsWith(q));
    const contains = active.filter((e) => !e.name.toLowerCase().startsWith(q) && e.name.toLowerCase().includes(q));
    const list = [...starts, ...contains].slice(0, 7);
    return list.length === 1 && list[0].name.toLowerCase() === q ? [] : list;
  }, [value, library]);

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  const pick = (name: string) => {
    onChange(name);
    setOpen(false);
    setIndex(-1);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (open && matches.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
        return;
      }
      if (e.key === 'Enter' && index >= 0) {
        e.preventDefault();
        return pick(matches[index].name);
      }
      if (e.key === 'Escape') return setOpen(false);
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      onEnter();
    }
  };

  const known = library.find((e) => e.name.toLowerCase() === value.trim().toLowerCase());
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <input
        ref={input}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setIndex(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={open && matches.length > 0}
        aria-autocomplete="list"
        aria-label={label}
        placeholder="Nom de l'exercice"
        maxLength={120}
        autoComplete="off"
        className="min-h-11 w-full min-w-0 rounded-lg border border-transparent bg-transparent px-2 text-[17px] font-semibold placeholder:font-normal placeholder:text-mute hover:border-line-2 focus:border-ink focus:bg-white focus:outline-none"
      />
      {value.trim() &&
        (known?.videoUrl || known?.imageUrl || known?.bankId ? (
          <button type="button" onClick={() => onVideo(known)} aria-label={`Vidéo et photo de ${known.name}`} title="Vidéo et photo" className="shrink-0 rounded-lg p-0.5 hover:bg-soft">
            <ExerciseThumb exercise={known} className="size-9" />
          </button>
        ) : (
          <button type="button" onClick={() => onVideo(known)} aria-label={`Ajouter une vidéo ou une photo à ${value.trim()}`} title="Ajouter une vidéo ou une photo" className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-mute hover:bg-soft hover:text-ink">
            <Plus className="size-3.5 max-sm:hidden" aria-hidden="true" />
            <Video className="size-4 sm:hidden" aria-hidden="true" />
            <span className="max-sm:sr-only">Vidéo, photo</span>
          </button>
        ))}
      <button type="button" onClick={onPickList} aria-label="Choisir dans ma liste d'exercices" title="Choisir dans ma liste d'exercices" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold text-ink-2 hover:bg-soft">
        <Library className="size-4" aria-hidden="true" />
        <span className="max-sm:sr-only">Ma liste</span>
      </button>
      {open && rect && matches.length > 0 && (
        <ul role="listbox" className="fixed z-40 max-h-72 overflow-y-auto rounded-xl border border-line-2 bg-white p-1 shadow-xl" style={{ left: rect.left, top: rect.bottom + 4, width: Math.max(rect.width, 280) }}>
          {matches.map((e, i) => (
            <li key={e.id} role="option" aria-selected={i === index}>
              <button type="button" tabIndex={-1} onPointerDown={(ev) => ev.preventDefault()} onClick={() => pick(e.name)} className={cx('flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-2.5 text-left text-[15px]', i === index ? 'bg-soft' : 'hover:bg-soft')}>
                <span className="font-medium">{e.name}</span>
                <span className="shrink-0 text-[13px] text-mute">{e.category}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ───────── Un champ nommé ───────── */

function FieldInput({ k, value, onChange, onEnter, onFocus, onRemove, hint, compact }: { k: FieldKey; value: string; onChange: (v: string) => void; onEnter: () => void; onFocus: () => void; onRemove?: () => void; hint?: string; compact?: boolean }) {
  const def = FIELDS[k];
  const unit = useContext(UnitContext);
  const [editing, setEditing] = useState(false);
  // Une durée s'affiche toujours en mots (« 1-3' » des anciennes fiches → « 1 à 3 min »), et s'enregistre ainsi en quittant le champ.
  const shown = def.duration && !editing ? prettyDuration(value) : value;
  return (
    <div className="group flex flex-col gap-1">
      <span className="flex items-center justify-between gap-1">
        <span aria-hidden="true" className={cx('font-semibold text-ink-2', compact ? 'text-xs' : 'text-[13px]')}>
          {compact ? (def.short ?? def.label) : def.label}
        </span>
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label={`Retirer le champ ${def.label}`} title={`Retirer « ${def.label} »`} className={cx('-my-1 -mr-1 flex size-6 items-center justify-center rounded text-mute/70 hover:bg-soft hover:text-danger focus:opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100', compact && 'max-sm:hidden')}>
            <X className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </span>
      <input
        value={shown}
        aria-label={def.label}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => {
          setEditing(true);
          onFocus();
        }}
        onBlur={() => {
          setEditing(false);
          if (def.duration && value && prettyDuration(value) !== value) onChange(prettyDuration(value));
          if (k === 'load' && value && normalizeLoad(value, unit) !== value) onChange(normalizeLoad(value, unit));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onEnter();
          }
        }}
        placeholder={hint ?? def.hint}
        maxLength={40}
        autoComplete="off"
        className={cx(
          'rounded-lg border px-2 text-center text-[15px] placeholder:text-transparent focus:border-ink focus:bg-white focus:outline-none focus:placeholder:text-mute/60',
          compact ? cx('min-h-10', def.narrow) : cx('min-h-11', def.width),
          value ? 'border-line-2 bg-white' : 'border-line bg-soft/60 hover:border-line-2',
          k === 'tempo' && 'font-semibold tracking-[0.15em]',
        )}
      />
    </div>
  );
}

const linkClass = 'inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-medium text-mute hover:bg-soft hover:text-ink';

/** Petit lien « + Consigne », « + Série dégressive »… pour ajouter ce qui n'est pas affiché. */
const AddLink = ({ onClick, children, icon }: { onClick: () => void; children: ReactNode; icon?: ReactNode }) => (
  <button type="button" onClick={onClick} className={linkClass}>
    {icon ?? <Plus className="size-3.5" aria-hidden="true" />}
    {children}
  </button>
);

const IconButton = ({ label, onClick, disabled, danger, desktop, mobile, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; desktop?: boolean; mobile?: boolean; children: ReactNode }) => (
  <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cx('flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-soft disabled:pointer-events-none disabled:opacity-25', danger && 'hover:text-danger', desktop && 'max-sm:hidden', mobile && 'sm:hidden')}>
    {children}
  </button>
);

/* ───────── Choisir un exercice dans sa liste ───────── */

function LibraryModal({ open, library, onClose, onPick }: { open: boolean; library: ExerciseDto[]; onClose: () => void; onPick: (exercise: ExerciseDto) => void }) {
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const q = query.trim().toLowerCase();
  const groups = useMemo(() => {
    const map = new Map<string, ExerciseDto[]>();
    for (const e of library) {
      if (e.archived || (q && !e.name.toLowerCase().includes(q))) continue;
      const key = e.category || 'Autres';
      map.set(key, [...(map.get(key) ?? []), e]);
    }
    return [...map.entries()].sort(([a], [b]) => (a === 'Autres' ? 1 : b === 'Autres' ? -1 : a.localeCompare(b, 'fr')));
  }, [library, q]);

  return (
    <Modal open={open} onClose={onClose} title="Choisir dans ma liste" footer={<Button onClick={onClose}>Annuler</Button>}>
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Chercher un exercice" aria-label="Chercher un exercice" />
      <div className="-mx-1 flex max-h-[50vh] flex-col gap-4 overflow-y-auto px-1">
        {groups.length === 0 && <p className="text-[15px] text-mute">{library.length ? 'Aucun exercice ne correspond.' : 'Ta liste est vide : ajoute des exercices dans « Exercices ».'}</p>}
        {groups.map(([category, list]) => (
          <div key={category} className="flex flex-col">
            <span className="mb-1 text-[13px] font-bold uppercase tracking-wide text-mute">{category}</span>
            {list.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => {
                  onPick(e);
                  onClose();
                }}
                className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-2 text-left text-[15px] font-medium hover:bg-soft"
              >
                {e.name}
                {e.videoUrl && <span className="text-[13px] text-mute">vidéo</span>}
              </button>
            ))}
          </div>
        ))}
      </div>
    </Modal>
  );
}

/* ───────── La vidéo et la photo d'un exercice (il rejoint la liste s'il n'y est pas) ───────── */

function VideoModal({ target, onClose }: { target: { name: string; known?: ExerciseDto } | null; onClose: () => void }) {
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
      <Field label="Lien de la vidéo (facultatif)" hint={target?.known ? 'Visible partout où cet exercice apparaît.' : 'L’exercice rejoint ta liste avec sa vidéo et sa photo.'}>
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" inputMode="url" autoFocus />
      </Field>
      <PhotoPicker current={target?.known} value={photo} onChange={setPhoto} name={target?.name ?? ''} />
      {save.isError && <ErrorNote error={save.error} />}
    </Modal>
  );
}

/* ───────── Les réglages d'un bloc circuit ───────── */

type ParamKey = 'rounds' | 'duration' | 'every' | 'work' | 'rest';
const PARAMS: Record<Exclude<WorkoutBlock['format'], 'classic'>, { key: ParamKey; label: string; hint: string; duration?: boolean }[]> = {
  circuit: [
    { key: 'rounds', label: 'Tours', hint: '3' },
    { key: 'rest', label: 'Récup entre les tours', hint: '2 min', duration: true },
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
  ],
};

function ParamInput({ label, value, hint, duration, onChange }: { label: string; value: string; hint: string; duration?: boolean; onChange: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[13px] font-semibold text-ink-2">{label}</span>
      <input
        value={duration && !editing ? prettyDuration(value) : value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setEditing(true)}
        onBlur={() => {
          setEditing(false);
          if (duration && value && prettyDuration(value) !== value) onChange(prettyDuration(value));
        }}
        placeholder={hint}
        maxLength={20}
        autoComplete="off"
        className={cx('min-h-11 w-28 rounded-lg border px-2 text-center text-[15px] placeholder:text-mute/50 focus:border-ink focus:bg-white focus:outline-none', value ? 'border-line-2 bg-white' : 'border-line bg-white/70')}
      />
    </label>
  );
}

/* ───────── La séance ───────── */

export function WorkoutGrid({ content, onChange, library, unit = 'kg' }: { content: WorkoutContent; onChange: (next: WorkoutContent) => void; library: ExerciseDto[]; unit?: LoadUnit }) {
  const { confirm } = useFeedback();
  const [focusId, setFocusId] = useState('');
  const [picker, setPicker] = useState<((exercise: ExerciseDto) => void) | null>(null);
  const [videoFor, setVideoFor] = useState<{ name: string; known?: ExerciseDto } | null>(null);

  const mutate = (fn: (draft: WorkoutContent) => void) => {
    const draft = structuredClone(content);
    fn(draft);
    onChange(draft);
  };
  const addItem = (bi: number) => {
    const item = newItem();
    mutate((d) => void d.blocks[bi].items.push(item));
    setFocusId(item.lines[0].id);
  };
  const addBlock = (kind: BlockKind) => mutate((d) => insertBlock(d, newBlock(kind)));
  const removeBlock = async (bi: number) => {
    const block = content.blocks[bi];
    const name = block.title.trim() || BLOCK_LABELS[block.kind];
    if (block.items.some((i) => i.lines.some((l) => l.name.trim())) && !(await confirm({ title: `Supprimer le bloc « ${name} » ?`, body: 'Ses exercices sont retirés de la séance.', confirmLabel: 'Supprimer', danger: true }))) return;
    mutate((d) => void d.blocks.splice(bi, 1));
  };

  return (
    <UnitContext.Provider value={unit}>
      <div className="flex flex-col gap-7">
      {content.blocks.map((block, bi) => {
        const items = block.items;
        const name = block.title.trim() || BLOCK_LABELS[block.kind];
        const setBlock = (patch: Partial<WorkoutBlock>) => mutate((d) => void Object.assign(d.blocks[bi], patch));
        const header = (
          <div className="flex min-w-0 items-center gap-1">
            <span aria-hidden="true" className={cx('mr-1 h-6 w-1.5 shrink-0 rounded-full', ACCENT[block.kind])} />
            <label className="min-w-0 flex-1">
              <span className="sr-only">Nom du bloc ({BLOCK_LABELS[block.kind]})</span>
              <input
                value={block.title}
                onChange={(e) => setBlock({ title: e.target.value })}
                placeholder={BLOCK_LABELS[block.kind]}
                maxLength={60}
                className="display w-full min-w-0 rounded-lg border border-transparent bg-transparent px-1.5 py-0.5 text-[24px] uppercase placeholder:text-ink hover:border-line-2 focus:border-ink focus:bg-white focus:outline-none focus:placeholder:text-mute/50"
              />
            </label>
            <IconButton label={`Monter le bloc ${name}`} disabled={bi === 0} onClick={() => mutate((d) => void d.blocks.splice(bi - 1, 0, ...d.blocks.splice(bi, 1)))} desktop>
              <ArrowUp className="size-4" aria-hidden="true" />
            </IconButton>
            <IconButton label={`Descendre le bloc ${name}`} disabled={bi === content.blocks.length - 1} onClick={() => mutate((d) => void d.blocks.splice(bi + 1, 0, ...d.blocks.splice(bi, 1)))} desktop>
              <ArrowDown className="size-4" aria-hidden="true" />
            </IconButton>
            <IconButton label={`Supprimer le bloc ${name}`} danger onClick={() => void removeBlock(bi)}>
              <Trash2 className="size-4" aria-hidden="true" />
            </IconButton>
          </div>
        );
        if (items.length === 0) {
          return (
            <section key={block.id} aria-label={name} className="flex flex-col gap-1 rounded-xl bg-soft/60 px-3 py-2.5">
              {header}
              <div className="flex flex-wrap items-center justify-between gap-x-3 pl-3.5">
                <span className="text-sm text-mute">vide, il n'apparaîtra pas chez le client</span>
                <AddLink onClick={() => addItem(bi)}>Ajouter un exercice</AddLink>
              </div>
            </section>
          );
        }
        const params = block.format === 'classic' ? [] : PARAMS[block.format];
        return (
          <section key={block.id} aria-label={name} className="flex flex-col gap-3">
            {header}
            <div className="flex flex-col gap-3 rounded-xl bg-soft/60 p-3 sm:ml-3.5">
              <div role="group" aria-label={`Format du bloc ${name}`} className="flex flex-wrap gap-1.5">
                {BLOCK_FORMATS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={block.format === f}
                    onClick={() => setBlock({ format: f, every: f === 'emom' && !block.every ? '1 min' : block.every })}
                    className={cx('min-h-9 shrink-0 rounded-full border px-3 text-[13px] font-semibold transition', block.format === f ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white text-ink hover:bg-soft')}
                  >
                    {FORMAT_LABELS[f]}
                  </button>
                ))}
              </div>
              <p className="text-sm text-ink-2">{FORMAT_HINTS[block.format]}</p>
              {params.length > 0 && (
                <div className="flex flex-wrap gap-2.5">
                  {params.map((param) => (
                    <ParamInput key={param.key} label={param.label} hint={param.hint} duration={param.duration} value={block[param.key]} onChange={(v) => setBlock({ [param.key]: v })} />
                  ))}
                </div>
              )}
            </div>
            {items.map((item, i) => (
              <ItemCard
                key={item.id}
                item={item}
                number={i + 1}
                block={block}
                library={library}
                focusId={focusId}
                isFirst={i === 0}
                isLast={i === items.length - 1}
                onEnter={() => (i === items.length - 1 ? addItem(bi) : undefined)}
                update={(fn) => mutate((d) => fn(d.blocks[bi].items[i]))}
                move={(delta) =>
                  mutate((d) => {
                    const list = d.blocks[bi].items;
                    const [moved] = list.splice(i, 1);
                    list.splice(i + delta, 0, moved);
                  })
                }
                duplicate={() =>
                  mutate((d) => {
                    const copy = structuredClone(d.blocks[bi].items[i]);
                    copy.id = uid();
                    for (const l of copy.lines) {
                      l.id = uid();
                      if (l.rows) for (const r of l.rows) r.id = uid();
                    }
                    d.blocks[bi].items.splice(i + 1, 0, copy);
                  })
                }
                remove={() => mutate((d) => d.blocks[bi].items.splice(i, 1))}
                focusLine={setFocusId}
                pickFromList={(onPick) => setPicker(() => onPick)}
                addVideo={(n, known) => setVideoFor({ name: n, known })}
              />
            ))}
            <AddLink onClick={() => addItem(bi)}>Ajouter un exercice</AddLink>
          </section>
        );
      })}

      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-dashed border-line-2 px-2 py-1.5">
        <span className="px-1 text-sm font-semibold text-ink-2">Ajouter un bloc :</span>
        {BLOCK_KINDS.map((kind) => (
          <AddLink key={kind} onClick={() => addBlock(kind)}>
            {BLOCK_LABELS[kind]}
          </AddLink>
        ))}
      </div>
      <LibraryModal open={picker !== null} library={library} onClose={() => setPicker(null)} onPick={(e) => picker?.(e)} />
      <VideoModal target={videoFor} onClose={() => setVideoFor(null)} />
      </div>
    </UnitContext.Provider>
  );
}

/* ───────── Les séries détaillées d'un exercice ───────── */

function TagMenu({ tag, onChange }: { tag: SetTag | null; onChange: (tag: SetTag | null) => void }) {
  const Icon = tag ? TAG_ICON[tag] : null;
  return (
    <ActionMenu
      label="Type de série"
      triggerClass={cx('inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[13px] font-bold', tag ? TAG_STYLE[tag] : 'text-mute hover:bg-white hover:text-ink')}
      trigger={
        <>
          {Icon && <Icon className="size-4" aria-hidden="true" />}
          {tag ? SET_TAG_LABELS[tag] : 'Type'}
          <ChevronDown className="size-3.5" aria-hidden="true" />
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

/** Les séries d'une ligne, une par une : chacune a ses valeurs et son rôle (montée, top set, back off, dégressive). */
function SetRows({ rows, keys, onRow, onAdd, onRemove, onRemoveField, onEnter, onFocusField }: { rows: SetRow[]; keys: SetKey[]; onRow: (i: number, patch: Partial<SetRow>) => void; onAdd: () => void; onRemove: (i: number) => void; onRemoveField?: (k: FieldKey) => void; onEnter: () => void; onFocusField: (k: FieldKey) => void }) {
  return (
    <div className="flex flex-col gap-1.5 sm:pl-9">
      {rows.map((row, i) => (
        <div key={row.id} className={cx('flex flex-wrap items-end gap-x-2 gap-y-1 rounded-lg border-l-4 bg-soft/60 px-2 py-1.5', row.tag === 'top' ? 'border-brand' : row.tag === 'drop' ? 'border-drop' : row.tag === 'ramp' ? 'border-warmup' : 'border-line-2')}>
          <div className="-mb-0.5 flex w-full items-center gap-1 sm:mb-0 sm:w-auto sm:self-center">
            <span className="w-8 shrink-0 text-center text-[13px] font-extrabold text-ink-2">S{i + 1}</span>
            <TagMenu tag={row.tag} onChange={(tag) => onRow(i, { tag })} />
            <span className="flex-1 sm:hidden" />
            {rows.length > 1 && (
              <IconButton label={`Retirer la série ${i + 1}`} danger onClick={() => onRemove(i)} mobile>
                <X className="size-4" aria-hidden="true" />
              </IconButton>
            )}
          </div>
          {keys.map((k) => (
            <FieldInput key={k} k={k} compact value={row[k] ?? ''} onChange={(v) => onRow(i, { [k]: v })} onEnter={onEnter} onFocus={() => onFocusField(k)} onRemove={i === 0 && onRemoveField ? () => onRemoveField(k) : undefined} />
          ))}
          {rows.length > 1 && (
            <IconButton label={`Retirer la série ${i + 1}`} danger onClick={() => onRemove(i)} desktop>
              <X className="size-4" aria-hidden="true" />
            </IconButton>
          )}
        </div>
      ))}
      <AddLink onClick={onAdd}>Série</AddLink>
    </div>
  );
}

/* ───────── La fiche d'un exercice (ou d'un biset) ───────── */

type ItemCardProps = {
  item: WorkoutItem;
  number: number;
  block: WorkoutBlock;
  library: ExerciseDto[];
  focusId: string;
  isFirst: boolean;
  isLast: boolean;
  onEnter: () => void;
  update: (fn: (item: WorkoutItem) => void) => void;
  move: (delta: number) => void;
  duplicate: () => void;
  remove: () => void;
  focusLine: (id: string) => void;
  pickFromList: (onPick: (exercise: ExerciseDto) => void) => void;
  addVideo: (name: string, known: ExerciseDto | undefined) => void;
};

const rowFrom = (item: WorkoutItem, line: WorkoutLine, single: boolean): SetRow =>
  newSetRow({ reps: line.reps, time: line.time, distance: line.distance, load: line.load, intensity: line.intensity, rpe: line.rpe, rir: line.rir ?? '', pctRm: line.pctRm, tempo: line.tempo, rest: single ? item.rest : '' });

function ItemCard({ item, number, block, library, focusId, isFirst, isLast, onEnter, update, move, duplicate, remove, focusLine, pickFromList, addVideo }: ItemCardProps) {
  const { confirm } = useFeedback();
  const superset = item.lines.length > 1;
  const detailed = isDetailed(item) && !isCircuit(block);
  const [noteOpen, setNoteOpen] = useState(false);
  const [help, setHelp] = useState<FieldKey | null>(null);
  const name = item.lines.map((l) => l.name).filter(Boolean).join(' + ') || 'cet exercice';

  const visible = visibleFields(item, block);
  const addable = FIELD_KEYS.filter((k) => !visible.includes(k) && !(isCircuit(block) && isItemKey(k)) && !(detailed && k === 'sets'));
  const itemFields = visible.filter(isItemKey);
  const lineFields = visible.filter((k): k is LineKey => !isItemKey(k));
  // Séries détaillées : chaque série a ses valeurs, récup comprise (un biset garde sa récup commune).
  const rowKeys: SetKey[] = [...lineFields, ...(!superset && visible.includes('rest') ? (['rest'] as const) : [])];

  const addField = (k: FieldKey) => update((it) => void (it.fields = FIELD_KEYS.filter((x) => x === k || visible.includes(x))));
  const removeField = (k: FieldKey) =>
    update((it) => {
      it.fields = visible.filter((x) => x !== k);
      if (isItemKey(k)) it[k] = '';
      for (const l of it.lines) {
        if (k !== 'sets' && k !== 'rest') l[k] = '';
        if (k !== 'sets') for (const r of l.rows ?? []) r[k] = '';
      }
    });

  const onName = (index: number, value: string) => {
    const match = library.find((e) => e.name.toLowerCase() === value.trim().toLowerCase());
    update((it) => {
      Object.assign(it.lines[index], { name: value, exerciseId: match?.id ?? null });
      // Un exercice de cardio tout neuf prend les champs du cardio (durée, distance, intensité).
      if (match?.category === 'Cardio' && it.fields === null && isBlank(it) && !isCircuit(block)) it.fields = [...CARDIO_FIELDS];
    });
  };
  const field = (k: FieldKey, li = 0) => (
    <FieldInput
      key={k}
      k={k}
      value={(isItemKey(k) ? item[k] : item.lines[li][k]) ?? ''}
      onChange={(v) => update((it) => void (isItemKey(k) ? (it[k] = v) : (it.lines[li][k] = v)))}
      onEnter={onEnter}
      onFocus={() => setHelp(k)}
      onRemove={visible.length > 1 ? () => removeField(k) : undefined}
    />
  );
  const addToSuperset = () => {
    const added = newLine();
    update((it) => {
      if (isDetailed(it)) added.rows = (it.lines[0].rows ?? [newSetRow()]).map(() => newSetRow());
      it.lines.push(added);
      for (const l of it.lines) for (const r of l.rows ?? []) r.rest = '';
    });
    focusLine(added.id);
  };

  /** « Série par série » : les séries prennent chacune les valeurs actuelles, puis le coach les ajuste. */
  const detail = () =>
    update((it) => {
      const count = Math.max(1, parseCount(it.sets));
      for (const l of it.lines) l.rows = Array.from({ length: count }, () => rowFrom(it, l, it.lines.length === 1));
    });
  /** Retour aux séries identiques : on garde les valeurs de la première série (le nombre de séries est conservé). */
  const undetail = async () => {
    const differ = item.lines.some((l) => (l.rows ?? []).some((r) => r.tag !== null || SET_KEYS.some((k) => r[k] !== l.rows![0][k])));
    if (differ && !(await confirm({ title: 'Mêmes valeurs pour toutes les séries ?', body: 'Toutes les séries reprennent les valeurs de la première. Les différences entre séries (top set, back off, dégressive…) seront perdues.', confirmLabel: 'Simplifier' }))) return;
    update((it) => {
      const first = it.lines[0].rows;
      if (first) {
        it.sets = String(first.length);
        if (it.lines.length === 1 && first[0].rest) it.rest = first[0].rest;
      }
      for (const l of it.lines) {
        const r = l.rows?.[0];
        if (r) Object.assign(l, { reps: r.reps, time: r.time, distance: r.distance, load: r.load, intensity: r.intensity, rpe: r.rpe, rir: r.rir, pctRm: r.pctRm, tempo: r.tempo });
        l.rows = null;
      }
    });
  };

  const fieldAdder = addable.length > 0 && (
    <ActionMenu
      className="self-end pb-1"
      triggerClass={linkClass}
      trigger={
        <>
          <Plus className="size-3.5" aria-hidden="true" />
          Champ
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </>
      }
      actions={addable.map((k) => ({ label: FIELDS[k].label, onClick: () => addField(k) }))}
    />
  );
  const canDetail = !isCircuit(block);
  const bottomLinks = (
    <div className="-ml-2 flex flex-wrap gap-0.5 sm:pl-9">
      {!item.note && !noteOpen && <AddLink onClick={() => setNoteOpen(true)}>Consigne</AddLink>}
      {canDetail &&
        (detailed ? (
          <AddLink onClick={() => void undetail()} icon={<Rows3 className="size-3.5" aria-hidden="true" />}>
            Mêmes valeurs pour toutes les séries
          </AddLink>
        ) : (
          <AddLink onClick={detail} icon={<ListOrdered className="size-3.5" aria-hidden="true" />}>
            Série par série (top set, back off, dégressive…)
          </AddLink>
        ))}
      {item.lines.length < 4 && !isCircuit(block) && <AddLink onClick={addToSuperset}>{superset ? 'Exercice au biset' : 'Enchaîner un exercice (biset)'}</AddLink>}
    </div>
  );

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-3 sm:p-4" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHelp(null)}>
      {superset && <p className="text-sm font-semibold text-warmup-dark">Biset : enchaîne ces {item.lines.length} exercices sans repos entre eux</p>}

      {item.lines.map((line, li) => (
        <div key={line.id} className={cx('flex flex-col gap-2', superset && li > 0 && 'border-t border-line pt-3')}>
          <div className="flex min-w-0 items-center gap-1">
            <span aria-hidden="true" className="mr-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-soft text-[13px] font-bold text-ink-2">
              {superset ? `${number}${'abcd'[li]}` : number}
            </span>
            <ExerciseInput
              value={line.name}
              onChange={(v) => onName(li, v)}
              library={library}
              autoFocus={focusId === line.id}
              onEnter={onEnter}
              label={superset ? `Exercice ${li + 1} du biset` : 'Exercice'}
              onPickList={() => pickFromList((e) => onName(li, e.name))}
              onVideo={(known) => addVideo(line.name, known)}
            />
            {li === 0 ? (
              <>
                <IconButton label={`Monter ${name}`} disabled={isFirst} onClick={() => move(-1)} desktop>
                  <ArrowUp className="size-4" aria-hidden="true" />
                </IconButton>
                <IconButton label={`Descendre ${name}`} disabled={isLast} onClick={() => move(1)} desktop>
                  <ArrowDown className="size-4" aria-hidden="true" />
                </IconButton>
                <IconButton label={`Dupliquer ${name}`} onClick={duplicate} desktop>
                  <Copy className="size-4" aria-hidden="true" />
                </IconButton>
                <IconButton label={`Supprimer ${name}`} danger onClick={remove}>
                  <Trash2 className="size-4" aria-hidden="true" />
                </IconButton>
              </>
            ) : (
              <IconButton label={`Retirer ${line.name || 'cet exercice'} du biset`} danger onClick={() => update((it) => void it.lines.splice(li, 1))}>
                <X className="size-4" aria-hidden="true" />
              </IconButton>
            )}
          </div>
          {detailed && line.rows ? (
            <>
              <SetRows
                rows={line.rows}
                keys={rowKeys}
                onRow={(i, patch) => update((it) => void Object.assign(it.lines[li].rows![i], patch))}
                onAdd={() =>
                  update((it) => {
                    const rows = it.lines[li].rows!;
                    const last = rows[rows.length - 1];
                    rows.push(newSetRow({ ...last, id: uid(), tag: last.tag === 'top' ? 'backoff' : last.tag }));
                  })
                }
                onRemove={(i) => update((it) => void it.lines[li].rows!.splice(i, 1))}
                onRemoveField={visible.length > 1 ? removeField : undefined}
                onEnter={onEnter}
                onFocusField={setHelp}
              />
              {!superset && fieldAdder && <div className="-ml-2 sm:pl-9">{fieldAdder}</div>}
            </>
          ) : (
            <div className="flex flex-wrap items-end gap-2.5 sm:pl-9">
              {!superset && itemFields.includes('sets') && field('sets')}
              {lineFields.map((k) => field(k, li))}
              {!superset && itemFields.includes('rest') && field('rest')}
              {!superset && fieldAdder}
            </div>
          )}
        </div>
      ))}

      {superset && (itemFields.filter((k) => !(detailed && k === 'sets')).length > 0 || fieldAdder) && (
        <div className="flex flex-wrap items-end gap-2.5 border-t border-line pt-3 sm:pl-9">
          {itemFields.length > 0 && <span className="w-full text-[13px] font-semibold text-mute">Pour tout le biset</span>}
          {itemFields.filter((k) => !(detailed && k === 'sets')).map((k) => field(k))}
          {fieldAdder}
        </div>
      )}

      {help && <p className="rounded-lg bg-soft px-3 py-2 text-sm text-ink-2 sm:ml-9">{FIELDS[help].help}</p>}

      {(noteOpen || item.note) && (
        <div className="flex flex-col gap-1 sm:pl-9">
          <span className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-ink-2">Consigne pour le client</span>
            <button
              type="button"
              aria-label="Retirer la consigne"
              title="Retirer la consigne"
              onClick={() => {
                setNoteOpen(false);
                update((it) => void (it.note = ''));
              }}
              className="flex size-6 items-center justify-center rounded text-mute/70 hover:bg-soft hover:text-danger"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </span>
          <input
            value={item.note}
            aria-label="Consigne pour le client"
            onChange={(e) => update((it) => void (it.note = e.target.value))}
            onBlur={() => !item.note && setNoteOpen(false)}
            autoFocus={noteOpen && !item.note}
            placeholder="Ex. coudes serrés, amplitude complète"
            maxLength={400}
            className="min-h-11 w-full rounded-lg border border-line-2 bg-white px-3 text-[15px] focus:border-ink focus:outline-none"
          />
        </div>
      )}

      {bottomLinks}
    </div>
  );
}
