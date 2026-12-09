// Tipos mínimos do motor de regras (engine.js). O motor é JavaScript compartilhado com o protótipo e os testes.
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Violation {
  type: string;
  sev: 'erro' | 'aviso';
  empId: string | null;
  dates: string[];
  weight: number;
  msg: string;
  src: string;
  shiftId?: string;
  i?: number;
}
export interface Evaluation {
  violations: Violation[];
  errors: number;
  warnings: number;
  holidayWarnings: number;
  status: 'invalido' | 'pendente' | 'valido';
}
declare const Engine: {
  PAD: number;
  DEFAULT_RULES: Record<string, any>;
  TRANSICAO_PADRAO: any[];
  DOW_SHORT: string[];
  DOW_LONG: string[];
  TYPE_LABEL: Record<string, string>;
  addDays(iso: string, n: number): string;
  dowOf(iso: string): number;
  fmtDM(iso: string): string;
  fmtBR(iso: string): string;
  fmtH(h: number): string;
  mondayOnOrAfter(iso: string): string;
  regimeAt(rules: any, date: string): any;
  regimesDoPeriodo(ctx: any): any[];
  makeCtx(cfg: any): any;
  buildRows(ctx: any, grid: any): Record<string, (string | null)[]>;
  cloneRows(rows: any): Record<string, (string | null)[]>;
  validateEmployee(ctx: any, emp: any, row: any, fast?: boolean): Violation[];
  coverageStats(ctx: any, rows: any): any[];
  evaluate(ctx: any, rows: any, fast?: boolean): Evaluation;
  weeklyStats(ctx: any, emp: any, row: any): any[];
  bankProjection(ctx: any, emp: any, stats: any): any;
  summary(ctx: any, rows: any): any;
  ageAt(birth: string, date: string): number;
  isMenor(emp: any, date: string): boolean;
  optimize(ctx: any, rows: any, opts?: any): Promise<{ rows: any; cost: number }>;
  generate(ctx: any, rows: any, opts?: any): Promise<{ rows: any; ev: Evaluation; score: number }>;
  applyPreferences(
    ctx: any,
    rows: any,
    opts?: any,
  ): Promise<{
    rows: any;
    ev: Evaluation;
    changed: boolean;
    errors: number;
    applied: { empId: string; date: string; idx: number; code: string }[];
    rejected: { edit: { empId: string; date: string; code: string }; why: string }[];
  }>;
  demoState(startISO: string): any;
};
export default Engine;
