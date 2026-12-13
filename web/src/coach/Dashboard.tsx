import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCheck, ChevronRight, ClipboardList, Copy, Dumbbell, Layers, MessageCircle, Palette, Plus, Search, Share2, UserPlus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Brand } from '../../../shared/brand.ts';
import type { AccessLink, ClientFlag, ClientRow, CoachOverview, FlagKind, InboxItem } from '../../../shared/api.ts';
import { formatLongDate, formatRelativeDay, nextMonday, todayIso } from '../../../shared/dates.ts';
import { GOALS } from '../../../shared/forms.ts';
import { api, errorMessage } from '../lib/api.ts';
import { useUser } from '../lib/auth.tsx';
import { cx, formatInstant, fullName, initials, plural } from '../lib/format.ts';
import { Avatar, Badge, Button, Card, ErrorNote, Field, Input, Modal, PageTitle, Pills, Progress, SectionTitle, Select, Spinner, useFeedback } from '../ui.tsx';
import { overviewQuery } from './Layout.tsx';
import { SourceSelect, sourcesQuery } from './ProgramDialogs.tsx';

const FLAG_TONE: Record<FlagKind, 'danger' | 'info' | 'warn' | 'neutral'> = {
  inactive: 'danger',
  comment: 'info',
  log: 'info',
  form: 'info',
  harder: 'warn',
  to_prepare: 'warn',
  invite: 'neutral',
  no_program: 'neutral',
};

export const FlagBadge = ({ flag }: { flag: ClientFlag }) => <Badge tone={FLAG_TONE[flag.kind]}>{flag.label}</Badge>;

/** Lien d'invitation ou de mot de passe, à copier ou partager (SMS, WhatsApp…). */
export function AccessLinkPanel({ link, name }: { link: AccessLink; name: string }) {
  const { toast } = useFeedback();
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}${link.path}`;
  const invite = link.kind === 'invite';
  const text = invite ? `Voici ton lien pour créer ton compte et suivre ton programme : ${url}` : `Voici ton lien pour choisir un nouveau mot de passe : ${url}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast('Copie impossible : sélectionne le lien à la main.', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-soft p-4">
      <p className="text-sm text-ink-2">
        Envoie ce lien à {name}. Valable {link.expiresInDays} jours, une seule fois.
      </p>
      <input readOnly value={url} aria-label="Lien à envoyer" onFocus={(e) => e.target.select()} className="min-h-11 w-full rounded-[10px] border border-line-2 bg-white px-3 text-sm" />
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={copy}>
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? 'Copié' : 'Copier le lien'}
        </Button>
        {typeof navigator.share === 'function' && (
          <Button onClick={() => navigator.share({ text }).catch(() => undefined)}>
            <Share2 className="size-4" aria-hidden="true" />
            Partager
          </Button>
        )}
      </div>
    </div>
  );
}

function NewClientModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const empty = { firstName: '', lastName: '', email: '', goal: '', sourceProgramId: '', startDate: nextMonday(todayIso()) };
  const [form, setForm] = useState(empty);
  const [created, setCreated] = useState<{ id: string; link: AccessLink; name: string } | null>(null);
  const sources = useQuery({ ...sourcesQuery, enabled: open });
  const create = useMutation({
    mutationFn: () => api<{ id: string; link: AccessLink }>('/coach/clients', { body: { ...form, sourceProgramId: form.sourceProgramId || null } }),
    onSuccess: (res) => {
      setCreated({ ...res, name: form.firstName });
      void qc.invalidateQueries({ queryKey: ['coach', 'overview'] });
    },
  });
  const close = () => {
    setForm(empty);
    setCreated(null);
    create.reset();
    onClose();
  };

  if (created) {
    return (
      <Modal
        open={open}
        onClose={close}
        title="Client créé"
        footer={
          <>
            <Button onClick={close}>Fermer</Button>
            <Button
              variant="primary"
              onClick={() => {
                close();
                navigate(`/coach/clients/${created.id}`);
              }}
            >
              Ouvrir sa fiche
            </Button>
          </>
        }
      >
        <AccessLinkPanel link={created.link} name={created.name} />
        {form.sourceProgramId && <p className="text-sm text-mute">Son programme l'attend déjà.</p>}
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Nouveau client"
      footer={
        <>
          <Button onClick={close}>Annuler</Button>
          <Button variant="primary" busy={create.isPending} disabled={!form.firstName.trim()} onClick={() => create.mutate()}>
            Créer et obtenir le lien
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Prénom">
          <Input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} autoFocus />
        </Field>
        <Field label="Nom">
          <Input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
        </Field>
      </div>
      <Field label="Programme">
        <SourceSelect value={form.sourceProgramId} onChange={(id) => setForm({ ...form, sourceProgramId: id })} sources={sources.data ?? []} empty="Plus tard" />
      </Field>
      {form.sourceProgramId && (
        <Field label="Début">
          <Input type="date" value={form.startDate} onChange={(e) => e.target.value && setForm({ ...form, startDate: e.target.value })} />
        </Field>
      )}
      <Field label="Objectif (facultatif)">
        <Select value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })}>
          <option value="">À définir</option>
          {GOALS.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </Select>
      </Field>
      {create.isError && <ErrorNote error={create.error} />}
    </Modal>
  );
}

const INBOX_ICON = { log: Dumbbell, comment: MessageCircle, form: ClipboardList } as const;

const INBOX_SHORT = 4;

/** Ce qui attend le coach. Il ouvre une ligne pour la traiter, ou la ferme d'une croix : elle reste dans la fiche du client. */
function Inbox({ items }: { items: InboxItem[] }) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const [all, setAll] = useState(false);
  if (!items.length) return null;

  const mark = async (list: InboxItem[], seen: boolean) => {
    const keys = list.map(({ kind, id }) => ({ kind, id }));
    if (seen) qc.setQueryData<CoachOverview>(overviewQuery.queryKey, (o) => o && { ...o, inbox: o.inbox.filter((i) => !keys.some((k) => k.kind === i.kind && k.id === i.id)) });
    try {
      await api('/coach/inbox/seen', { body: { items: keys, seen } });
      if (seen) toast(list.length > 1 ? 'Tout est vu.' : 'Vu.', 'ok', { label: 'Annuler', onClick: () => void mark(list, false) });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
    void qc.invalidateQueries({ queryKey: ['coach'] });
  };

  return (
    <section aria-label="À traiter" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <SectionTitle>À traiter · {items.length}</SectionTitle>
        {items.length > 1 && (
          <button type="button" onClick={() => void mark(items, true)} className="flex min-h-11 items-center gap-1.5 text-[14px] font-bold text-brand-dark">
            <CheckCheck className="size-4" aria-hidden="true" />
            Tout est vu
          </button>
        )}
      </div>
      <Card className="divide-y divide-line overflow-hidden">
        {(all ? items : items.slice(0, INBOX_SHORT)).map((item) => {
          const Icon = INBOX_ICON[item.kind];
          return (
            <div key={`${item.kind}-${item.id}`} className="flex items-center transition hover:bg-soft">
              <Link to={item.link} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-dark">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="break-words leading-snug font-semibold">{item.clientName}</span>
                  <span data-extrait className="truncate text-[13px] text-mute">
                    <span className="text-ink-2">{item.title}</span> · {item.detail}
                  </span>
                </span>
                <span className="hidden shrink-0 text-[13px] text-mute sm:block">{formatInstant(item.at)}</span>
              </Link>
              <button type="button" onClick={() => void mark([item], true)} aria-label={`Vu : ${item.clientName}, ${item.title}`} className="mx-1 flex size-11 shrink-0 items-center justify-center rounded-xl text-mute hover:text-ink">
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </Card>
      {!all && items.length > INBOX_SHORT && (
        <button type="button" onClick={() => setAll(true)} className="min-h-11 self-start text-[14px] font-bold text-brand-dark">
          Tout voir ({items.length})
        </button>
      )}
    </section>
  );
}

function ClientLine({ client, today }: { client: ClientRow; today: string }) {
  return (
    <Link
      to={`/coach/clients/${client.id}`}
      className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-4 py-3.5 transition hover:bg-soft md:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.8fr)_16px]"
    >
      <span className="flex min-w-0 items-center gap-3">
        <Avatar text={initials(client)} size="sm" />
        <span className="flex min-w-0 flex-col">
          <span className="break-words leading-snug font-semibold">{fullName(client)}</span>
          <span className="truncate text-[13px] text-mute">{client.goal || 'Objectif à définir'}</span>
        </span>
      </span>
      <ChevronRight className="size-4 justify-self-end text-mute md:order-last" aria-hidden="true" />
      <span className="col-span-2 flex min-w-0 flex-col md:col-span-1">
        {client.program ? (
          <>
            <span className="break-words leading-snug font-semibold">{client.program.title}</span>
            <span className="text-[13px] text-mute">
              Semaine {client.program.weekPosition} sur {client.program.weeksCount}
            </span>
          </>
        ) : (
          <span className="text-[13px] text-mute">Pas de programme en cours</span>
        )}
      </span>
      <span className="flex flex-col gap-1.5">
        {client.week && client.week.planned > 0 ? (
          <>
            <span className="text-sm font-semibold">
              {client.week.done} / {plural(client.week.planned, 'séance', 'séances')}
            </span>
            <Progress value={client.week.done} max={client.week.planned} className="max-w-28" />
          </>
        ) : (
          <span className="text-[13px] text-mute">—</span>
        )}
      </span>
      <span className="whitespace-nowrap text-right text-[13px] text-ink-2 md:text-left">{client.lastSessionOn ? formatRelativeDay(client.lastSessionOn, today).replace(/^./, (c) => c.toUpperCase()) : 'Aucune séance'}</span>
      <span className="col-span-2 flex flex-wrap gap-1.5 md:col-span-1">
        {client.flags.map((f) => (
          <FlagBadge key={f.kind + f.label} flag={f} />
        ))}
      </span>
    </Link>
  );
}

/** Un coach qui arrive : trois gestes, dans l'ordre, et il est lancé. */
function FirstSteps({ onClient }: { onClient: () => void }) {
  const brand = useQuery({ queryKey: ['coach', 'brand'], queryFn: () => api<Brand>('/coach/brand') });
  const sources = useQuery(sourcesQuery);
  const steps = [
    { icon: Palette, title: 'Mets ta marque', text: 'Logo, couleur, style', to: '/coach/marque', done: !!brand.data && (brand.data.logoUrl !== null || brand.data.color !== null || brand.data.name !== '') },
    { icon: Layers, title: 'Écris un modèle', text: 'Un programme à donner à tous', to: '/coach/modeles', done: (sources.data ?? []).some((p) => p.status === 'template') },
    { icon: UserPlus, title: 'Invite un client', text: 'Un lien à envoyer', to: null, done: false },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <ol className="grid gap-3 sm:grid-cols-3">
      {steps.map((s, i) => {
        const inner = (
          <>
            <span className={cx('flex size-11 items-center justify-center rounded-xl', s.done ? 'bg-ok-soft text-ok' : i === next ? 'bg-brand text-on-brand' : 'bg-soft text-ink')}>{s.done ? <Check className="size-5" strokeWidth={3} aria-label="fait" /> : <s.icon className="size-5" aria-hidden="true" />}</span>
            <strong className="text-[17px]">{s.title}</strong>
            <span className="text-[14px] text-mute">{s.text}</span>
          </>
        );
        const cls = cx('flex w-full flex-col items-start gap-2 rounded-2xl bg-white p-4 text-left transition hover:bg-soft', i === next ? 'ring-2 ring-ink' : 'ring-1 ring-line');
        return (
          <li key={s.title}>
            {s.to ? (
              <Link to={s.to} className={cls}>
                {inner}
              </Link>
            ) : (
              <button type="button" onClick={onClient} className={cls}>
                {inner}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

type Filter = 'active' | 'todo' | 'invited' | 'archived';

export function Dashboard() {
  const user = useUser();
  const overview = useQuery(overviewQuery);
  const [filter, setFilter] = useState<Filter>('active');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);

  const data = overview.data;
  const all = data?.clients ?? [];
  const needsAction = (c: ClientRow) => c.status !== 'archived' && c.flags.some((f) => f.kind !== 'invite');
  const counts = useMemo(
    () => ({
      active: all.filter((c) => c.status !== 'archived').length,
      todo: all.filter(needsAction).length,
      invited: all.filter((c) => c.status === 'invited').length,
      archived: all.filter((c) => c.status === 'archived').length,
    }),
    [all],
  );
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((c) => {
      if (filter === 'active' && c.status === 'archived') return false;
      if (filter === 'todo' && !needsAction(c)) return false;
      if (filter === 'invited' && c.status !== 'invited') return false;
      if (filter === 'archived' && c.status !== 'archived') return false;
      return !q || fullName(c).toLowerCase().includes(q);
    });
  }, [all, filter, search]);

  if (overview.isPending) return <Spinner />;
  if (overview.isError || !data) return <ErrorNote error={overview.error} retry={() => overview.refetch()} />;

  const options: { value: Filter; label: string }[] = [
    { value: 'active', label: `Tous · ${counts.active}` },
    { value: 'todo', label: `À voir · ${counts.todo}` },
    { value: 'invited', label: `Invités · ${counts.invited}` },
    ...(counts.archived ? [{ value: 'archived' as const, label: `Archivés · ${counts.archived}` }] : []),
  ];

  return (
    <>
      <PageTitle
        title="Clients"
        subtitle={`Bonjour ${user.firstName}, ${formatLongDate(data.today)}`}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden="true" />
            <span>
              Nouveau<span className="max-sm:sr-only"> client</span>
            </span>
          </Button>
        }
      />

      {all.length === 0 ? (
        <FirstSteps onClient={() => setCreating(true)} />
      ) : (
        <>
          <Inbox items={data.inbox} />

          <section aria-label="Liste des clients" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="relative flex min-w-52 flex-1 items-center sm:max-w-xs">
                <span className="sr-only">Rechercher un client</span>
                <Search className="pointer-events-none absolute left-3 size-4 text-mute" aria-hidden="true" />
                <Input type="search" placeholder="Rechercher un client" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
              </label>
              <Pills label="Filtrer les clients" options={options} value={filter} onChange={setFilter} />
            </div>
            <Card className="overflow-hidden">
              <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.8fr)_16px] gap-x-3 border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-mute md:grid">
                <span>Client</span>
                <span>Programme</span>
                <span>Cette semaine</span>
                <span>Dernière séance</span>
                <span>À voir</span>
                <span />
              </div>
              <div className="divide-y divide-line">
                {rows.map((c) => (
                  <ClientLine key={c.id} client={c} today={data.today} />
                ))}
                {rows.length === 0 && <p className="px-4 py-8 text-center text-mute">Aucun client ne correspond à ces filtres.</p>}
              </div>
            </Card>
          </section>
        </>
      )}

      <NewClientModal open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

