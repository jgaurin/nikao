import { ArrowDown, ArrowUp, Copy, ImagePlus, Images, Plus, Star, Trash2, X } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { CTA_KINDS, SITE_ICONS, contactUrl, mainContact, siteImageUrl, type SectionOf, type SiteIcon, type SiteContent, type SiteSection } from '../../../shared/site.ts';
import { ApiFailure, errorMessage } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { shrink } from '../shared/Media.tsx';
import { CTA_ICON, CTA_LABELS, SITE_ICON } from '../shared/Site.tsx';
import { Button, Field, IconButton, Input, Textarea, useFeedback } from '../ui.tsx';

/** Les formulaires de chaque partie de la page publique (SiteEditor.tsx). */

/** Une liste d'éléments modifiables : ajouter, déplacer, supprimer. */
function Items<T>({ items, onChange, make, name, add, max, children }: { items: T[]; onChange: (items: T[]) => void; make: () => T; name: string; add: string; max: number; children: (item: T, set: (next: T) => void, i: number) => ReactNode }) {
  const swap = (i: number, by: number) => {
    const next = [...items];
    const [it] = next.splice(i, 1);
    next.splice(i + by, 0, it);
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-3">
      {items.map((item, i) => (
        <div key={i} role="group" aria-label={`${name} ${i + 1}`} className="flex flex-col gap-3 rounded-xl bg-soft p-3">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-bold text-mute">
              {name} {i + 1}
            </span>
            <span className="-my-1 flex">
              <IconButton label={`Monter : ${name} ${i + 1}`} disabled={i === 0} onClick={() => swap(i, -1)}>
                <ArrowUp className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton label={`Descendre : ${name} ${i + 1}`} disabled={i === items.length - 1} onClick={() => swap(i, 1)}>
                <ArrowDown className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton label={`Dupliquer : ${name} ${i + 1}`} disabled={items.length >= max} onClick={() => onChange([...items.slice(0, i + 1), structuredClone(item), ...items.slice(i + 1)])}>
                <Copy className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton label={`Supprimer : ${name} ${i + 1}`} onClick={() => onChange(items.filter((_, n) => n !== i))} className="hover:text-danger">
                <Trash2 className="size-4" aria-hidden="true" />
              </IconButton>
            </span>
          </div>
          {children(item, (next) => onChange(items.map((x, n) => (n === i ? next : x))), i)}
        </div>
      ))}
      {items.length < max && (
        <Button className="self-start" onClick={() => onChange([...items, make()])}>
          <Plus className="size-4" aria-hidden="true" />
          {add}
        </Button>
      )}
    </div>
  );
}

/** Une ligne = un point. */
function Lines({ label, value, onChange, max }: { label: string; value: string[]; onChange: (v: string[]) => void; max: number }) {
  return (
    <Field label={label} hint="Une ligne par point.">
      <Textarea value={value.join('\n')} onChange={(e) => onChange(e.target.value.split('\n').slice(0, max).map((l) => l.slice(0, 100)))} />
    </Field>
  );
}

const short = 'min-h-[64px]';

const ICON_NAMES: Record<SiteIcon, string> = { dumbbell: 'Haltère', target: 'Cible', heart: 'Cœur', flame: 'Flamme', calendar: 'Calendrier', phone: 'Téléphone', message: 'Message', chart: 'Progrès', timer: 'Chrono', apple: 'Pomme', home: 'Maison', users: 'Groupe', medal: 'Médaille', shield: 'Bouclier' };

/** Le pictogramme choisi, à côté de son titre (`children`) ; le toucher montre les autres. */
export function IconPicker({ value, onChange, children }: { value: SiteIcon; onChange: (icon: SiteIcon) => void; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const Current = SITE_ICON[value];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <button type="button" aria-expanded={open} aria-label={`Changer le pictogramme : ${ICON_NAMES[value]}`} title="Changer le pictogramme" onClick={() => setOpen(!open)} className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand text-on-brand">
          <Current className="size-5" aria-hidden="true" />
        </button>
        {children}
      </div>
      {open && (
        <div role="group" aria-label="Pictogramme" className="flex flex-wrap gap-1.5">
          {SITE_ICONS.map((k) => {
            const Icon = SITE_ICON[k];
            return (
              <button key={k} type="button" aria-label={ICON_NAMES[k]} title={ICON_NAMES[k]} aria-pressed={value === k} onClick={() => (onChange(k), setOpen(false))} className={cx('flex size-11 items-center justify-center rounded-xl', value === k ? 'bg-ink text-white' : 'bg-white ring-1 ring-line')}>
                <Icon className="size-[18px]" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function SectionForm({ s, set, content, setContent }: { s: SiteSection; set: (s: SiteSection) => void; content: SiteContent; setContent: (c: Partial<SiteContent>) => void }) {
  return (
    <>
      <Field label="Titre">
        <Input value={s.title} maxLength={80} onChange={(e) => set({ ...s, title: e.target.value })} />
      </Field>
      {s.kind === 'atouts' && (
        <Items items={s.items} onChange={(items) => set({ ...s, items })} make={() => ({ icon: 'dumbbell' as const, title: '', text: '' })} name="Atout" add="Ajouter un atout" max={6}>
          {(it, put) => (
            <>
              <IconPicker value={it.icon} onChange={(icon) => put({ ...it, icon })}>
                <Input aria-label="Titre de l'atout" placeholder="Titre" value={it.title} maxLength={60} onChange={(e) => put({ ...it, title: e.target.value })} />
              </IconPicker>
              <Textarea aria-label="Texte de l'atout" placeholder="Une phrase" value={it.text} maxLength={200} onChange={(e) => put({ ...it, text: e.target.value })} className={short} />
            </>
          )}
        </Items>
      )}
      {s.kind === 'apropos' && (
        <>
          <Field label="Texte">
            <Textarea value={s.text} maxLength={1500} onChange={(e) => set({ ...s, text: e.target.value })} />
          </Field>
          <Lines label="Points forts" value={s.points} max={6} onChange={(points) => set({ ...s, points })} />
          <ImageField label="Photo" value={s.image} onChange={(image) => set({ ...s, image })} />
        </>
      )}
      {s.kind === 'methode' && (
        <Items items={s.items} onChange={(items) => set({ ...s, items })} make={() => ({ title: '', text: '' })} name="Étape" add="Ajouter une étape" max={6}>
          {(it, put) => (
            <>
              <Input aria-label="Titre de l'étape" placeholder="Titre" value={it.title} maxLength={60} onChange={(e) => put({ ...it, title: e.target.value })} />
              <Textarea aria-label="Texte de l'étape" placeholder="Une phrase" value={it.text} maxLength={240} onChange={(e) => put({ ...it, text: e.target.value })} className={short} />
            </>
          )}
        </Items>
      )}
      {s.kind === 'offres' && <OffersForm s={s} set={set} />}
      {s.kind === 'resultats' && (
        <>
          <Consent>Seulement avec l'accord écrit de la personne.</Consent>
          <Items items={s.items} onChange={(items) => set({ ...s, items })} make={() => ({ before: '', after: '', name: '', text: '' })} name="Résultat" add="Ajouter un résultat" max={8}>
            {(it, put) => (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <ImageField label="Avant" value={it.before} onChange={(before) => put({ ...it, before })} />
                  <ImageField label="Après" value={it.after} onChange={(after) => put({ ...it, after })} />
                </div>
                <Input aria-label="Prénom" placeholder="Prénom" value={it.name} maxLength={60} onChange={(e) => put({ ...it, name: e.target.value })} />
                <Textarea aria-label="Ce qui a changé" placeholder="Ce qui a changé, en combien de temps" value={it.text} maxLength={240} onChange={(e) => put({ ...it, text: e.target.value })} className={short} />
              </>
            )}
          </Items>
        </>
      )}
      {s.kind === 'avis' && (
        <>
          <Consent>De vrais avis seulement, avec l'accord de la personne.</Consent>
          <Items items={s.items} onChange={(items) => set({ ...s, items })} make={() => ({ name: '', text: '' })} name="Avis" add="Ajouter un avis" max={12}>
            {(it, put) => (
              <>
                <Textarea aria-label="L'avis" placeholder="Ce que la personne t'a écrit" value={it.text} maxLength={500} onChange={(e) => put({ ...it, text: e.target.value })} />
                <Input aria-label="Prénom" placeholder="Prénom" value={it.name} maxLength={60} onChange={(e) => put({ ...it, name: e.target.value })} />
              </>
            )}
          </Items>
        </>
      )}
      {s.kind === 'galerie' && <GalleryForm s={s} set={set} />}
      {s.kind === 'video' && (
        <Field label="Lien YouTube">
          <Input type="url" value={s.url} placeholder="https://youtu.be/…" maxLength={300} onChange={(e) => set({ ...s, url: e.target.value.trim() })} />
        </Field>
      )}
      {s.kind === 'faq' && (
        <Items items={s.items} onChange={(items) => set({ ...s, items })} make={() => ({ q: '', a: '' })} name="Question" add="Ajouter une question" max={12}>
          {(it, put) => (
            <>
              <Input aria-label="La question" placeholder="La question" value={it.q} maxLength={140} onChange={(e) => put({ ...it, q: e.target.value })} />
              <Textarea aria-label="Ta réponse" placeholder="Ta réponse" value={it.a} maxLength={800} onChange={(e) => put({ ...it, a: e.target.value })} className={short} />
            </>
          )}
        </Items>
      )}
      {s.kind === 'contact' && (
        <>
          <Field label="Phrase">
            <Textarea value={s.text} maxLength={300} onChange={(e) => set({ ...s, text: e.target.value })} className={short} />
          </Field>
          <ContactForm content={content} set={setContent} />
        </>
      )}
    </>
  );
}

const Consent = ({ children }: { children: ReactNode }) => <p className="rounded-xl bg-warn-soft px-3.5 py-2.5 text-[14px] font-semibold text-warn-dark">{children}</p>;

function OffersForm({ s, set }: { s: SectionOf<'offres'>; set: (s: SiteSection) => void }) {
  return (
    <Items items={s.items} onChange={(items) => set({ ...s, items })} make={() => ({ name: '', price: '', per: '', points: [], star: false })} name="Offre" add="Ajouter une offre" max={6}>
      {(it, put, i) => (
        <>
          <Input aria-label="Nom de l'offre" placeholder="Nom" value={it.name} maxLength={60} onChange={(e) => put({ ...it, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <Input aria-label="Prix" placeholder="Prix, ex. 120 €" value={it.price} maxLength={20} onChange={(e) => put({ ...it, price: e.target.value })} />
            <Input aria-label="Durée" placeholder="Ex. par mois" value={it.per} maxLength={30} onChange={(e) => put({ ...it, per: e.target.value })} />
          </div>
          <Lines label="Ce qui est compris" value={it.points} max={8} onChange={(points) => put({ ...it, points })} />
          {/* Une seule offre en avant : sinon plus aucune ne l'est. */}
          <button type="button" aria-pressed={it.star} onClick={() => set({ ...s, items: s.items.map((o, n) => ({ ...o, star: n === i ? !it.star : false })) })} className={cx('inline-flex min-h-11 items-center gap-2 self-start rounded-[10px] border px-4 text-sm font-semibold', it.star ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white')}>
            <Star className={cx('size-4', it.star && 'fill-current')} aria-hidden="true" />
            Mettre en avant
          </button>
        </>
      )}
    </Items>
  );
}

function ContactForm({ content, set }: { content: SiteContent; set: (c: Partial<SiteContent>) => void }) {
  const { contact, cta } = content;
  const put = (patch: Partial<SiteContent['contact']>) => set({ contact: { ...contact, ...patch } });
  const ready = CTA_KINDS.filter((k) => contactUrl(k, contact));
  const main = mainContact(content);
  return (
    <>
      <Field label="Téléphone">
        <Input type="tel" value={contact.phone} placeholder="06 12 34 56 78" maxLength={30} onChange={(e) => put({ phone: e.target.value })} />
      </Field>
      <Field label="E-mail">
        <Input type="email" value={contact.email} maxLength={200} onChange={(e) => put({ email: e.target.value.trim() })} />
      </Field>
      <Field label="Instagram">
        <Input value={contact.instagram} placeholder="@ton.compte" maxLength={60} autoCapitalize="none" onChange={(e) => put({ instagram: e.target.value })} />
      </Field>
      <Field label="Lien de réservation">
        <Input type="url" value={contact.link} placeholder="https://calendly.com/…" maxLength={300} onChange={(e) => put({ link: e.target.value.trim() })} />
      </Field>
      {ready.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-ink-2">Bouton principal</span>
          <div role="group" aria-label="Bouton principal" className="flex flex-wrap gap-2">
            {ready.map((k) => {
              const Icon = CTA_ICON[k];
              return (
                <button key={k} type="button" aria-pressed={main?.kind === k} onClick={() => set({ cta: { ...cta, kind: k } })} className={cx('inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-[14px] font-semibold', main?.kind === k ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white')}>
                  <Icon className="size-4" aria-hidden="true" />
                  {CTA_LABELS[k]}
                </button>
              );
            })}
          </div>
          <Input aria-label="Texte du bouton principal" value={cta.label} maxLength={40} placeholder="Me contacter" onChange={(e) => set({ cta: { ...cta, label: e.target.value } })} />
        </div>
      )}
      <Field label="Ville">
        <Input value={contact.city} placeholder="Ex. Lyon et en ligne" maxLength={80} onChange={(e) => put({ city: e.target.value })} />
      </Field>
      <Field label="Carte professionnelle">
        <Input value={contact.card} placeholder="Ton numéro" maxLength={40} onChange={(e) => put({ card: e.target.value })} />
      </Field>
      <Field label="Mentions en bas de page">
        <Textarea value={contact.legal} placeholder="Ton nom, ton SIRET, ton adresse pro" maxLength={300} onChange={(e) => put({ legal: e.target.value })} className={short} />
      </Field>
    </>
  );
}

/* ───────── Les photos ───────── */

/** Réduite ici (1600 px), puis envoyée tout de suite : l'aperçu montre la vraie image. */
async function upload(file: File): Promise<string> {
  const blob = await shrink(file, 1600);
  const res = await fetch('/api/coach/site/images', { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' }, credentials: 'same-origin' }).catch(() => null);
  if (!res) throw new ApiFailure(0, 'offline', 'Pas de connexion. Vérifie ton réseau puis réessaie.');
  const data = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
  if (!res.ok || !data?.id) throw new ApiFailure(res.status, 'image', data?.message ?? "La photo n'a pas pu être envoyée.");
  return data.id;
}

export function ImageField({ label, value, onChange }: { label: string; value: string; onChange: (id: string) => void }) {
  const { toast } = useFeedback();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await upload(file));
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold text-ink-2">{label}</span>
      <input ref={input} type="file" accept="image/*" aria-label={`Choisir : ${label}`} className="hidden" onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ''))} />
      <div className="flex flex-wrap items-center gap-2">
        {value && <img src={siteImageUrl(value)} alt="" className="size-20 rounded-xl bg-soft object-cover" />}
        <Button busy={busy} onClick={() => input.current?.click()}>
          {!busy && <ImagePlus className="size-4" aria-hidden="true" />}
          {value ? 'Changer' : 'Ajouter'}
        </Button>
        {value && (
          <IconButton label={`Retirer : ${label}`} onClick={() => onChange('')} className="hover:text-danger">
            <Trash2 className="size-4" aria-hidden="true" />
          </IconButton>
        )}
      </div>
    </div>
  );
}

const MAX_PHOTOS = 12;

function GalleryForm({ s, set }: { s: SectionOf<'galerie'>; set: (s: SiteSection) => void }) {
  const { toast } = useFeedback();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const add = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    const images = [...s.images];
    try {
      if (files.length > MAX_PHOTOS - images.length) toast(`${MAX_PHOTOS} photos au plus.`, 'error');
      for (const f of files.slice(0, MAX_PHOTOS - images.length)) images.push(await upload(f));
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      set({ ...s, images });
      setBusy(false);
    }
  };
  const round = 'absolute flex size-11 items-center justify-center rounded-full bg-white text-ink shadow lg:size-8';
  return (
    <div className="flex flex-col gap-3">
      <input ref={input} type="file" accept="image/*" multiple aria-label="Choisir des photos" className="hidden" onChange={(e) => (void add([...(e.target.files ?? [])]), (e.target.value = ''))} />
      {s.images.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {s.images.map((id, i) => (
            <li key={id} className="relative">
              <img src={siteImageUrl(id)} alt={`Photo ${i + 1}`} className="aspect-square w-full rounded-xl bg-soft object-cover" />
              <button type="button" aria-label={`Retirer la photo ${i + 1}`} onClick={() => set({ ...s, images: s.images.filter((x) => x !== id) })} className={cx(round, 'right-1 top-1')}>
                <X className="size-4" aria-hidden="true" />
              </button>
              {i > 0 && (
                <button type="button" aria-label={`Mettre la photo ${i + 1} en premier`} title="En premier" onClick={() => set({ ...s, images: [id, ...s.images.filter((x) => x !== id)] })} className={cx(round, 'bottom-1 left-1')}>
                  <Star className="size-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {s.images.length < MAX_PHOTOS && (
        <Button busy={busy} className="self-start" onClick={() => input.current?.click()}>
          {!busy && <Images className="size-4" aria-hidden="true" />}
          Ajouter des photos
        </Button>
      )}
    </div>
  );
}
