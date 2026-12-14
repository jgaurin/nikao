import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { AccessInfo } from '../../../shared/api.ts';
import { api, errorMessage } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { CoachMark, useBrand, useShownBrand } from '../shared/Brand.tsx';
import { Button, Checkbox, ErrorNote, Field, Input, Spinner } from '../ui.tsx';

function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  const { state } = useAuth();
  const brand = useBrand();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-5 py-10">
      {brand?.logoUrl || brand?.name ? (
        <CoachMark brand={brand} size="lg" className="self-start" />
      ) : (
        <Link to="/" className="self-start" aria-label={`${state.appName}, accueil`}>
          <img src="/icons/favicon.svg" alt={state.appName} width={56} height={56} className="size-14 rounded-2xl" />
        </Link>
      )}
      <div className="flex flex-col gap-2">
        <h1 className="display text-3xl">{title}</h1>
        {subtitle && <p className="text-mute">{subtitle}</p>}
      </div>
      {children}
    </main>
  );
}

function PasswordInput({ value, onChange, autoComplete, id }: { value: string; onChange: (v: string) => void; autoComplete: string; id?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <Input id={id} type={shown ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} required className="pr-12" />
      <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-mute">
        {shown ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
      </button>
    </span>
  );
}

/** Formulaire avec gestion commune de l'envoi et de l'erreur. */
function useSubmit(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, onSubmit };
}

export function Login() {
  const { refresh, state } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [help, setHelp] = useState(false);
  const { busy, error, onSubmit } = useSubmit(async () => {
    await api('/auth/login', { body: { email, password } });
    await refresh();
  });

  return (
    <AuthShell title="Connexion" subtitle="Coach ou client : une seule connexion, et chacun arrive dans son espace.">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label="Adresse e-mail">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" inputMode="email" autoCapitalize="none" required />
        </Field>
        <Field label="Mot de passe">
          <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
        </Field>
        {error && <ErrorNote error={new Error(error)} />}
        <Button type="submit" variant="primary" size="lg" busy={busy}>
          Se connecter
        </Button>
      </form>
      <div className="flex flex-col gap-2 text-sm">
        <button type="button" className="min-h-11 self-start font-semibold text-brand-dark underline-offset-2 hover:underline" aria-expanded={help} onClick={() => setHelp(!help)}>
          Mot de passe oublié ?
        </button>
        {help && (
          <p className="rounded-xl bg-soft p-3 text-ink-2">
            Tu es client : demande à ton coach de t'envoyer un nouveau lien, tu choisiras un nouveau mot de passe en quelques secondes. Tu es coach : écris-nous depuis la page « Mentions légales ».
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1.5 border-t border-line pt-5 text-sm text-ink-2">
        <span>
          <strong>Tu es client ?</strong> Pas besoin de t'inscrire : ton coach t'envoie un lien pour créer ton compte.
        </span>
        {state.signupOpen && (
          <span>
            <strong>Tu es coach ?</strong>{' '}
            <Link to="/inscription" className="font-semibold text-brand-dark underline-offset-2 hover:underline">
              Crée ton espace gratuitement
            </Link>
          </span>
        )}
      </div>
    </AuthShell>
  );
}

export function Setup() {
  const { refresh } = useAuth();
  const [form, setForm] = useState({ code: '', firstName: '', lastName: '', email: '', password: '' });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const { busy, error, onSubmit } = useSubmit(async () => {
    await api('/auth/setup', { body: form });
    await refresh();
  });

  return (
    <AuthShell title="Installation" subtitle="Crée le compte du coach. Cette étape ne se fait qu'une fois.">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label="Code d'installation" hint="Il se trouve dans le fichier .env (SETUP_CODE), ou dans les journaux du serveur au démarrage.">
          <Input value={form.code} onChange={set('code')} autoCapitalize="none" required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Prénom">
            <Input value={form.firstName} onChange={set('firstName')} autoComplete="given-name" required />
          </Field>
          <Field label="Nom">
            <Input value={form.lastName} onChange={set('lastName')} autoComplete="family-name" required />
          </Field>
        </div>
        <Field label="Adresse e-mail">
          <Input type="email" value={form.email} onChange={set('email')} autoComplete="username" required />
        </Field>
        <Field label="Mot de passe" hint="8 caractères minimum.">
          <PasswordInput value={form.password} onChange={(v) => setForm({ ...form, password: v })} autoComplete="new-password" />
        </Field>
        {error && <ErrorNote error={new Error(error)} />}
        <Button type="submit" variant="primary" size="lg" busy={busy}>
          Créer le compte coach
        </Button>
      </form>
    </AuthShell>
  );
}

export function Signup() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '' });
  const [terms, setTerms] = useState(false);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const { busy, error, onSubmit } = useSubmit(async () => {
    await api('/auth/signup', { body: { ...form, terms } });
    await refresh();
    navigate('/coach', { replace: true });
  });

  return (
    <AuthShell title="Ton espace coach" subtitle="Gratuit pendant le lancement. Ta bibliothèque d'exercices et tes formulaires de bilan sont prêts dès la création.">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Prénom">
            <Input value={form.firstName} onChange={set('firstName')} autoComplete="given-name" required />
          </Field>
          <Field label="Nom">
            <Input value={form.lastName} onChange={set('lastName')} autoComplete="family-name" required />
          </Field>
        </div>
        <Field label="Adresse e-mail" hint="Elle te servira à te connecter.">
          <Input type="email" value={form.email} onChange={set('email')} autoComplete="username" inputMode="email" autoCapitalize="none" required />
        </Field>
        <Field label="Mot de passe" hint="8 caractères minimum.">
          <PasswordInput value={form.password} onChange={(v) => setForm({ ...form, password: v })} autoComplete="new-password" />
        </Field>
        <Checkbox
          checked={terms}
          onChange={(e) => setTerms(e.target.checked)}
          required
          label={
            <>
              J'accepte les{' '}
              <Link to="/conditions" target="_blank" className="font-semibold text-brand-dark underline">
                conditions d'utilisation
              </Link>
            </>
          }
          hint="Tu restes responsable des programmes que tu donnes et des données de tes clients."
        />
        {error && <ErrorNote error={new Error(error)} />}
        <Button type="submit" variant="primary" size="lg" busy={busy}>
          Créer mon espace coach
        </Button>
      </form>
      <p className="text-sm text-ink-2">
        Déjà un compte ?{' '}
        <Link to="/connexion" className="font-semibold text-brand-dark underline-offset-2 hover:underline">
          Se connecter
        </Link>
      </p>
    </AuthShell>
  );
}

/** Arrivée par un lien : invitation d'un client, ou choix d'un nouveau mot de passe. */
export function Access() {
  const { token = '' } = useParams();
  const { refresh, logout, user } = useAuth();
  const navigate = useNavigate();
  const info = useQuery({ queryKey: ['access', token], queryFn: () => api<AccessInfo>(`/auth/access/${token}`), retry: false, staleTime: Infinity });
  const [email, setEmail] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [consent, setConsent] = useState(false);
  const invite = info.data?.kind === 'invite';
  const address = email ?? info.data?.email ?? '';

  const { busy, error, onSubmit } = useSubmit(async () => {
    if (user) await logout({ stay: true });
    await api(`/auth/access/${token}`, { body: invite ? { email: address, password, consent } : { password } });
    await refresh();
    navigate('/espace', { replace: true });
  });

  useShownBrand(info.data?.brand);

  if (info.isPending) {
    return (
      <AuthShell title="Un instant…">
        <Spinner />
      </AuthShell>
    );
  }
  if (info.isLoadingError || !info.data) {
    return (
      <AuthShell title="Lien expiré" subtitle="Ce lien n'est plus valable : il a déjà servi, ou il est trop ancien.">
        <p className="rounded-xl bg-soft p-4 text-ink-2">Demande un nouveau lien à ton coach. Si tu as déjà créé ton compte, connecte-toi simplement.</p>
        <Link to="/connexion" className="font-semibold text-brand-dark underline-offset-2 hover:underline">
          Aller à la connexion
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={invite ? `Bienvenue ${info.data.firstName}` : 'Nouveau mot de passe'}
      subtitle={invite ? `${info.data.coachFirstName ?? 'Ton coach'} t'invite à suivre ton programme ici. Crée ton compte : ça prend 30 secondes.` : `Choisis ton nouveau mot de passe, ${info.data.firstName}.`}
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        {invite && (
          <Field label="Ton adresse e-mail" hint="Elle te servira à te connecter.">
            <Input type="email" value={address} onChange={(e) => setEmail(e.target.value)} autoComplete="username" inputMode="email" autoCapitalize="none" required />
          </Field>
        )}
        <Field label={invite ? 'Choisis un mot de passe' : 'Nouveau mot de passe'} hint="8 caractères minimum.">
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" />
        </Field>
        {invite && (
          <Checkbox
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            required
            label="J'accepte que mes données d'entraînement et de santé soient utilisées pour mon suivi"
            hint={
              <>
                Seuls toi et ton coach y avez accès. Tu peux les récupérer ou les supprimer à tout moment.{' '}
                <Link to="/confidentialite" target="_blank" className="font-semibold text-brand-dark underline">
                  En savoir plus
                </Link>
              </>
            }
          />
        )}
        {error && <ErrorNote error={new Error(error)} />}
        <Button type="submit" variant="primary" size="lg" busy={busy}>
          {invite ? 'Créer mon compte' : 'Enregistrer et me connecter'}
        </Button>
      </form>
    </AuthShell>
  );
}

export function Privacy() {
  const items: [string, string][] = [
    ['Quelles données ?', "Ton nom, ton adresse e-mail, ton programme, les séances que tu notes (charges, répétitions, ressenti), tes messages avec ton coach, tes réponses aux formulaires et, si tu le veux, ton poids. Certaines sont des données de santé : c'est pour ça que ton accord est demandé à la création du compte."],
    ['Pour quoi faire ?', 'Uniquement pour ton suivi sportif : ton coach prépare ton programme, suit ta progression et adapte tes séances.'],
    ['Qui y a accès ?', "Toi et ton coach. Les autres coachs de la plateforme n'y ont pas accès. Rien n'est vendu, partagé ou utilisé pour de la publicité. Sur sa page publique, ton coach ne peut montrer ton prénom, ton avis ou ta photo qu'avec ton accord."],
    ['Où sont-elles ?', "Sur le serveur de l'app (voir les mentions légales). Ton mot de passe n'est jamais stocké en clair."],
    ['Combien de temps ?', 'Tant que ton compte existe. Si tu le supprimes, tout est effacé définitivement.'],
    ['Tes droits', "Depuis ton profil, tu peux télécharger toutes tes données ou supprimer ton compte. Pour corriger une information, écris à ton coach ; pour toute autre question, à l'éditeur de l'app (voir les mentions légales)."],
  ];
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-10">
      <h1 className="display text-3xl">Tes données</h1>
      <dl className="flex flex-col gap-5">
        {items.map(([title, body]) => (
          <div key={title} className="flex flex-col gap-1">
            <dt className="display text-xl">{title}</dt>
            <dd className="text-ink-2">{body}</dd>
          </div>
        ))}
      </dl>
      <Link to="/" className="font-semibold text-brand-dark underline-offset-2 hover:underline">
        Retour à l'app
      </Link>
    </main>
  );
}
