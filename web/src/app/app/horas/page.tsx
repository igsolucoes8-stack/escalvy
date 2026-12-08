/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import Engine from '@/engine/engine';
import { getContext } from '@/lib/context';
import { loadBoard } from '@/lib/schedule-data';
import { ISO_RE } from '@/lib/mapping';

const E = Engine;
const brl = (v: number | null) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((x) => x.charAt(0).toUpperCase()).join('');
const hue = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
};
const todayBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

export default async function HorasPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const ctx = await getContext();
  if (ctx.role === 'employee') redirect('/app');

  const sp = await searchParams;
  const start = sp.start && ISO_RE.test(sp.start) && E.dowOf(sp.start) === 1 ? sp.start : E.mondayOnOrAfter(todayBR());
  const data = await loadBoard(ctx, start);

  const ectx = E.makeCtx({ rules: data.rules, shifts: data.shifts, employees: data.employees, start, weeks: data.weeks });
  const rows = E.buildRows(ectx, data.grid);
  const sm = E.summary(ectx, rows);
  const end = E.addDays(start, ectx.N - 1);
  const prev = E.addDays(start, -7 * data.weeks);
  const next = E.addDays(start, 7 * data.weeks);
  const hasData = sm.totalHoras > 0;
  const modoBanco = data.rules.extrasModo === 'banco';
  const showMoney = ctx.canSeeSalary;
  const semSalario = showMoney && sm.employees.some((x: any) => x.salario == null);

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1 className="large-title">Horas e custo</h1>
          <p className="sub">
            {E.fmtDM(start)} a {E.fmtDM(end)} · estimativa da escala
          </p>
        </div>
        <div className="period-nav">
          <Link href={`/app/horas?start=${prev}`} aria-label="Período anterior">
            ‹
          </Link>
          <span>
            {E.fmtDM(start)} – {E.fmtDM(end)}
          </span>
          <Link href={`/app/horas?start=${next}`} aria-label="Próximo período">
            ›
          </Link>
        </div>
      </div>

      {!hasData ? (
        <div className="card empty">
          <p style={{ fontSize: 17, fontWeight: 600, color: 'var(--ink)', marginBottom: 6 }}>Ainda não há escala neste período</p>
          <p style={{ marginBottom: 18 }}>Monte a escala para ver as horas e o custo.</p>
          <Link className="btn primary" href={`/app/escala?start=${start}`}>
            Abrir a escala
          </Link>
        </div>
      ) : (
        <>
          <div className="stat-grid">
            <div className="stat">
              <small>Horas escaladas</small>
              <b>{E.fmtH(sm.totalHoras)}</b>
            </div>
            <div className="stat">
              <small>Horas extras</small>
              <b>{sm.totalExtras > 0 ? E.fmtH(sm.totalExtras) : '0h'}</b>
            </div>
            {showMoney && (
              <div className="stat">
                <small>{modoBanco ? 'Extras no banco de horas' : 'Extras a pagar'}</small>
                <b>{modoBanco ? E.fmtH(sm.totalExtras) : brl(sm.totalExtrasValor)}</b>
              </div>
            )}
          </div>

          {semSalario && <div className="msg warn" style={{ marginBottom: 16 }}>Alguns funcionários estão sem salário cadastrado, então o valor das horas deles não aparece.</div>}

          <div className="list">
            {sm.employees.map((x: any) => {
              const scale = Math.max(...x.stats.map((s: any) => Math.max(s.carga, s.hours)), 1) * 1.15;
              return (
                <div className="emp-card" key={x.emp.id}>
                  <div className="top">
                    <span className="avatar" style={{ background: `hsl(${hue(x.emp.id + x.emp.name)} 55% 46%)` }}>
                      {initials(x.emp.name)}
                    </span>
                    <span className="grow">
                      <span className="t" style={{ display: 'block', fontWeight: 600 }}>{x.emp.name}</span>
                      <span className="d" style={{ display: 'block', fontSize: 13, color: 'var(--faint)' }}>{x.emp.role || 'Sem função'}</span>
                    </span>
                    <span style={{ textAlign: 'right' }}>
                      <b style={{ fontSize: 20, letterSpacing: '-0.02em' }}>{E.fmtH(x.total)}</b>
                      <span style={{ display: 'block', fontSize: 12, color: 'var(--faint)' }}>no período</span>
                    </span>
                  </div>
                  <div className="bars">
                    {x.stats.map((s: any) => (
                      <div className={`bar${s.extras > 0 ? ' over' : ''}`} key={s.w} title={`Limite da semana: ${E.fmtH(s.carga)}`}>
                        <div className="track">
                          <div className="fill" style={{ height: `${Math.round((s.hours / scale) * 100)}%` }} />
                        </div>
                        <b>{E.fmtH(s.hours)}</b>
                        Sem. {s.w + 1}
                      </div>
                    ))}
                  </div>
                  <div className="kv">
                    {x.extras > 0 && (
                      <span>
                        Extras: <b>{E.fmtH(x.extras)}</b>
                      </span>
                    )}
                    {showMoney && x.valorHora != null && (
                      <span>
                        Valor da hora: <b>{brl(x.valorHora)}</b>
                      </span>
                    )}
                    {showMoney && x.extras > 0 && !modoBanco && x.extrasValor != null && (
                      <span>
                        Extras a pagar: <b>{brl(x.extrasValor)}</b>
                      </span>
                    )}
                    {(modoBanco || x.bancoInicial > 0) && (
                      <span>
                        Banco: <b>{E.fmtH(x.bancoInicial)} → {E.fmtH(x.bancoFinal)}</b>
                      </span>
                    )}
                    {x.nightMin > 0 && (
                      <span>
                        Noturnas: <b>{E.fmtH(x.noturnoHoras)}</b>
                        {showMoney && x.noturnoExtraValor != null && <> (adicional {brl(x.noturnoExtraValor)})</>}
                      </span>
                    )}
                    {x.extras === 0 && !(modoBanco || x.bancoInicial > 0) && x.nightMin === 0 && <span>Dentro do limite em todas as semanas.</span>}
                  </div>
                </div>
              );
            })}
          </div>

          <p className="hint" style={{ marginTop: 16, lineHeight: 1.5 }}>
            Estimativa. Valor da hora = salário ÷ divisor do regime (220, 210 ou 200); hora extra = valor da hora × (1 + adicional). Não inclui reflexos (DSR, férias, 13º), encargos nem adicionais. A redução de jornada não reduz o salário, por isso o valor da hora sobe.
            {showMoney ? '' : ' Valores em dinheiro aparecem só para dono, administrador e RH.'}
          </p>
        </>
      )}
    </main>
  );
}
