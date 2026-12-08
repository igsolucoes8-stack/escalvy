'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { Switch } from '@/components/Switch';
import { saveEmployee, type EmployeeState } from './actions';

export interface EmployeeInitial {
  id?: string;
  name?: string;
  job_title?: string | null;
  email?: string | null;
  phone?: string | null;
  sex?: string | null;
  birth_date?: string | null;
  contract_weekly_hours?: number | null;
  preferred_shift_id?: string | null;
  fixed_days_off?: number[];
  is_apprentice?: boolean;
  apprentice_primary_edu?: boolean;
  sunday_rotation_biweekly?: boolean;
  active?: boolean;
  monthly_salary?: number | null;
  bank_balance_h?: number | null;
}

const DAYS: [number, string][] = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [0, 'Dom']];

export default function EmployeeForm({
  initial,
  shifts,
  canSeeSalary,
}: {
  initial: EmployeeInitial;
  shifts: { id: string; name: string }[];
  canSeeSalary: boolean;
}) {
  const [state, action, pending] = useActionState<EmployeeState, FormData>(saveEmployee, undefined);
  const e = initial;
  return (
    <form action={action} className="form-stack">
      <input type="hidden" name="id" value={e.id ?? ''} />

      <div className="card">
        <div className="form-stack">
          <div className="field">
            <label htmlFor="name">Nome</label>
            <input id="name" className="input" name="name" defaultValue={e.name ?? ''} required maxLength={120} autoFocus={!e.id} autoComplete="off" placeholder="Nome da pessoa" />
          </div>
          <div className="field">
            <label htmlFor="job">Função</label>
            <input id="job" className="input" name="job_title" defaultValue={e.job_title ?? ''} placeholder="Caixa, vendedor, atendente…" autoComplete="off" />
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Como prefere trabalhar</h3>
        <p className="lead">A IA respeita isso ao montar a escala.</p>
        <div className="form-stack">
          <div className="field">
            <span className="lab">Turno preferido</span>
            <div className="seg full">
              <label>
                <input type="radio" name="preferred_shift_id" value="" defaultChecked={!e.preferred_shift_id} />
                <span>Qualquer</span>
              </label>
              {shifts.map((s) => (
                <label key={s.id}>
                  <input type="radio" name="preferred_shift_id" value={s.id} defaultChecked={e.preferred_shift_id === s.id} />
                  <span>{s.name}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="lab">Dia de folga fixo (opcional)</span>
            <div className="chips">
              {DAYS.map(([n, label]) => (
                <label className="chip" key={n}>
                  <input type="checkbox" name="dow" value={n} defaultChecked={(e.fixed_days_off ?? []).includes(n)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      <details className="more">
        <summary>Mais opções</summary>
        <div className="more-body">
          <div className="card">
            <h3>Contato</h3>
            <div className="form-stack" style={{ marginTop: 12 }}>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="email">E-mail</label>
                  <input id="email" className="input" type="email" inputMode="email" name="email" defaultValue={e.email ?? ''} />
                </div>
                <div className="field">
                  <label htmlFor="phone">Telefone / WhatsApp</label>
                  <input id="phone" className="input" type="tel" inputMode="tel" name="phone" defaultValue={e.phone ?? ''} />
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <h3>Contrato</h3>
            <div className="form-stack" style={{ marginTop: 12 }}>
              <div className="field">
                <label htmlFor="hours">Jornada contratual (horas por semana)</label>
                <input id="hours" className="input" type="number" inputMode="decimal" step="0.5" min="1" max="44" name="contract_weekly_hours" defaultValue={e.contract_weekly_hours ?? ''} placeholder="Deixe vazio para usar o limite da lei" />
                <span className="hint">Se for menor que o teto da lei, ela vira o limite desta pessoa.</span>
              </div>
              {canSeeSalary && (
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="salary">Salário mensal (R$)</label>
                    <input id="salary" className="input" type="number" inputMode="decimal" step="0.01" min="0" name="monthly_salary" defaultValue={e.monthly_salary ?? ''} />
                  </div>
                  <div className="field">
                    <label htmlFor="bank">Saldo do banco de horas (h)</label>
                    <input id="bank" className="input" type="number" inputMode="decimal" step="0.5" min="0" name="bank_balance_h" defaultValue={e.bank_balance_h ?? 0} />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="list-title">Regras de proteção</div>
            <div className="list">
              <div className="item stack">
                <div>
                  <div className="t">Sexo</div>
                  <div className="d">Usado só para o revezamento de domingo da CLT (art. 386).</div>
                </div>
                <div className="seg full">
                  {[
                    ['', 'Não informar'],
                    ['F', 'Feminino'],
                    ['M', 'Masculino'],
                  ].map(([v, l]) => (
                    <label key={v}>
                      <input type="radio" name="sex" value={v} defaultChecked={(e.sex ?? '') === v} />
                      <span>{l}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="item">
                <div className="grow">
                  <div className="t">Data de nascimento</div>
                  <div className="d">Para avisar quando for menor de 18 anos.</div>
                </div>
                <input className="input" type="date" name="birth_date" defaultValue={e.birth_date ?? ''} aria-label="Data de nascimento" />
              </div>
              <div className="item row-keep">
                <div className="grow">
                  <div className="t">Aprendiz</div>
                  <div className="d">Jornada de até 6 horas por dia.</div>
                </div>
                <Switch name="is_apprentice" defaultChecked={!!e.is_apprentice} label="Aprendiz" />
              </div>
              <div className="item row-keep">
                <div className="grow">
                  <div className="t">Aprendiz com ensino fundamental completo</div>
                  <div className="d">Permite até 8 horas por dia.</div>
                </div>
                <Switch name="apprentice_primary_edu" defaultChecked={!!e.apprentice_primary_edu} label="Aprendiz com fundamental completo" />
              </div>
              <div className="item row-keep">
                <div className="grow">
                  <div className="t">Domingo livre a cada 2</div>
                  <div className="d">Revezamento quinzenal de domingo.</div>
                </div>
                <Switch name="sunday_rotation_biweekly" defaultChecked={!!e.sunday_rotation_biweekly} label="Domingo livre a cada 2" />
              </div>
            </div>
          </div>

          {e.id && (
            <div className="list">
              <div className="item row-keep">
                <div className="grow">
                  <div className="t">Ativo na escala</div>
                  <div className="d">Desative para tirar da escala sem apagar o histórico.</div>
                </div>
                <Switch name="active_flag" defaultChecked={e.active !== false} label="Ativo na escala" />
              </div>
            </div>
          )}
        </div>
      </details>

      {state?.error && (
        <div className="msg err" role="alert">
          {state.error}
        </div>
      )}

      <div className="float-bar glass">
        <Link className="btn bar" href="/app/equipe">
          Cancelar
        </Link>
        <button className="btn primary" type="submit" disabled={pending}>
          {pending ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
    </form>
  );
}
