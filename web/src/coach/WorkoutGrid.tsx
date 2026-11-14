import { ArrowDown, ArrowUp, ChevronDown, Copy, Library, Plus, Trash2, X } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { ExerciseDto } from '../../../shared/api.ts';
import { prettyDuration } from '../../../shared/parse.ts';
import { BLOCK_KINDS, BLOCK_LABELS, FIELD_KEYS, newDrop, newItem, newLine, uid, type BlockKind, type FieldKey, type WorkoutContent, type WorkoutItem, type WorkoutLine } from '../../../shared/workout.ts';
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
type FieldDef = { label: string; hint: string; help: string; width: string; duration?: boolean };

const FIELDS: Record<FieldKey, FieldDef> = {
  sets: { label: 'Séries', hint: '3', help: 'Nombre de séries (ou de tours). Tu peux écrire « 1 par bras ».', width: 'w-24' },
  reps: { label: 'Répétitions', hint: '8 à 12', help: 'Un nombre, une fourchette (« 8 à 12 ») ou « max ».', width: 'w-24' },
  time: { label: 'Durée', hint: '3 min', help: 'Par exemple « 45 s », « 20 min » ou « 1 à 2 min ».', width: 'w-24', duration: true },
  distance: { label: 'Distance', hint: '5 km', help: 'En km ou en m : « 5 km », « 400 m ».', width: 'w-24' },
  load: { label: 'Charge', hint: '90 kg', help: 'En kg (« 90 kg »), ou en mots (« élastique », « poids du corps »).', width: 'w-28' },
  intensity: { label: 'Intensité', hint: 'zone 2', help: 'Allure, vitesse, fréquence cardiaque ou zone : « 10 km/h », « 140 bpm », « zone 2 ».', width: 'w-28' },
  rpe: { label: 'RPE', hint: '8', help: 'Effort ressenti sur 10 : 10 = plus aucune répétition possible.', width: 'w-16' },
  pctRm: { label: '% du max', hint: '75 %', help: 'Pourcentage de la charge maximale sur une répétition.', width: 'w-20' },
  tempo: { label: 'Tempo', hint: '3010', help: '4 chiffres, en secondes : descente, pause en bas, montée, pause en haut. X = explosif.', width: 'w-20' },
  rest: { label: 'Récup', hint: '2 min', help: 'Repos entre les séries : « 90 s », « 2 min », « 1 à 3 min ».', width: 'w-28', duration: true },
};

const isItemKey = (k: FieldKey): k is ItemKey => k === 'sets' || k === 'rest';

/** Champs affichés par défaut dans chaque bloc, tant que le coach n'a rien choisi pour l'exercice. */
const DEFAULT_FIELDS: Record<BlockKind, FieldKey[]> = {
  warmup: ['sets', 'reps', 'time'],
  main: ['sets', 'reps', 'load', 'tempo', 'rest'],
  cooldown: ['time', 'sets', 'reps'],
};
/** Un exercice de la catégorie « Cardio » démarre avec ces champs (perte de poids, endurance). */
const CARDIO_FIELDS: FieldKey[] = ['sets', 'time', 'distance', 'intensity', 'rest'];

// Les séances écrites avant l'ajout d'un champ ne l'ont pas encore : absent = vide.
const hasValue = (item: WorkoutItem, k: FieldKey): boolean => (isItemKey(k) ? (item[k] ?? '') !== '' : item.lines.some((l) => (l[k] ?? '') !== ''));
const isBlank = (item: WorkoutItem): boolean => !FIELD_KEYS.some((k) => hasValue(item, k));
const visibleFields = (item: WorkoutItem, kind: BlockKind): FieldKey[] => {
  const chosen = item.fields ?? DEFAULT_FIELDS[kind];
  return FIELD_KEYS.filter((k) => chosen.includes(k) || hasValue(item, k));
};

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
        (known?.videoUrl ? (
          <a href={known.videoUrl} target="_blank" rel="noreferrer" aria-label={`Voir la vidéo : ${known.name}`} className="shrink-0 rounded px-1 text-sm font-semibold text-brand-dark underline-offset-2 hover:underline">
            Vidéo
          </a>
        ) : (
          <button type="button" onClick={() => onVideo(known)} aria-label={`Ajouter une vidéo à ${value.trim()}`} className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-mute hover:bg-soft hover:text-ink">
            <Plus className="size-3.5" aria-hidden="true" />
            Vidéo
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

function FieldInput({ k, value, onChange, onEnter, onFocus, onRemove, hint }: { k: FieldKey; value: string; onChange: (v: string) => void; onEnter: () => void; onFocus: () => void; onRemove?: () => void; hint?: string }) {
  const def = FIELDS[k];
  const [editing, setEditing] = useState(false);
  // Une durée s'affiche toujours en mots (« 1-3' » des anciennes fiches → « 1 à 3 min »), et s'enregistre ainsi en quittant le champ.
  const shown = def.duration && !editing ? prettyDuration(value) : value;
  return (
    <div className="group flex flex-col gap-1">
      <span className="flex items-center justify-between gap-1">
        <span aria-hidden="true" className="text-[13px] font-semibold text-ink-2">
          {def.label}
        </span>
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label={`Retirer le champ ${def.label}`} title={`Retirer « ${def.label} »`} className="-my-1 -mr-1 flex size-6 items-center justify-center rounded text-mute/70 hover:bg-soft hover:text-danger focus:opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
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
          'min-h-11 rounded-lg border px-2 text-center text-[15px] placeholder:text-transparent focus:border-ink focus:bg-white focus:outline-none focus:placeholder:text-mute/60',
          def.width,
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

const IconButton = ({ label, onClick, disabled, danger, desktop, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; desktop?: boolean; children: ReactNode }) => (
  <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cx('flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-soft disabled:pointer-events-none disabled:opacity-25', danger && 'hover:text-danger', desktop && 'max-sm:hidden')}>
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

/* ───────── Ajouter la vidéo d'un exercice (il rejoint la liste s'il n'y est pas) ───────── */

function VideoModal({ target, onClose }: { target: { name: string; known?: ExerciseDto } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (target) setUrl('');
  }, [target]);
  const save = useMutation({
    mutationFn: async () => {
      // L'enregistrement automatique de la séance a pu ajouter l'exercice à la liste entre-temps : on relit la liste.
      const name = target!.name.trim();
      const list = await api<ExerciseDto[]>('/coach/exercises');
      const existing = list.find((e) => e.name.toLowerCase() === name.toLowerCase());
      return existing
        ? api(`/coach/exercises/${existing.id}`, { method: 'PATCH', body: { videoUrl: url.trim() } })
        : api('/coach/exercises', { body: { name, category: '', videoUrl: url.trim(), cues: '' } });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: exercisesQuery.queryKey });
      toast('Vidéo ajoutée.');
      onClose();
    },
  });
  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      title={`Vidéo · ${target?.name.trim() ?? ''}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" busy={save.isPending} disabled={!/^https?:\/\/\S+$/.test(url.trim())} onClick={() => save.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <Field label="Lien de la vidéo" hint={target?.known ? 'Elle sera visible partout où cet exercice apparaît.' : 'L’exercice rejoint ta liste avec cette vidéo.'}>
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" inputMode="url" autoFocus />
      </Field>
      {save.isError && <ErrorNote error={save.error} />}
    </Modal>
  );
}

/* ───────── La séance ───────── */

export function WorkoutGrid({ content, onChange, library }: { content: WorkoutContent; onChange: (next: WorkoutContent) => void; library: ExerciseDto[] }) {
  const [focusId, setFocusId] = useState('');
  const [picker, setPicker] = useState<((exercise: ExerciseDto) => void) | null>(null);
  const [videoFor, setVideoFor] = useState<{ name: string; known?: ExerciseDto } | null>(null);

  const mutate = (fn: (draft: WorkoutContent) => void) => {
    const draft = structuredClone(content);
    fn(draft);
    onChange(draft);
  };
  const addItem = (kind: BlockKind, lines = 1) => {
    const item = newItem({ lines: Array.from({ length: lines }, () => newLine()) });
    mutate((d) => void d[kind].push(item));
    setFocusId(item.lines[0].id);
  };
  const addLinks = (kind: BlockKind) => <AddLink onClick={() => addItem(kind)}>Ajouter un exercice</AddLink>;

  return (
    <div className="flex flex-col gap-7">
      {BLOCK_KINDS.map((kind) => {
        const items = content[kind];
        const title = (
          <h3 className="flex items-center gap-2.5">
            <span aria-hidden="true" className={cx('h-5 w-1.5 rounded-full', ACCENT[kind])} />
            <span className="display text-[24px]">{BLOCK_LABELS[kind]}</span>
          </h3>
        );
        if (items.length === 0) {
          return (
            <section key={kind} aria-label={BLOCK_LABELS[kind]} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-soft/60 px-4 py-3">
              <div className="flex flex-wrap items-baseline gap-x-3">
                {title}
                <span className="text-sm text-mute">vide, il n'apparaîtra pas chez le client</span>
              </div>
              {addLinks(kind)}
            </section>
          );
        }
        return (
          <section key={kind} aria-label={BLOCK_LABELS[kind]} className="flex flex-col gap-3">
            {title}
            {items.map((item, i) => (
              <ItemCard
                key={item.id}
                item={item}
                number={i + 1}
                kind={kind}
                library={library}
                focusId={focusId}
                isFirst={i === 0}
                isLast={i === items.length - 1}
                onEnter={() => (i === items.length - 1 ? addItem(kind) : undefined)}
                update={(fn) => mutate((d) => fn(d[kind][i]))}
                move={(delta) =>
                  mutate((d) => {
                    const [moved] = d[kind].splice(i, 1);
                    d[kind].splice(i + delta, 0, moved);
                  })
                }
                duplicate={() =>
                  mutate((d) => {
                    const copy = structuredClone(d[kind][i]);
                    copy.id = uid();
                    for (const l of copy.lines) l.id = uid();
                    d[kind].splice(i + 1, 0, copy);
                  })
                }
                remove={() => mutate((d) => d[kind].splice(i, 1))}
                focusLine={setFocusId}
                pickFromList={(onPick) => setPicker(() => onPick)}
                addVideo={(name, known) => setVideoFor({ name, known })}
              />
            ))}
            {addLinks(kind)}
          </section>
        );
      })}
      <LibraryModal open={picker !== null} library={library} onClose={() => setPicker(null)} onPick={(e) => picker?.(e)} />
      <VideoModal target={videoFor} onClose={() => setVideoFor(null)} />
    </div>
  );
}

/* ───────── La fiche d'un exercice (ou d'un biset) ───────── */

type ItemCardProps = {
  item: WorkoutItem;
  number: number;
  kind: BlockKind;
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

function ItemCard({ item, number, kind, library, focusId, isFirst, isLast, onEnter, update, move, duplicate, remove, focusLine, pickFromList, addVideo }: ItemCardProps) {
  const superset = item.lines.length > 1;
  const [noteOpen, setNoteOpen] = useState(false);
  const [help, setHelp] = useState<FieldKey | null>(null);
  const name = item.lines.map((l) => l.name).filter(Boolean).join(' + ') || 'cet exercice';

  const visible = visibleFields(item, kind);
  const addable = FIELD_KEYS.filter((k) => !visible.includes(k));
  const itemFields = visible.filter(isItemKey);
  const lineFields = visible.filter((k): k is LineKey => !isItemKey(k));

  const addField = (k: FieldKey) => update((it) => void (it.fields = FIELD_KEYS.filter((x) => x === k || visible.includes(x))));
  const removeField = (k: FieldKey) =>
    update((it) => {
      it.fields = visible.filter((x) => x !== k);
      if (isItemKey(k)) it[k] = '';
      else for (const l of it.lines) l[k] = '';
    });

  const onName = (index: number, value: string) => {
    const match = library.find((e) => e.name.toLowerCase() === value.trim().toLowerCase());
    update((it) => {
      Object.assign(it.lines[index], { name: value, exerciseId: match?.id ?? null });
      // Un exercice de cardio tout neuf prend les champs du cardio (durée, distance, intensité).
      if (match?.category === 'Cardio' && it.fields === null && isBlank(it)) it.fields = [...CARDIO_FIELDS];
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
    update((it) => void it.lines.push(added));
    focusLine(added.id);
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
  const bottomLinks = ((!item.note && !noteOpen) || (kind === 'main' && !item.drop) || item.lines.length < 4) && (
    <div className="-ml-2 flex flex-wrap gap-0.5 sm:pl-9">
      {!item.note && !noteOpen && <AddLink onClick={() => setNoteOpen(true)}>Consigne</AddLink>}
      {kind === 'main' && !item.drop && <AddLink onClick={() => update((it) => void (it.drop = newDrop()))}>Série dégressive</AddLink>}
      {item.lines.length < 4 && <AddLink onClick={addToSuperset}>{superset ? 'Exercice au biset' : 'Enchaîner un exercice (biset)'}</AddLink>}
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
          <div className="flex flex-wrap items-end gap-2.5 sm:pl-9">
            {!superset && itemFields.includes('sets') && field('sets')}
            {lineFields.map((k) => field(k, li))}
            {!superset && itemFields.includes('rest') && field('rest')}
            {!superset && fieldAdder}
          </div>
        </div>
      ))}

      {superset && (
        <div className="flex flex-wrap items-end gap-2.5 border-t border-line pt-3 sm:pl-9">
          {itemFields.length > 0 && <span className="w-full text-[13px] font-semibold text-mute">Pour tout le biset</span>}
          {itemFields.map((k) => field(k))}
          {fieldAdder}
        </div>
      )}

      {help && <p className="rounded-lg bg-soft px-3 py-2 text-sm text-ink-2 sm:ml-9">{FIELDS[help].help}</p>}

      {item.drop && (
        <div className="flex flex-wrap items-end gap-2.5 rounded-lg bg-drop-soft p-3 sm:ml-9">
          <span className="w-full text-sm font-semibold text-ok">Série dégressive : juste après chaque série, on baisse la charge et on continue</span>
          <FieldInput k="reps" value={item.drop.reps} onChange={(v) => update((it) => void (it.drop!.reps = v))} onEnter={onEnter} onFocus={() => setHelp(null)} hint="max" />
          <FieldInput k="load" value={item.drop.load} onChange={(v) => update((it) => void (it.drop!.load = v))} onEnter={onEnter} onFocus={() => setHelp(null)} />
          <FieldInput k="rpe" value={item.drop.rpe} onChange={(v) => update((it) => void (it.drop!.rpe = v))} onEnter={onEnter} onFocus={() => setHelp('rpe')} />
          <button type="button" onClick={() => update((it) => void (it.drop = null))} className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-ink-2 hover:bg-white hover:text-danger">
            <Trash2 className="size-4" aria-hidden="true" />
            Retirer
          </button>
        </div>
      )}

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
