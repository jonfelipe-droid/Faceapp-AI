/** Marca Aesthetic: monograma "A" (perna larga + perna fina + traço curvo) em degradê cobre/champagne. */
import { useId } from 'react';

export function BrandMark({ size = 20, title }: { size?: number; title?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <defs>
        <linearGradient id={`am-${id}`} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stopColor="#e9c7ad" />
          <stop offset="0.55" stopColor="#c99577" />
          <stop offset="1" stopColor="#9d6a51" />
        </linearGradient>
      </defs>
      <path d="M19.1 4.5h4.1L11.9 35.5H6.4z" fill={`url(#am-${id})`} />
      <path d="M21.9 4.5h1.6l11.1 31h-1.7z" fill={`url(#am-${id})`} />
      <path d="M12.2 26.4c5.6-3.4 12-3.9 18.6-1.4" fill="none" stroke={`url(#am-${id})`} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Logotipo completo: monograma + "Aesthetic". */
export function Wordmark({ size = 22, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`wordmark ${className}`} style={{ fontSize: size }}>
      <BrandMark size={Math.round(size * 1.15)} />
      <span>Aesthetic</span>
    </span>
  );
}
