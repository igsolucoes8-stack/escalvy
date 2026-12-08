import Link from 'next/link';
import { getContext, ROLE_LABEL } from '@/lib/context';
import NavLinks, { type NavItem } from './NavLinks';
import OrgSwitcher from './OrgSwitcher';
import UserMenu from './UserMenu';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getContext();

  const items: NavItem[] =
    ctx.role === 'employee'
      ? [{ href: '/app/minha-escala', label: 'Minha escala', icon: 'calendar' }]
      : [
          { href: '/app/escala', label: 'Escala', icon: 'calendar' },
          { href: '/app/equipe', label: 'Equipe', icon: 'people' },
          { href: '/app/horas', label: 'Horas', icon: 'clock' },
          { href: '/app/regras', label: 'Regras', icon: 'sliders' },
        ];

  return (
    <>
      <div className="topbar-wrap">
        <header className="topbar glass">
          <Link href="/app" className="brand" aria-label="Início">
            <span className="logo">E</span>
          </Link>
          <OrgSwitcher orgs={ctx.orgs.map((o) => ({ id: o.id, name: o.name }))} current={ctx.orgId} />
          <NavLinks items={items} variant="pill" />
          <span className="spacer" />
          <UserMenu name={ctx.fullName} email={ctx.email} roleLabel={ROLE_LABEL[ctx.role]} canManageUsers={ctx.canManageUsers} />
        </header>
      </div>
      {children}
      <NavLinks items={items} variant="tabs" />
    </>
  );
}
