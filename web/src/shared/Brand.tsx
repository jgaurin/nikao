import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { brandVars, DEFAULT_BRAND, type Brand } from '../../../shared/brand.ts';
import { useAuth } from '../lib/auth.tsx';
import { cx } from '../lib/format.ts';

/**
 * Le logo Niikao (lettres + haltère jaune). `onDark` : lettres blanches pour un fond sombre ; sinon lettres noires.
 * Les fichiers sont découpés dans le logo d'origine (web/public/brand).
 */
export function BrandLogo({ name, onDark, className }: { name: string; onDark?: boolean; className?: string }) {
  return <img src={onDark ? '/brand/niikao-logo-blanc.png' : '/brand/niikao-logo.png'} alt={name} width={800} height={334} className={cx('h-[34px] w-auto', className)} />;
}

/* ───────── La marque du coach, dans l'app de ses clients ───────── */

const MEMORY = 'niikao.marque';

const remember = (brand: Brand | null) => {
  try {
    if (brand) localStorage.setItem(MEMORY, JSON.stringify(brand));
    else localStorage.removeItem(MEMORY);
  } catch {
    /* navigation privée : la page de connexion garde le style de l'app */
  }
};
const remembered = (): Brand | null => {
  try {
    const raw = localStorage.getItem(MEMORY);
    return raw ? { ...DEFAULT_BRAND, ...(JSON.parse(raw) as Brand) } : null;
  } catch {
    return null;
  }
};

const BrandContext = createContext<{ brand: Brand | null; show: (brand: Brand | null) => void }>({ brand: null, show: () => undefined });

/** La marque affichée en ce moment (null = le style de l'app). */
export const useBrand = (): Brand | null => useContext(BrandContext).brand;

/** Une page qui connaît la marque avant la connexion (le lien d'invitation) l'applique le temps de son affichage. */
export function useShownBrand(brand: Brand | null | undefined): void {
  const { show } = useContext(BrandContext);
  useEffect(() => {
    show(brand ?? null);
    return () => show(null);
  }, [brand, show]);
}

/**
 * Applique la marque à toute la page : un client connecté voit celle de son coach partout (séance comprise) ; la page
 * de connexion garde celle du dernier client connecté ici. Le coach, le site public et les autres pages gardent le
 * style de l'app.
 */
export function BrandProvider({ children }: { children: ReactNode }) {
  const { user, state } = useAuth();
  const { pathname } = useLocation();
  const [shown, show] = useState<Brand | null>(null);
  const [last] = useState(remembered);
  const mine = user?.role === 'client' ? user.brand : null;

  useEffect(() => {
    if (user) remember(mine);
  }, [user, mine]);

  const publicPage = pathname === '/' || pathname === '/inscription' || pathname.startsWith('/c/');
  const brand = publicPage ? null : (mine ?? shown ?? (!user && pathname === '/connexion' ? last : null));

  useEffect(() => {
    const root = document.documentElement;
    const vars = brand ? brandVars(brand) : {};
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    root.dataset.titres = brand?.titles ?? 'sport';
    document.title = brand?.name || state.appName;
    const link = (selector: string, href: string) => document.querySelector(selector)?.setAttribute('href', href);
    link('link[rel="apple-touch-icon"]', brand?.iconUrl ?? '/icons/apple-touch-icon.png');
    link('link[rel="icon"][type="image/svg+xml"]', brand?.iconUrl ?? '/icons/favicon.svg');
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', brand?.name || state.appName);
    return () => {
      for (const k of Object.keys(vars)) root.style.removeProperty(k);
    };
  }, [brand, state.appName]);

  const value = useMemo(() => ({ brand, show }), [brand]);
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

/** Les réglages d'une marque, à poser sur un élément : pour un aperçu, sans toucher au reste de la page. */
export const brandScope = (brand: Brand): { style: CSSProperties; 'data-titres': string } => ({ style: brandVars(brand) as CSSProperties, 'data-titres': brand.titles });

/** Le logo du coach (sur une pastille foncée s'il est clair), ou son nom s'il n'a pas de logo. Rien si rien n'est réglé. */
export function CoachMark({ brand, className, size = 'md' }: { brand: Brand | null; className?: string; size?: 'md' | 'lg' }) {
  if (!brand || (!brand.logoUrl && !brand.name)) return null;
  if (!brand.logoUrl) return <span className={cx('display truncate', size === 'lg' ? 'text-[32px]' : 'text-[20px]', className)}>{brand.name}</span>;
  return (
    <span className={cx('inline-flex max-w-full items-center', brand.logoLight && 'rounded-xl bg-ink px-3 py-2', className)}>
      <img src={brand.logoUrl} alt={brand.name || 'Logo de ton coach'} className={cx('w-auto max-w-full object-contain object-left', size === 'lg' ? 'max-h-20' : 'max-h-9')} />
    </span>
  );
}
