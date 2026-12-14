import { Ellipsis, LoaderCircle, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cx } from './lib/format.ts';

/* ───────── Boutons ───────── */

type Variant = 'primary' | 'dark' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-on-brand hover:brightness-95 active:brightness-90',
  dark: 'bg-ink text-white hover:bg-ink-2',
  outline: 'border border-line-2 bg-white text-ink hover:bg-soft',
  ghost: 'text-ink hover:bg-soft',
  danger: 'border border-line-2 bg-white text-danger hover:bg-danger-soft',
};

const SIZES: Record<Size, string> = {
  sm: 'min-h-11 px-3 text-sm rounded-lg gap-1.5 lg:min-h-9',
  md: 'min-h-11 px-4 text-sm rounded-[10px] gap-2',
  lg: 'min-h-[52px] px-5 text-base rounded-xl gap-2',
};

export const buttonClass = (variant: Variant = 'outline', size: Size = 'md', extra?: string): string =>
  cx('inline-flex items-center justify-center font-semibold transition select-none [&>svg]:shrink-0 disabled:opacity-50 disabled:pointer-events-none', VARIANTS[variant], SIZES[size], extra);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; busy?: boolean };

export function Button({ variant, size, busy, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} disabled={disabled || busy} {...rest}>
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function LinkButton({ variant, size, className, ...rest }: LinkProps & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={cx('inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] text-ink lg:size-10 transition hover:bg-soft disabled:opacity-40', className)} {...rest}>
      {children}
    </button>
  );
}

/* ───────── Mise en page ───────── */

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('rounded-2xl border border-line bg-white', className)} {...rest}>
      {children}
    </div>
  );
}

export function PageTitle({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h1 className="display text-3xl sm:text-4xl">{title}</h1>
        {actions && <div className="flex shrink-0 flex-wrap justify-end gap-2.5">{actions}</div>}
      </div>
      {subtitle && <p className="text-mute">{subtitle}</p>}
    </header>
  );
}

export const SectionTitle = ({ children, className }: { children: ReactNode; className?: string }) => <h2 className={cx('display text-xl', className)}>{children}</h2>;

export const Label = ({ children }: { children: ReactNode }) => <span className="text-xs font-bold uppercase tracking-wide text-mute">{children}</span>;

type Tone = 'neutral' | 'brand' | 'info' | 'ok' | 'warn' | 'danger' | 'dark';

const TONES: Record<Tone, string> = {
  neutral: 'bg-soft text-ink',
  brand: 'bg-brand-soft text-brand-dark',
  info: 'bg-brand-soft text-brand-dark',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn-dark',
  danger: 'bg-danger-soft text-danger',
  dark: 'bg-ink text-white',
};

export function Badge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-sm font-semibold', TONES[tone], className)}>{children}</span>;
}

/** Les actions rares d'une fiche (dupliquer, archiver, supprimer), au bas de sa fenêtre : jamais dans les listes. */
export function RareActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2 border-t border-line pt-4">{children}</div>;
}

export function Spinner({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-mute">
      <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl border-2 border-dashed border-line-2 bg-white p-6 sm:p-8">
      {icon && <span className="flex size-11 items-center justify-center rounded-xl bg-soft text-ink">{icon}</span>}
      <h3 className="display text-xl">{title}</h3>
      {children && <div className="max-w-prose text-mute">{children}</div>}
      {action}
    </div>
  );
}

/** Message d'erreur avec un bouton pour réessayer : une page ne reste jamais bloquée sur un échec. */
export function ErrorNote({ error, retry }: { error: unknown; retry?: () => void }) {
  const message = error instanceof Error ? error.message : 'Une erreur est survenue.';
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-danger-soft px-4 py-3 text-danger">
      <span className="font-medium">{message}</span>
      {retry && (
        <Button size="sm" onClick={retry}>
          Réessayer
        </Button>
      )}
    </div>
  );
}

/* ───────── Champs ───────── */

const FIELD_BASE = 'rounded-[10px] border border-line-2 bg-white px-3 text-base text-ink placeholder:text-mute/70 focus:border-ink focus:outline-none disabled:bg-soft';

/** Pleine largeur et hauteur standard par défaut, sauf si l'appelant impose les siennes (w-auto, min-h-9…). */
function field(className: string | undefined, height: string, extra = ''): string {
  const own = className ?? '';
  return cx(FIELD_BASE, !/(^|\s)w-/.test(own) && 'w-full', !/(^|\s)min-h-/.test(own) && height, extra, className);
}

export function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold text-ink-2">{label}</span>
      {children}
      {hint && !error && <span className="text-sm text-mute">{hint}</span>}
      {error && <span className="text-sm font-medium text-danger">{error}</span>}
    </label>
  );
}

export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) => <input className={field(className, 'min-h-11')} {...rest} />;

export const Textarea = ({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={field(className, 'min-h-[84px]', 'py-2.5 [field-sizing:content]')} {...rest} />;

export const Select = ({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={field(className, 'min-h-11', 'pr-8')} {...rest}>
    {children}
  </select>
);

export function Checkbox({ label, hint, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className={cx('flex min-h-11 cursor-pointer gap-2.5 lg:min-h-9', hint ? 'items-start py-1' : 'items-center', className)}>
      <input type="checkbox" className={cx('size-5 shrink-0 accent-brand', hint ? 'mt-px' : '')} {...rest} />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold">{label}</span>
        {hint && <span className="text-sm text-mute">{hint}</span>}
      </span>
    </label>
  );
}

/** Onglets en « pilules » : un seul choix actif. */
export function Pills<T extends string>({ label, options, value, onChange, className, scroll }: { label: string; options: { value: T; label: ReactNode }[]; value: T; onChange: (value: T) => void; className?: string; /** Téléphone : une seule ligne qui défile. */ scroll?: boolean }) {
  return (
    <div role="group" aria-label={label} className={cx('flex gap-2', scroll ? 'max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4 max-sm:[scrollbar-width:none] sm:flex-wrap' : 'flex-wrap', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx('min-h-11 shrink-0 rounded-full border px-3.5 text-sm lg:min-h-9 lg:text-sm font-semibold transition', o.value === value ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white text-ink hover:bg-soft')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ───────── Fenêtre (feuille en bas sur téléphone, centrée sur ordinateur) ───────── */

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current = document.activeElement as HTMLElement | null;
      dialog.showModal();
      // Le curseur va directement dans le premier champ à remplir. Sur téléphone, seulement s'il est vide et à remplir :
      // sinon le clavier couvrirait ce que la fenêtre montre.
      const first = dialog.querySelector<HTMLInputElement>('[data-modal-body] input:not([type=checkbox]):not([type=radio]):not([readonly]), [data-modal-body] textarea, [data-modal-body] select');
      if (first && (matchMedia('(pointer: fine)').matches || (!first.value && first.type !== 'search'))) first.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);
  // Une fenêtre retirée de la page d'un coup ne rend pas le focus toute seule.
  useEffect(() => () => void requestAnimationFrame(() => document.activeElement === document.body && opener.current?.isConnected && opener.current.focus()), []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cx('m-0 mt-auto w-full max-w-none rounded-t-3xl bg-white p-0 text-ink shadow-2xl sm:m-auto sm:rounded-3xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg', 'max-h-[92dvh]')}
    >
      {open && (
        <div className="flex max-h-[92dvh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
            <h2 id={titleId} className="display text-xl">
              {title}
            </h2>
            <IconButton label="Fermer" onClick={onClose}>
              <X className="size-5" aria-hidden="true" />
            </IconButton>
          </div>
          <div data-modal-body className="flex flex-col gap-4 overflow-y-auto px-5 py-5">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2.5 border-t border-line px-5 py-4 pb-safe">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/* ───────── Messages brefs et confirmations ───────── */

/**
 * Un champ d'une ligne qui grandit avec le texte : un nom ou une consigne longue reste lisible en entier.
 * Le double invisible donne la hauteur (marche dans tous les navigateurs, sans calcul). Entrée valide.
 */
export function GrowField({ value, onValue, onDone, label, placeholder, maxLength, className }: { value: string; onValue: (v: string) => void; onDone?: () => void; label: string; placeholder?: string; maxLength: number; className?: string }) {
  const box = cx('col-start-1 row-start-1 min-h-11 w-full min-w-0 whitespace-pre-wrap break-words rounded-lg border border-transparent bg-transparent px-1.5 py-2.5 leading-snug lg:min-h-8 lg:py-1', className);
  return (
    <span className="grid min-w-0">
      <span aria-hidden="true" className={cx(box, 'invisible')}>
        {value || placeholder}{' '}
      </span>
      <textarea
        rows={1}
        value={value}
        onChange={(e) => onValue(e.target.value.replace(/\s*\n\s*/g, ' '))}
        onBlur={onDone}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
        aria-label={label}
        placeholder={placeholder}
        maxLength={maxLength}
        className={cx(box, 'resize-none overflow-hidden hover:border-line-2 focus:border-ink focus:bg-white focus:outline-none')}
      />
    </span>
  );
}

type ToastAction = { label: string; onClick: () => void };
type Toast = { id: number; message: string; tone: 'ok' | 'error'; action?: ToastAction };
type ConfirmOptions = { title: string; body?: ReactNode; confirmLabel?: string; danger?: boolean };

const FeedbackContext = createContext<{ toast: (message: string, tone?: Toast['tone'], action?: ToastAction) => () => void; confirm: (options: ConfirmOptions) => Promise<boolean> } | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const seq = useRef(0);

  /** Un message bref. `action` ajoute un bouton (« Annuler ») et le laisse plus longtemps. Rend de quoi le fermer. */
  const toast = useCallback((message: string, tone: Toast['tone'] = 'ok', action?: ToastAction) => {
    const id = ++seq.current;
    setToasts((list) => [...list.slice(-2), { id, message, tone, action }]);
    const close = () => setToasts((list) => list.filter((t) => t.id !== id));
    setTimeout(close, action ? 8000 : tone === 'error' ? 6000 : 3500);
    return close;
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...options, resolve })), []);

  const answer = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-center gap-2 px-4 sm:bottom-8">
        {toasts.map((t) => (
          <div key={t.id} onClick={() => setToasts((list) => list.filter((x) => x.id !== t.id))} className={cx('animate-pop pointer-events-auto flex max-w-md items-center gap-3 rounded-xl px-4 text-sm font-semibold shadow-lg', t.action ? 'py-1 pr-1.5' : 'py-3', t.tone === 'error' ? 'bg-danger text-white' : 'bg-ink text-white')}>
            <span className="min-w-0">{t.message}</span>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.onClick();
                  setToasts((list) => list.filter((x) => x.id !== t.id));
                }}
                className="min-h-11 shrink-0 rounded-lg px-3 font-bold text-brand-light hover:bg-white/10"
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
      <Modal
        open={pending !== null}
        onClose={() => answer(false)}
        title={pending?.title ?? ''}
        footer={
          <>
            <Button onClick={() => answer(false)}>Annuler</Button>
            <Button variant={pending?.danger ? 'danger' : 'dark'} onClick={() => answer(true)}>
              {pending?.confirmLabel ?? 'Confirmer'}
            </Button>
          </>
        }
      >
        {pending?.body && <div className="text-ink-2">{pending.body}</div>}
      </Modal>
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('FeedbackProvider manquant');
  return ctx;
}

/** Avatar à initiales. */
export function Avatar({ text, size = 'md' }: { text: string; size?: 'sm' | 'md' | 'lg' }) {
  const sizes = { sm: 'size-9 text-sm', md: 'size-11 text-sm', lg: 'size-16 text-xl' };
  return (
    <span aria-hidden="true" className={cx('flex shrink-0 items-center justify-center rounded-full bg-ink font-bold text-white', sizes[size])}>
      {text}
    </span>
  );
}

/** Barre d'avancement simple. */
export function Progress({ value, max, className }: { value: number; max: number; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <span className={cx('block h-1.5 overflow-hidden rounded-full bg-line', className)} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <span className="block h-full rounded-full bg-brand transition-[width]" style={{ width: `${pct}%` }} />
    </span>
  );
}

/* ───────── Menu « ⋯ » : les actions secondaires d'un écran, rangées au même endroit ───────── */

export type MenuAction = { label: string; icon?: ReactNode; onClick: () => void; danger?: boolean; hidden?: boolean };

/** Sans `trigger`, le bouton est un « ⋯ » ; avec, c'est un bouton texte (ex. « + Question ») qui ouvre la liste à gauche. */
export function ActionMenu({ label = "Plus d'actions", actions, className, trigger, triggerClass }: { label?: string; actions: MenuAction[]; className?: string; trigger?: ReactNode; triggerClass?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // La liste est placée par rapport à l'écran : jamais rognée par un tableau qui défile ou une carte, ouverte vers le haut
  // s'il n'y a pas la place en bas.
  const [place, setPlace] = useState<CSSProperties>({});
  useEffect(() => {
    if (!open) return;
    const r = root.current?.getBoundingClientRect();
    if (r) {
      const width = Math.min(288, window.innerWidth - 16);
      const left = Math.max(8, Math.min(trigger ? r.left : r.right - width, window.innerWidth - width - 8));
      const room = window.innerHeight - r.bottom;
      setPlace(room < 320 && r.top > room ? { left, width, bottom: window.innerHeight - r.top + 6 } : { left, width, top: r.bottom + 6 });
    }
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const close = (e: Event) => !(e.target instanceof Node && root.current?.contains(e.target)) && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const visible = actions.filter((a) => !a.hidden);
  if (!visible.length) return null;
  return (
    <div ref={root} className={cx('relative', className)}>
      {trigger ? (
        <button type="button" aria-label={typeof trigger === 'string' ? undefined : label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className={triggerClass ?? buttonClass('outline', 'md')}>
          {trigger}
        </button>
      ) : (
        <button type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className="flex size-11 items-center justify-center rounded-[10px] border border-line-2 bg-white text-ink hover:bg-soft">
          <Ellipsis className="size-5" aria-hidden="true" />
        </button>
      )}
      {open && (
        <div role="menu" style={place} className="animate-pop fixed z-50 flex max-h-[60vh] flex-col overflow-y-auto rounded-xl border border-line-2 bg-white p-1.5 shadow-xl">
          {visible.map((a) => (
            <button
              key={a.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                a.onClick();
              }}
              className={cx('flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium hover:bg-soft', a.danger ? 'text-danger' : 'text-ink')}
            >
              {a.icon}
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
