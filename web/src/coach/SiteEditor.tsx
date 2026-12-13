import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, ExternalLink, Eye, EyeOff, Globe, Palette, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Brand } from '../../../shared/brand.ts';
import { SECTION_LABELS, SITE_LAYOUTS, SITE_MOODS, SITE_STARTERS, STARTER_LABELS, isFilled, mainContact, siteSlug, slugify, starterSite, type CoachSite, type PublicSite, type SectionKind, type SiteContent, type SiteLayout, type SiteMood, type SiteSection, type SiteStarter } from '../../../shared/site.ts';
import { api, ApiFailure, errorMessage } from '../lib/api.ts';
import { useUser } from '../lib/auth.tsx';
import { cx } from '../lib/format.ts';
import { Site } from '../shared/Site.tsx';
import { Badge, Button, Card, ErrorNote, Field, IconButton, Input, Modal, PageTitle, Spinner, Textarea, useFeedback } from '../ui.tsx';
import { IconPicker, ImageField, SectionForm } from './SiteForms.tsx';

/**
 * « Ma page » : la page publique du coach. Il choisit un modèle déjà écrit, change ce qu'il veut, et voit le résultat en
 * direct. Rien n'est public avant « Mettre en ligne ».
 */
const siteQuery = { queryKey: ['coach', 'site'], queryFn: () => api<CoachSite>('/coach/site') } as const;
const brandQuery = { queryKey: ['coach', 'brand'], queryFn: () => api<Brand>('/coach/brand') } as const;

const LAYOUT_LABELS: Record<SiteLayout, string> = { cote: 'Photo à côté', plein: 'Plein écran', centre: 'Centrée' };
const MOOD_LABELS: Record<SiteMood, string> = { clair: 'Claire', sombre: 'Sombre' };
const STARTER_HINTS: Record<SiteStarter, string> = { muscle: 'Prise de muscle, force, salle', forme: 'Reprise, santé, domicile', performance: 'Sportifs, clubs, compétitions', distance: 'Suivi en ligne', vide: 'Tu écris tout' };

type Draft = { slug: string; published: boolean; content: SiteContent };
type Panel = SectionKind | 'hero' | null;

/** L'adresse complète de la page : à son nom si les sous-domaines sont en place, sinon sur celle de l'app. */
function siteAddress(slug: string, domain: string): string {
  const { protocol, port, origin } = window.location;
  return domain ? `${protocol}//${slug}.${domain}${port ? `:${port}` : ''}` : `${origin}/c/${slug}`;
}
const bare = (url: string) => url.replace(/^https?:\/\//, '');

export function SitePage() {
  const site = useQuery(siteQuery);
  const brand = useQuery(brandQuery);
  const user = useUser();
  const [chosen, setChosen] = useState<SiteContent | null>(null);
  if (site.isPending || brand.isPending) return <Spinner />;
  if (site.isError || brand.isError) return <ErrorNote error={site.error ?? brand.error} retry={() => (void site.refetch(), void brand.refetch())} />;
  const content = site.data.content ?? chosen;
  if (!content)
    return (
      <>
        <PageTitle title="Ma page" subtitle="Ta page publique, à ton nom et à ton style. Choisis un point de départ, tout se modifie." />
        <Starters brand={brand.data} onPick={(s) => setChosen(starterSite(s, { firstName: user.firstName, email: user.email ?? '' }))} />
      </>
    );
  return <Editor saved={site.data} first={content} brand={brand.data} />;
}

/* ───────── Les modèles ───────── */

function Starters({ brand, onPick }: { brand: Brand; onPick: (s: SiteStarter) => void }) {
  const user = useUser();
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {SITE_STARTERS.map((s) => (
        <li key={s} className="min-w-0">
          <button type="button" onClick={() => onPick(s)} className="flex size-full flex-col overflow-hidden rounded-2xl border border-line bg-white text-left transition hover:border-ink">
            <span className="block h-[230px] w-full overflow-hidden border-b border-line">
              <span data-apercu aria-hidden="true" inert style={{ width: 1100, zoom: 0.38 }} className="block">
                <Site still home="" site={{ slug: '', firstName: user.firstName, lastName: user.lastName, brand, content: starterSite(s, { firstName: user.firstName, email: 'a@b.fr' }) }} />
              </span>
            </span>
            <span className="flex flex-col gap-0.5 p-4">
              <strong className="text-[17px]">{STARTER_LABELS[s]}</strong>
              <span className="text-[14px] text-mute">{STARTER_HINTS[s]}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Un autre modèle change les textes ; ce que le coach a apporté lui-même (photos, avis, vidéo, contacts) reste. */
function applyStarter(starter: SiteStarter, content: SiteContent, firstName: string): SiteContent {
  const fresh = starterSite(starter, { firstName });
  const own: SectionKind[] = ['resultats', 'avis', 'galerie', 'video'];
  const sections = fresh.sections.map((x): SiteSection => {
    const was = content.sections.find((s) => s.kind === x.kind);
    if (was && own.includes(x.kind)) return was;
    if (x.kind === 'apropos' && was?.kind === 'apropos') return { ...x, image: was.image };
    return x;
  });
  return { ...fresh, hero: { ...fresh.hero, image: content.hero.image }, cta: content.cta, contact: content.contact, sections };
}

/* ───────── L'éditeur ───────── */

const STORE = 'niikao.vitrine.brouillon';

function Editor({ saved, first, brand }: { saved: CoachSite; first: SiteContent; brand: Brand }) {
  const qc = useQueryClient();
  const user = useUser();
  const { toast, confirm } = useFeedback();
  const before = useMemo<Draft>(() => ({ slug: saved.slug, published: saved.published, content: first }), [saved, first]);
  const key = `${STORE}.${user.id}`;
  const [draft, setDraft] = useState<Draft>(() => {
    // Ce qui n'était pas enregistré (page quittée, rechargée) est toujours là.
    try {
      const kept = sessionStorage.getItem(key);
      if (kept) return { ...before, ...(JSON.parse(kept) as Draft), published: before.published };
    } catch {
      /* brouillon illisible : on repart de la page enregistrée */
    }
    return before;
  });
  const [panel, setPanel] = useState<Panel>(null);
  const [view, setView] = useState<'modifier' | 'apercu'>('modifier');
  const [device, setDevice] = useState<'telephone' | 'ordinateur'>('telephone');
  const [starters, setStarters] = useState(false);
  const [copied, setCopied] = useState(false);

  const { content } = draft;
  const dirty = saved.content === null || JSON.stringify(draft) !== JSON.stringify(before);
  const set = (patch: Partial<SiteContent>) => setDraft((d) => ({ ...d, content: { ...d.content, ...patch } }));
  const setSection = (next: SiteSection) => setDraft((d) => ({ ...d, content: { ...d.content, sections: d.content.sections.map((s) => (s.kind === next.kind ? next : s)) } }));
  const liveAddress = siteAddress(saved.slug, saved.domain);
  const slugError = siteSlug.safeParse(draft.slug).error?.issues[0]?.message;

  useEffect(() => {
    try {
      if (dirty) sessionStorage.setItem(key, JSON.stringify(draft));
      else sessionStorage.removeItem(key);
    } catch {
      /* navigation privée : pas de brouillon gardé */
    }
  }, [dirty, draft, key]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = useMutation({
    mutationFn: (published: boolean) => api<CoachSite>('/coach/site', { method: 'PUT', body: { slug: draft.slug, published, content: draft.content } }),
    onSuccess: (next, published) => {
      qc.setQueryData(siteQuery.queryKey, next);
      if (next.content) setDraft({ slug: next.slug, published: next.published, content: next.content });
      if (published) toast(saved.published ? 'Ta page est à jour.' : 'Ta page est en ligne !');
      else toast(saved.published ? "Ta page n'est plus en ligne." : 'Enregistré. Personne ne la voit encore.');
    },
    onError: (err) => toast(err instanceof ApiFailure && err.issues[0] ? `${placeOf(err.issues[0].path, content)} : ${err.issues[0].message}` : errorMessage(err), 'error'),
  });

  const open = (p: Panel) => {
    setPanel(p);
    setView('modifier');
    if (p) setTimeout(() => document.getElementById(`partie-${p}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  const publish = () => {
    if (mainContact(content)) return save.mutate(true);
    open('contact');
    toast('Ajoute au moins un moyen de te contacter.', 'error');
  };
  const withdraw = async () => {
    if (await confirm({ title: 'Retirer ta page ?', body: 'Le lien ne marchera plus. Tu pourras la remettre quand tu veux.', confirmLabel: 'Retirer', danger: true })) save.mutate(false);
  };
  const move = (i: number, by: number) => {
    const sections = [...content.sections];
    const [s] = sections.splice(i, 1);
    sections.splice(i + by, 0, s);
    set({ sections });
  };
  const copy = async () => {
    await navigator.clipboard.writeText(liveAddress).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const shown: PublicSite = { slug: draft.slug, firstName: user.firstName, lastName: user.lastName, brand, content };
  const tab = (on: boolean) => cx('min-h-11 rounded-full px-4 text-[14px] font-bold lg:min-h-9', on ? 'bg-white shadow-sm' : 'text-mute');
  const choice = (on: boolean) => (on ? 'ring-2 ring-ink' : 'ring-1 ring-line-2 hover:ring-ink-2');

  const actions = saved.published ? (
        <Button variant="primary" busy={save.isPending} disabled={!dirty || !!slugError} onClick={publish}>
          Enregistrer
        </Button>
      ) : (
        <>
          <Button busy={save.isPending} disabled={!dirty || !!slugError} onClick={() => save.mutate(false)}>
            Enregistrer
          </Button>
          <Button variant="primary" busy={save.isPending} disabled={!!slugError} onClick={publish}>
            <Globe className="size-4" aria-hidden="true" />
            Mettre en ligne
          </Button>
        </>
      );

  return (
    <>
      <div className="lg:sticky lg:top-0 lg:z-20 lg:-mx-3 lg:-my-3 lg:bg-paper lg:px-3 lg:py-3">
        <PageTitle title="Ma page" actions={<div className="hidden gap-2 lg:flex">{actions}</div>} />
      </div>
      <div role="group" aria-label="Affichage" className="grid grid-cols-2 rounded-full bg-line p-1 lg:hidden">
        {(['modifier', 'apercu'] as const).map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={tab(view === v)}>
            {v === 'modifier' ? 'Modifier' : 'Aperçu'}
          </button>
        ))}
      </div>

      <div className="grid items-start gap-6 pb-20 lg:grid-cols-2 lg:pb-0 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className={cx('flex min-w-0 flex-col gap-4', view === 'apercu' && 'max-lg:hidden')}>
          {/* L'adresse */}
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-[16px] font-bold">
                <Globe className="size-5" aria-hidden="true" />
                Adresse
              </h2>
              {saved.published ? <Badge tone="ok">En ligne</Badge> : <Badge>Pas en ligne</Badge>}
            </div>
            <Input aria-label="Adresse de ta page" value={draft.slug} maxLength={40} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setDraft({ ...draft, slug: e.target.value.toLowerCase().replace(/[\s_]/g, '-') })} onBlur={() => setDraft((d) => ({ ...d, slug: slugify(d.slug) || saved.slug }))} />
            {slugError ? <p className="text-[14px] text-danger">{slugError}</p> : <p className="text-[14px] font-semibold text-mute [overflow-wrap:anywhere]">{bare(siteAddress(draft.slug, saved.domain))}</p>}
            {saved.published && (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void copy()}>
                  {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                  {copied ? 'Copié' : 'Copier le lien'}
                </Button>
                <a href={liveAddress} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-line-2 bg-white px-4 text-sm font-semibold hover:bg-soft">
                  <ExternalLink className="size-4" aria-hidden="true" />
                  Ouvrir
                </a>
                <Button onClick={() => void withdraw()}>
                  <EyeOff className="size-4" aria-hidden="true" />
                  Retirer
                </Button>
              </div>
            )}
          </Card>

          {/* Le style */}
          <Card className="flex flex-col gap-4 p-4">
            <h2 className="text-[16px] font-bold">Style</h2>
            <div role="group" aria-label="Mise en page" className="grid grid-cols-3 gap-2">
              {SITE_LAYOUTS.map((l) => (
                <button key={l} type="button" aria-pressed={content.layout === l} onClick={() => set({ layout: l })} className={cx('flex flex-col items-center gap-2 rounded-xl p-2.5 text-[13px] font-semibold', choice(content.layout === l))}>
                  <LayoutIcon layout={l} />
                  {LAYOUT_LABELS[l]}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Ambiance" className="grid grid-cols-2 gap-2">
              {SITE_MOODS.map((m) => (
                <button key={m} type="button" aria-pressed={content.mood === m} onClick={() => set({ mood: m })} className={cx('flex min-h-11 items-center justify-center gap-2.5 rounded-xl text-[14px] font-semibold', choice(content.mood === m))}>
                  <span aria-hidden="true" className={cx('size-5 rounded-full border border-line-2', m === 'sombre' ? 'bg-ink' : 'bg-white')} />
                  {MOOD_LABELS[m]}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/coach/marque" className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-line-2 bg-white px-4 text-sm font-semibold hover:bg-soft">
                <Palette className="size-4" aria-hidden="true" />
                Couleur et logo
              </Link>
              <Button onClick={() => setStarters(true)}>
                <RefreshCw className="size-4" aria-hidden="true" />
                Changer de modèle
              </Button>
            </div>
          </Card>

          {/* Les parties de la page, dans l'ordre */}
          <Card className="divide-y divide-line overflow-hidden">
            <Part id="hero" label="Accueil" open={panel === 'hero'} onToggle={() => setPanel(panel === 'hero' ? null : 'hero')}>
              <Field label="Métier">
                <Input value={content.hero.kicker} maxLength={60} placeholder="Ex. Coach musculation" onChange={(e) => set({ hero: { ...content.hero, kicker: e.target.value } })} />
              </Field>
              <Field label="Titre">
                <Input value={content.hero.title} maxLength={90} onChange={(e) => set({ hero: { ...content.hero, title: e.target.value } })} />
              </Field>
              <Field label="Phrase">
                <Textarea value={content.hero.text} maxLength={300} onChange={(e) => set({ hero: { ...content.hero, text: e.target.value } })} />
              </Field>
              <ImageField label="Photo" value={content.hero.image} onChange={(image) => set({ hero: { ...content.hero, image } })} />
              {!content.hero.image && content.layout !== 'centre' && (
                <IconPicker value={content.hero.icon} onChange={(icon) => set({ hero: { ...content.hero, icon } })}>
                  <span className="text-[14px] font-semibold text-mute">À la place de la photo</span>
                </IconPicker>
              )}
            </Part>
            {content.sections.map((s, i) => {
              const label = SECTION_LABELS[s.kind];
              return (
                <Part
                  key={s.kind}
                  id={s.kind}
                  label={label}
                  open={panel === s.kind}
                  onToggle={() => setPanel(panel === s.kind ? null : s.kind)}
                  off={!s.on}
                  empty={s.on && !isFilled(s)}
                  tools={
                    <>
                      <IconButton label={`Monter : ${label}`} disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp className="size-4" aria-hidden="true" />
                      </IconButton>
                      <IconButton label={`Descendre : ${label}`} disabled={i === content.sections.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown className="size-4" aria-hidden="true" />
                      </IconButton>
                      <IconButton label={`${s.on ? 'Cacher' : 'Montrer'} : ${label}`} onClick={() => setSection({ ...s, on: !s.on })}>
                        {s.on ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4 text-mute" aria-hidden="true" />}
                      </IconButton>
                    </>
                  }
                >
                  <SectionForm s={s} set={setSection} content={content} setContent={set} />
                </Part>
              );
            })}
          </Card>
        </div>

        {/* L'aperçu */}
        <aside aria-label="Aperçu" className={cx('flex min-w-0 flex-col items-center gap-3 lg:sticky lg:top-[84px]', view === 'modifier' && 'max-lg:hidden')}>
          <div role="group" aria-label="Écran de l'aperçu" className="flex rounded-full bg-line p-1 max-lg:hidden">
            {(['telephone', 'ordinateur'] as const).map((d) => (
              <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)} className={tab(device === d)}>
                {d === 'telephone' ? 'Téléphone' : 'Ordinateur'}
              </button>
            ))}
          </div>
          <Preview site={shown} device={device} focus={panel} onPick={open} />
        </aside>
      </div>

      {/* Téléphone : sous le pouce, et seulement s'il y a quelque chose à faire. */}
      {(dirty || !saved.published) && <div className="fixed inset-x-0 bottom-[68px] z-20 flex justify-end gap-2 border-t border-line bg-white px-4 py-2.5 lg:hidden">{actions}</div>}

      <Modal open={starters} onClose={() => setStarters(false)} title="Changer de modèle" wide footer={<Button onClick={() => setStarters(false)}>Annuler</Button>}>
        <p className="text-[15px] text-mute">Les textes sont remplacés. Tes photos, tes avis et tes contacts restent.</p>
        <Starters
          brand={brand}
          onPick={(s) => {
            const old = content;
            set(applyStarter(s, content, user.firstName));
            setStarters(false);
            toast('Modèle changé.', 'ok', { label: 'Annuler', onClick: () => set(old) });
          }}
        />
      </Modal>
    </>
  );
}

/** « content.sections.4.items.0.price » → « Offres » : l'erreur dit où regarder. */
function placeOf(path: string, content: SiteContent): string {
  const i = path.match(/sections\.(\d+)/)?.[1];
  if (i) return SECTION_LABELS[content.sections[Number(i)]?.kind ?? 'contact'];
  return path.includes('hero') ? 'Accueil' : path.includes('slug') ? 'Adresse' : 'Contact';
}

function LayoutIcon({ layout }: { layout: SiteLayout }) {
  const bar = (w: string) => <span className={cx('h-1 rounded-full', layout === 'plein' ? 'bg-on-brand' : 'bg-mute', w)} />;
  return (
    <span aria-hidden="true" className={cx('flex h-12 w-full max-w-[84px] overflow-hidden rounded-md border border-line-2 p-1.5', layout === 'plein' ? 'items-end bg-brand' : 'bg-white', layout === 'centre' && 'flex-col items-center gap-1')}>
      <span className={cx('flex flex-1 flex-col justify-center gap-1', layout === 'centre' && 'w-full items-center')}>
        {bar(layout === 'centre' ? 'w-3/5' : 'w-4/5')}
        {bar(layout === 'centre' ? 'w-2/5' : 'w-1/2')}
      </span>
      {layout === 'cote' && <span className="w-2/5 rounded bg-brand" />}
      {layout === 'centre' && <span className="h-4 w-4/5 rounded-sm bg-brand" />}
    </span>
  );
}

function Part({ id, label, open, onToggle, off, empty, tools, children }: { id: string; label: string; open: boolean; onToggle: () => void; off?: boolean; empty?: boolean; tools?: ReactNode; children: ReactNode }) {
  return (
    <section id={`partie-${id}`} aria-label={label} className="scroll-mt-4 lg:scroll-mt-[84px]">
      <div className="flex items-center pr-1.5">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 pl-4 text-left hover:bg-soft">
          <ChevronDown className={cx('size-4 shrink-0 transition', !open && '-rotate-90')} aria-hidden="true" />
          <span className="flex flex-col">
            <span className={cx('text-[15px] font-bold', off && 'text-mute')}>{label}</span>
            {(off || empty) && <span className="text-[13px] font-semibold text-mute">{off ? 'cachée' : 'à remplir'}</span>}
          </span>
        </button>
        {tools}
      </div>
      {open && <div className="flex flex-col gap-4 px-4 pb-5 pt-1">{children}</div>}
    </section>
  );
}

/* ───────── L'aperçu en direct ───────── */

/** La page dessinée à sa vraie largeur, puis réduite : elle se met en page comme sur un vrai téléphone ou un vrai écran. */
function Preview({ site, device, focus, onPick }: { site: PublicSite; device: 'telephone' | 'ordinateur'; focus: Panel; onPick: (p: Panel) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([e]) => setRoom(Math.floor(e.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const phone = device === 'telephone';

  // La partie ouverte à gauche vient se montrer dans l'aperçu.
  const ready = room > 0;
  useEffect(() => {
    const scroller = box.current?.querySelector<HTMLElement>('[data-scroll]');
    const target = focus && scroller?.querySelector<HTMLElement>(`[data-section="${focus}"]`);
    if (scroller && target) scroller.scrollTo({ top: scroller.scrollTop + target.getBoundingClientRect().top - scroller.getBoundingClientRect().top, behavior: 'smooth' });
  }, [focus, device, ready]);

  /** Toucher une partie de l'aperçu ouvre son réglage. */
  const pick = (y: number, scroller: HTMLElement) => {
    const hit = [...scroller.querySelectorAll<HTMLElement>('[data-section]')].find((el) => {
      const r = el.getBoundingClientRect();
      return y >= r.top && y <= r.bottom;
    });
    if (hit) onPick(hit.dataset.section as Panel);
  };

  return (
    <div ref={box} className="flex w-full justify-center">
      {ready && (
        <div data-scroll title="Touche une partie pour la modifier" onClick={(e) => pick(e.clientY, e.currentTarget)} style={{ width: phone ? Math.min(room, 390) : room }} className={cx('cursor-pointer overflow-y-auto overflow-x-hidden border-ink bg-white', phone ? 'h-[calc(100dvh-320px)] min-h-[420px] rounded-[32px] border-[6px] lg:h-[calc(100dvh-164px)]' : 'h-[calc(100dvh-164px)] rounded-2xl border')}>
          <div data-apercu aria-hidden="true" inert style={phone ? undefined : { width: 1280, zoom: (room - 2) / 1280 }}>
            <Site still site={site} home="" />
          </div>
        </div>
      )}
    </div>
  );
}
