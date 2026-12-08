'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { signOut } from '@/app/login/actions';

const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((x) => x.charAt(0).toUpperCase()).join('') || '?';
const hue = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
};

export default function UserMenu({ name, email, roleLabel, canManageUsers }: { name: string; email: string; roleLabel: string; canManageUsers: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="user-wrap">
      <button className="avatar-btn" aria-label="Menu da conta" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="avatar" style={{ background: `hsl(${hue(email + name)} 60% 46%)` }}>
          {initials(name)}
        </span>
      </button>
      {open && (
        <>
          <div className="scrim mobile-dim" onClick={() => setOpen(false)} />
          <div className="menu-pop glass" role="menu">
            <div className="who-box">
              <b>{name}</b>
              <small>{email}</small>
              <span className="pill brand" style={{ marginTop: 8 }}>
                {roleLabel}
              </span>
            </div>
            {canManageUsers && (
              <Link href="/app/usuarios" onClick={() => setOpen(false)}>
                Usuários e convites
              </Link>
            )}
            <form action={signOut}>
              <button className="row danger" type="submit">
                Sair da conta
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
