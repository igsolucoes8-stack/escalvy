/* eslint-disable @typescript-eslint/no-explicit-any */
// Confirmar e desfazer as propostas do assistente. Recebe o cliente do banco (sessão do usuário), para ser testável.
import Engine from '@/engine/engine';
import type { Ctx } from '@/lib/context';
import { applyAll, describeChanges, writeChange, type Change } from '@/lib/ai-changes';
import { ISO_RE, UUID_RE } from '@/lib/mapping';

export const PROPOSAL_MINUTES = 30;

// uma célula da escala: de "from" para "to" (null = vazio, "F" = folga, ou id do turno)
export interface Cell {
  id: string;
  date: string;
  from: string | null;
  to: string | null;
}

export type ConfirmResult = { ok: true } | { ok: false; error: string };
export type UndoResult = { ok: true; cells: Cell[]; skipped: string[] } | { ok: false; error: string };

const CODE = (c: unknown) => c === null || c === 'F' || (typeof c === 'string' && UUID_RE.test(c));
function cleanCells(input: unknown): Cell[] | null {
  if (!Array.isArray(input) || input.length > 2000) return null;
  const out: Cell[] = [];
  for (const c of input) {
    if (!c || !UUID_RE.test(c.id) || !ISO_RE.test(c.date) || !CODE(c.from) || !CODE(c.to)) return null;
    out.push({ id: c.id, date: c.date, from: c.from, to: c.to });
  }
  return out;
}

async function row(ctx: Ctx, supabase: any, id: string) {
  if (!UUID_RE.test(String(id))) return null;
  const { data } = await supabase.from('ai_changes').select('id, actor_id, status, changes, cells, period_start, created_at').eq('organization_id', ctx.orgId).eq('id', id);
  return data?.[0] ?? null;
}

async function published(ctx: Ctx, supabase: any, start: string): Promise<boolean> {
  let q = supabase.from('schedules').select('status').eq('organization_id', ctx.orgId).eq('start_date', start);
  if (ctx.unitId) q = q.eq('unit_id', ctx.unitId);
  const { data } = await q;
  return (data ?? []).some((s: any) => s.status === 'published');
}

export async function confirmProposal(ctx: Ctx, supabase: any, id: string, cellsInput: unknown): Promise<ConfirmResult> {
  const r = await row(ctx, supabase, id);
  if (!r || r.actor_id !== ctx.userId) return { ok: false, error: 'Proposta não encontrada. Peça de novo.' };
  if (r.status !== 'proposed') return { ok: false, error: 'Essa proposta já foi usada.' };
  if (Date.now() - Date.parse(r.created_at) > PROPOSAL_MINUTES * 60_000) return { ok: false, error: 'A proposta venceu. Peça de novo.' };
  const changes = (r.changes ?? []) as Change[];
  const cells = cleanCells(cellsInput);
  if (!cells) return { ok: false, error: 'Não foi possível ler as mudanças da escala. Peça de novo.' };
  if (!changes.length && !cells.length) return { ok: false, error: 'Não há nada para gravar.' };
  if (cells.length) {
    if (!ctx.canEditSchedule || !r.period_start) return { ok: false, error: 'Seu perfil não permite mudar a escala.' };
    if (await published(ctx, supabase, r.period_start)) return { ok: false, error: 'Essa escala está publicada. Reabra para mudar.' };
  }
  for (const c of changes) {
    const why = await writeChange(ctx, supabase, c, 'apply', true);
    if (why) return { ok: false, error: `Nada foi alterado: ${why}. Peça de novo.` };
  }

  // marca antes de gravar, para dois cliques não aplicarem duas vezes
  const claim = await supabase.from('ai_changes').update({ status: 'applied', applied_at: new Date().toISOString(), cells }).eq('id', id).eq('organization_id', ctx.orgId).eq('status', 'proposed').select('id');
  if (claim.error || !claim.data?.length) return { ok: false, error: 'Essa proposta já foi usada.' };

  const why = await applyAll(ctx, supabase, changes);
  if (why) {
    await supabase.from('ai_changes').update({ status: 'undone', undone_at: new Date().toISOString() }).eq('id', id).eq('organization_id', ctx.orgId);
    return { ok: false, error: `Nada foi alterado: ${why}.` };
  }
  return { ok: true };
}

export async function undoProposal(ctx: Ctx, supabase: any, id: string, openStart: string): Promise<UndoResult> {
  const r = await row(ctx, supabase, id);
  if (!r || (r.actor_id !== ctx.userId && ctx.role !== 'owner' && ctx.role !== 'admin')) return { ok: false, error: 'Alteração não encontrada.' };
  if (r.status !== 'applied') return { ok: false, error: 'Essa alteração já foi desfeita.' };
  const changes = (r.changes ?? []) as Change[];
  const cells = (r.cells ?? []) as Cell[];
  if (cells.length) {
    if (!ctx.canEditSchedule) return { ok: false, error: 'Seu perfil não permite mudar a escala.' };
    if (r.period_start !== openStart) return { ok: false, error: `Essa alteração mexeu na escala de ${Engine.fmtBR(r.period_start)}. Abra esse período para desfazer.` };
    if (await published(ctx, supabase, r.period_start)) return { ok: false, error: 'Essa escala está publicada. Reabra para desfazer.' };
  }

  const skipped: string[] = [];
  let reverted = 0;
  for (const c of [...changes].reverse()) {
    const why = await writeChange(ctx, supabase, c, 'undo');
    if (why) skipped.push(`${describeChanges([c], [])[0]}: ${why}`);
    else reverted++;
  }
  if (changes.length && !reverted && !cells.length) return { ok: false, error: `Nada foi desfeito. ${skipped[0] ?? ''}` };

  const mark = await supabase.from('ai_changes').update({ status: 'undone', undone_at: new Date().toISOString() }).eq('id', id).eq('organization_id', ctx.orgId).eq('status', 'applied').select('id');
  if (mark.error || !mark.data?.length) return { ok: false, error: 'Não foi possível registrar o desfazer.' };
  return { ok: true, cells, skipped };
}
