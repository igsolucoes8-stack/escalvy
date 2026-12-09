/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useEffect, useState, useTransition } from 'react';
import { Switch } from '@/components/Switch';
import { saveRules, type ShiftInput } from './actions';

const fmtBR = (iso: string) => (iso ? iso.split('-').reverse().join('/') : '');
const periodLabel = (t: any) =>
  t.de && t.ate ? `De ${fmtBR(t.de)} a ${fmtBR(t.ate)}` : t.ate ? `Até ${fmtBR(t.ate)}` : t.de ? `A partir de ${fmtBR(t.de)}` : 'Sempre';

export default function RulesForm({ initialRules, initialShifts, canEdit }: { initialRules: Record<string, any>; initialShifts: ShiftInput[]; canEdit: boolean }) {
  const [rules, setRules] = useState<Record<string, any>>(initialRules);
  const [shifts, setShifts] = useState<ShiftInput[]>(initialShifts);
  const [holiday, setHoliday] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!msg || msg.kind === 'err') return;
    const t = setTimeout(() => setMsg(null), 4000);
    return () => clearTimeout(t);
  }, [msg]);

  const set = (k: string, v: any) => setRules((r) => ({ ...r, [k]: v }));
  const setTr = (i: number, k: string, v: any) => setRules((r) => ({ ...r, transicao: r.transicao.map((t: any, j: number) => (j === i ? { ...t, [k]: v } : t)) }));
  const setShift = (i: number, k: keyof ShiftInput, v: any) => setShifts((s) => s.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  function save() {
    setMsg(null);
    start(async () => {
      const res = await saveRules(rules, shifts);
      setMsg(res.ok ? { kind: 'ok', text: 'Regras salvas.' } : { kind: 'err', text: res.error });
    });
  }

  const toggle = (k: string, title: string, desc: string) => (
    <div className="item row-keep" key={k}>
      <div className="grow">
        <div className="t">{title}</div>
        <div className="d">{desc}</div>
      </div>
      <Switch checked={!!rules[k]} onChange={(v) => set(k, v)} label={title} disabled={!canEdit} />
    </div>
  );
  const num = (k: string, title: string, desc: string, min: number, max: number) => (
    <div className="item" key={k}>
      <div className="grow">
        <div className="t">{title}</div>
        <div className="d">{desc}</div>
      </div>
      <input className="input" type="number" inputMode="numeric" min={min} max={max} value={rules[k]} disabled={!canEdit} aria-label={title} onChange={(e) => set(k, e.target.value === '' ? '' : Number(e.target.value))} />
    </div>
  );

  return (
    <div className="form-stack">
      <div>
        <div className="list-title">O essencial</div>
        <div className="list">
          <div className="item">
            <div className="grow">
              <div className="t">Tipo de atividade</div>
              <div className="d">Define as regras de domingo e feriado.</div>
            </div>
            <select className="select" value={rules.atividade} disabled={!canEdit} aria-label="Tipo de atividade" onChange={(e) => set('atividade', e.target.value)}>
              <option value="comercio">Comércio</option>
              <option value="autorizada">Autorização permanente em feriados</option>
              <option value="industria">Indústria</option>
              <option value="servicos">Serviços</option>
              <option value="outra">Outra</option>
            </select>
          </div>
          {toggle('cctFeriados', 'Minha convenção autoriza feriados', 'No comércio, trabalhar em feriado exige convenção coletiva. Sem isso, a IA deixa o dia sem cobertura em vez de violar a regra.')}
          {toggle('vigenciaConfirmada', 'Revisei a lei e a minha convenção', 'Só ative depois de conferir a EC 141/2026 e a convenção da sua categoria. Sem isso, a escala fica “pendente” e nunca é tratada como válida.')}
        </div>
      </div>

      <div>
        <div className="list-title">Turnos e cobertura</div>
        <div className="form-stack">
          {shifts.map((s, i) => (
            <div className="card" key={s.id} style={{ padding: 18 }}>
              <div className="form-stack" style={{ gap: 14 }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <input className="input" value={s.name} maxLength={40} disabled={!canEdit} aria-label="Nome do turno" onChange={(e) => setShift(i, 'name', e.target.value)} style={{ fontWeight: 600 }} />
                  {canEdit && (
                    <button type="button" className="icon-btn" aria-label="Remover turno" disabled={shifts.length <= 1} onClick={() => setShifts((x) => x.filter((_, j) => j !== i))}>
                      ✕
                    </button>
                  )}
                </div>
                <div className="mini-grid">
                  <div className="field">
                    <label>Entrada</label>
                    <input className="input" type="time" value={s.start} disabled={!canEdit} onChange={(e) => setShift(i, 'start', e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Saída</label>
                    <input className="input" type="time" value={s.end} disabled={!canEdit} onChange={(e) => setShift(i, 'end', e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Intervalo (min)</label>
                    <input className="input" type="number" inputMode="numeric" min={0} max={240} value={s.brk} disabled={!canEdit} onChange={(e) => setShift(i, 'brk', Number(e.target.value))} />
                  </div>
                  <div className="field">
                    <label>Mín. pessoas</label>
                    <input className="input" type="number" inputMode="numeric" min={0} max={50} value={s.min} disabled={!canEdit} onChange={(e) => setShift(i, 'min', Number(e.target.value))} />
                  </div>
                </div>
              </div>
            </div>
          ))}
          {canEdit && (
            <button type="button" className="btn tint" onClick={() => setShifts((x) => [...x, { id: crypto.randomUUID(), name: 'Novo turno', start: '09:00', end: '18:00', brk: 60, min: 0 }])}>
              + Novo turno
            </button>
          )}
        </div>
      </div>

      <div>
        <div className="list-title">Feriados</div>
        <div className="card" style={{ padding: 18 }}>
          <div className="chips" style={{ marginBottom: rules.feriados.length ? 14 : 0 }}>
            {rules.feriados.map((d: string) => (
              <span className="pill" key={d} style={{ padding: '8px 8px 8px 14px', fontSize: 14, gap: 8 }}>
                {fmtBR(d)}
                {canEdit && (
                  <button type="button" aria-label={`Remover ${fmtBR(d)}`} onClick={() => set('feriados', rules.feriados.filter((x: string) => x !== d))} style={{ border: 0, background: 'var(--fill)', borderRadius: '50%', width: 22, height: 22, cursor: 'pointer', color: 'var(--mut)' }}>
                    ✕
                  </button>
                )}
              </span>
            ))}
          </div>
          {canEdit && (
            <div style={{ display: 'flex', gap: 10 }}>
              <input className="input" style={{ minWidth: 0, flex: 1 }} type="date" value={holiday} onChange={(e) => setHoliday(e.target.value)} aria-label="Data do feriado" />
              <button
                type="button"
                className="btn tint"
                onClick={() => {
                  if (holiday && !rules.feriados.includes(holiday)) set('feriados', [...rules.feriados, holiday].sort());
                  setHoliday('');
                }}
              >
                Adicionar
              </button>
            </div>
          )}
        </div>
      </div>

      <details className="more">
        <summary>Regras avançadas</summary>
        <div className="more-body">
          <div>
            <div className="list-title">Lei da jornada (EC 141/2026)</div>
            <div className="msg info" style={{ marginBottom: 12 }}>
              Teto de 42h e 2 folgas a partir de 16/12/2026, e 40h a partir de 16/12/2027. Você pode ser mais rígido que a lei, nunca mais frouxo. Em aberto: a liminar do STF (aguarda referendo) e o ato do MTE sobre as folgas.
            </div>
            <div className="form-stack">
              {rules.transicao.map((t: any, i: number) => (
                <div className="card" key={i} style={{ padding: 18 }}>
                  <div style={{ fontWeight: 600, marginBottom: 12 }}>{periodLabel(t)}</div>
                  <div className="mini-grid">
                    <div className="field">
                      <label>Início</label>
                      <input className="input" type="date" value={t.de} disabled={!canEdit} onChange={(e) => setTr(i, 'de', e.target.value)} />
                    </div>
                    <div className="field">
                      <label>Fim</label>
                      <input className="input" type="date" value={t.ate} disabled={!canEdit} onChange={(e) => setTr(i, 'ate', e.target.value)} />
                    </div>
                    <div className="field">
                      <label>Limite semanal (h)</label>
                      <input className="input" type="number" inputMode="numeric" min={20} max={44} value={t.maxHorasSemana} disabled={!canEdit} onChange={(e) => setTr(i, 'maxHorasSemana', Number(e.target.value))} />
                    </div>
                    <div className="field">
                      <label>Folgas por semana</label>
                      <input className="input" type="number" inputMode="numeric" min={0} max={4} value={t.minFolgas} disabled={!canEdit} onChange={(e) => setTr(i, 'minFolgas', Number(e.target.value))} />
                    </div>
                    <div className="field">
                      <label>Divisor mensal</label>
                      <input className="input" type="number" inputMode="numeric" min={150} max={260} value={t.divisor} disabled={!canEdit} onChange={(e) => setTr(i, 'divisor', Number(e.target.value))} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="list-title">Jornada e descanso</div>
            <div className="list">
              {num('maxDiasSeguidos', 'Máximo de dias seguidos', 'Sem folga no meio (CLT art. 67). No máximo 6.', 3, 6)}
              {num('maxHorasDia', 'Jornada normal por dia (horas)', 'Acima de 8h só com regime de compensação válido.', 4, 8)}
              {num('minDescansoHoras', 'Descanso entre jornadas (horas)', 'CLT art. 66: no mínimo 11h.', 11, 16)}
              {num('domingoACada', '1 domingo livre a cada…', 'Comércio: 3 domingos (Lei 10.101/2000). Use 0 para desligar.', 0, 8)}
              {toggle('compensacaoValida', 'Tenho regime de compensação válido', 'Permite jornadas de até 10h por dia.')}
              {toggle('intervaloReduzido', 'Convenção permite intervalo de 30 min', 'Para turnos acima de 6h. Sem isso, é 1h (CLT art. 71).')}
              {toggle('flexibilizacao', 'Regime compensatório coletivo', 'Média de 2 folgas no período, com ao menos 1 por semana (EC 141, art. 7º, § 2º). Exige convenção.')}
              {toggle('liminar8h24', 'Aceitar jornada de 8h24 na fase de 42h', 'Liminar do STF de 12/11/2026, ainda sujeita a referendo.')}
              {toggle('aplicarArt386', 'Domingo livre a cada 2 para mulheres', 'CLT art. 386. Usa o sexo informado no cadastro.')}
            </div>
          </div>

          <div>
            <div className="list-title">Horas extras e banco de horas</div>
            <div className="list">
              {toggle('permitirExtras', 'Permitir horas extras planejadas', 'Sem isso, passar do limite semanal é erro. Extras não dispensam as folgas.')}
              {num('adicionalHE', 'Adicional de hora extra (%)', 'Mínimo de 50%, salvo percentual maior da convenção.', 50, 100)}
              <div className="item">
                <div className="grow">
                  <div className="t">Como tratar as extras</div>
                  <div className="d">No banco, a IA compensa o saldo e avisa quando vence.</div>
                </div>
                <select className="select" value={rules.extrasModo} disabled={!canEdit} aria-label="Como tratar as extras" onChange={(e) => set('extrasModo', e.target.value)}>
                  <option value="pagar">Pagar na folha</option>
                  <option value="banco">Banco de horas</option>
                </select>
              </div>
              <div className="item">
                <div className="grow">
                  <div className="t">Prazo do banco de horas</div>
                  <div className="d">Mês: acordo individual · 6 meses: individual escrito · 1 ano: coletivo.</div>
                </div>
                <select className="select" value={rules.bancoPrazo} disabled={!canEdit} aria-label="Prazo do banco de horas" onChange={(e) => set('bancoPrazo', e.target.value)}>
                  <option value="mes">Mesmo mês</option>
                  <option value="seis">Até 6 meses</option>
                  <option value="ano">Até 1 ano</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </details>

      {!canEdit && <div className="msg info">Você pode ver as regras, mas só dono e administrador editam.</div>}
      {msg && (
        <div className={`msg ${msg.kind}`} role={msg.kind === 'err' ? 'alert' : 'status'}>
          {msg.text}
        </div>
      )}
      {canEdit && (
        <div className="float-bar glass">
          <button className="btn primary" type="button" onClick={save} disabled={pending}>
            {pending ? 'Salvando…' : 'Salvar regras'}
          </button>
        </div>
      )}
    </div>
  );
}
