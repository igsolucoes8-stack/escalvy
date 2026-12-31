import Link from 'next/link';
import { redirect } from 'next/navigation';
import Engine from '@/engine/engine';
import { getContext } from '@/lib/context';
import { loadBoard } from '@/lib/schedule-data';
import { ISO_RE } from '@/lib/mapping';
import Board from './Board';

// o assistente pode fazer várias consultas antes de responder
export const maxDuration = 120;

function todayBR(): string {
  // "en-CA" formata como AAAA-MM-DD; o fuso evita virar o dia errado perto da meia-noite.
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

export default async function EscalaPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const ctx = await getContext();
  if (ctx.role === 'employee') redirect('/app/minha-escala');

  const sp = await searchParams;
  const today = todayBR();
  const start = sp.start && ISO_RE.test(sp.start) && Engine.dowOf(sp.start) === 1 ? sp.start : Engine.mondayOnOrAfter(today);
  const data = await loadBoard(ctx, start);

  if (data.shifts.length === 0) {
    return (
      <main className="page">
        <div className="page-head">
          <h1 className="large-title">Escala</h1>
        </div>
        <div className="card empty">
          <p style={{ fontSize: 17, fontWeight: 600, color: 'var(--ink)', marginBottom: 6 }}>Falta cadastrar os turnos</p>
          <p style={{ marginBottom: 18 }}>Diga a que horas a equipe entra e sai.</p>
          <Link className="btn primary" href="/app/regras">
            Abrir Regras
          </Link>
        </div>
      </main>
    );
  }

  return (
    <Board
      key={`${ctx.orgId}-${start}`}
      start={start}
      today={today}
      weeks={data.weeks}
      employees={data.employees}
      shifts={data.shifts}
      rules={data.rules}
      initialGrid={data.grid}
      initialStatus={data.schedule?.status ?? 'draft'}
      canEdit={ctx.canEditSchedule}
      canPublish={ctx.role === 'owner' || ctx.role === 'admin'}
      canEditTeam={ctx.canEditTeam}
      prevStart={Engine.addDays(start, -7 * data.weeks)}
      nextStart={Engine.addDays(start, 7 * data.weeks)}
    />
  );
}
