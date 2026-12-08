export type NlAction =
  | { id: string; kind: 'days'; days: number[] }
  | { id: string; kind: 'rmdays'; days: number[] }
  | { id: string; kind: 'turno'; value: string }
  | { id: string; kind: 'reset' };

declare const NL: {
  parseRequest(text: string, employees: { id: string; name: string }[], shifts: { id: string; name: string }[]): { acts: NlAction[]; unknown: string[] };
  applyToEmployee(current: { folgaFixa?: number[]; turno?: string }, acts: NlAction[]): { folgaFixa: number[]; turno: string };
  describe(act: NlAction, empName: string, shifts: { id: string; name: string }[]): string;
};
export default NL;
