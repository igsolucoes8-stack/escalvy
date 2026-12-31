'use server';

import { revalidatePath } from 'next/cache';
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { confirmProposal, undoProposal, type Cell, type ConfirmResult, type UndoResult } from '@/lib/ai-apply';

export interface AiHistoryItem {
  id: string;
  request: string;
  lines: string[];
  status: 'applied' | 'undone';
  when: string;
}

// Só o clique em Confirmar chega aqui. A IA não tem acesso a esta ação.
export async function confirmAssistant(id: string, cells: Cell[]): Promise<ConfirmResult> {
  const ctx = await getContext();
  if (!ctx.canEditTeam) return { ok: false, error: 'Você não tem permissão.' };
  const res = await confirmProposal(ctx, await createClient(), id, cells);
  if (res.ok) revalidatePath('/app', 'layout');
  return res;
}

export async function undoAssistant(id: string, openStart: string): Promise<UndoResult> {
  const ctx = await getContext();
  if (!ctx.canEditTeam) return { ok: false, error: 'Você não tem permissão.' };
  const res = await undoProposal(ctx, await createClient(), id, openStart);
  if (res.ok) revalidatePath('/app', 'layout');
  return res;
}

export async function assistantHistory(): Promise<AiHistoryItem[]> {
  const ctx = await getContext();
  if (!ctx.canEditTeam) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from('ai_changes')
    .select('id, request, summary, status, applied_at, undone_at')
    .eq('organization_id', ctx.orgId)
    .in('status', ['applied', 'undone'])
    .order('applied_at', { ascending: false })
    .limit(5);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    request: r.request as string,
    lines: (r.summary ?? []) as string[],
    status: r.status as 'applied' | 'undone',
    when: new Date((r.undone_at ?? r.applied_at) as string).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
  }));
}
