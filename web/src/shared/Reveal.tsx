import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from '../lib/format.ts';

/** Fait apparaître un bloc en douceur quand il arrive à l'écran (rien ne bouge si l'utilisateur limite les animations). */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return setShown(true);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShown(true);
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px -12% 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} style={{ transitionDelay: `${delay}ms` }} className={cx('reveal', shown && 'reveal-in', className)}>
      {children}
    </div>
  );
}
