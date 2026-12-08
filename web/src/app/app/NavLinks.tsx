'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface NavItem {
  href: string;
  label: string;
  icon: 'calendar' | 'people' | 'clock' | 'sliders';
}

function Icon({ name }: { name: NavItem['icon'] }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  switch (name) {
    case 'calendar':
      return (
        <svg viewBox="0 0 24 24" {...common} aria-hidden>
          <rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
        </svg>
      );
    case 'people':
      return (
        <svg viewBox="0 0 24 24" {...common} aria-hidden>
          <circle cx="9" cy="8.5" r="3.5" />
          <path d="M2.8 20c.6-3.4 3.2-5.2 6.2-5.2s5.6 1.8 6.2 5.2" />
          <path d="M16 5.3a3.4 3.4 0 010 6.4M18.2 14.9c1.8.6 3 2.2 3.3 4.5" />
        </svg>
      );
    case 'clock':
      return (
        <svg viewBox="0 0 24 24" {...common} aria-hidden>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" {...common} aria-hidden>
          <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
          <circle cx="15" cy="7" r="2.2" />
          <circle cx="9" cy="17" r="2.2" />
        </svg>
      );
  }
}

// "pill": pílula no topo (computador), dentro da barra de vidro.
// "tabs": barra de abas flutuante embaixo (celular). Precisa ficar FORA da barra do topo:
// o vidro (backdrop-filter) faria os elementos fixos se prenderem a ela.
export default function NavLinks({ items, variant }: { items: NavItem[]; variant: 'pill' | 'tabs' }) {
  const path = usePathname();
  const on = (href: string) => path === href || path.startsWith(href + '/');

  if (variant === 'pill') {
    return (
      <nav className="nav-pill" aria-label="Principal">
        {items.map((it) => (
          <Link key={it.href} href={it.href} className={on(it.href) ? 'on' : ''}>
            {it.label}
          </Link>
        ))}
      </nav>
    );
  }
  return (
    <nav className="tabbar glass" aria-label="Abas">
      {items.map((it) => (
        <Link key={it.href} href={it.href} className={`tab ${on(it.href) ? 'on' : ''}`}>
          <Icon name={it.icon} />
          {it.label}
        </Link>
      ))}
    </nav>
  );
}
