/* eslint-disable @typescript-eslint/no-explicit-any */
import Engine from '@/engine/engine';

const E = Engine;
const MAX_CHARS = 60_000;

// Texto com a escala aberta (quem faz o quê em cada dia), horas por semana, cobertura, alertas e regras em uso.
// É o que o assistente lê para responder perguntas. Não leva salário, data de nascimento nem contato.
export function buildAssistantContext(ctx: any, rows: Record<string, (string | null)[]>, ev: any, employees: any[], shifts: any[]): string {
  const name = (id: string) => shifts.find((s) => s.id === id)?.name ?? id;
  const lines: string[] = [];

  const regs = E.regimesDoPeriodo(ctx);
  lines.push('REGRAS EM USO');
  regs.forEach((r: any) => lines.push(`- Regime${r.de ? ' desde ' + E.fmtBR(r.de) : ''}: máximo ${r.maxHorasSemana}h por semana, mínimo ${r.minFolgas} folga(s) por semana.`));
  const R = ctx.rules;
  lines.push(`- Jornada diária máxima ${R.maxHorasDia}h; meta de folgas por semana ${R.alvoFolgas}; domingo trabalhado no máximo a cada ${R.domingoACada || 0} (0 = sem regra própria); horas extras ${R.permitirExtras ? 'permitidas' : 'não permitidas'}.`);
  if ((R.feriados || []).length) lines.push(`- Feriados no cadastro: ${R.feriados.map((d: string) => E.fmtDM(d)).join(', ')}.`);

  lines.push('', 'COBERTURA POR DIA (escalados; mínimo exigido entre parênteses)');
  E.coverageStats(ctx, rows).forEach((p: any) => {
    const parts = shifts.map((s) => `${s.name} ${p.by[s.id]}${s.min > 0 ? '/' + s.min : ''}`);
    lines.push(`- ${E.DOW_SHORT[p.dow]} ${E.fmtDM(p.date)}: ${parts.join(', ')} (total ${p.total})`);
  });

  lines.push('', 'ESCALA POR PESSOA (folga = dia de folga; vazio = ainda sem escala)');
  employees.forEach((e) => {
    const row = rows[e.id] || [];
    const st = E.weeklyStats(ctx, e, row);
    const hs = st.map((w: any) => `${E.fmtH(w.hours)}`).join(' | ');
    const cells: string[] = [];
    for (let i = E.PAD; i < E.PAD + ctx.N; i++) {
      const c = row[i];
      cells.push(`${E.DOW_SHORT[ctx.dows[i]]} ${E.fmtDM(ctx.dates[i])}=${c ? (c === 'F' ? 'folga' : name(c)) : 'vazio'}`);
    }
    lines.push(`${e.id} ${e.name} — horas por semana: ${hs}`);
    lines.push(`  ${cells.join('; ')}`);
  });

  lines.push('', 'ALERTAS ATUAIS (erro = regra quebrada; aviso = atenção)');
  const emp = new Map(employees.map((e) => [e.id, e.name]));
  const vs = (ev?.violations ?? []).slice(0, 80);
  if (!vs.length) lines.push('- nenhum alerta');
  vs.forEach((v: any) => lines.push(`- [${v.sev}] ${v.empId ? emp.get(v.empId) + ': ' : ''}${v.msg}`));
  if ((ev?.violations ?? []).length > vs.length) lines.push(`- (+ ${(ev.violations.length - vs.length)} alertas não listados)`);

  const text = lines.join('\n');
  return text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + '\n[...cortado]' : text;
}
