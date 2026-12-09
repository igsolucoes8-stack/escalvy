// Leitura e validação de planilhas de funcionários (CSV, Excel ou texto colado).
// Roda no navegador (para mostrar a prévia) e no servidor (que valida tudo de novo antes de gravar).

export interface ImportRow {
  name: string;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  sex: 'F' | 'M' | null;
  birth_date: string | null; // AAAA-MM-DD
  contract_weekly_hours: number | null;
  preferred_shift_id: string | null;
  fixed_days_off: number[];
  is_apprentice: boolean;
  monthly_salary: number | null;
}

export interface ShiftRef {
  id: string;
  name: string;
}

export interface PreviewRow {
  line: number; // número da linha na planilha
  row: ImportRow | null; // nulo quando a linha não pode ser importada
  error: string | null; // motivo de a linha ser ignorada
  warnings: string[]; // campos que foram ignorados, mas a pessoa entra mesmo assim
  duplicate: boolean; // já existe alguém com esse nome (será ignorada)
}

export const MAX_IMPORT_ROWS = 500;

export const norm = (s: unknown): string =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

type Field = 'name' | 'job' | 'email' | 'phone' | 'sex' | 'birth' | 'hours' | 'shift' | 'days' | 'apprentice' | 'salary';

const HEADERS: Record<Field, string[]> = {
  name: ['nome', 'nome completo', 'funcionario', 'colaborador', 'empregado', 'pessoa'],
  job: ['funcao', 'cargo', 'ocupacao', 'posto'],
  email: ['email', 'e-mail', 'e mail'],
  phone: ['telefone', 'celular', 'whatsapp', 'fone', 'tel', 'contato'],
  sex: ['sexo', 'genero'],
  birth: ['nascimento', 'data de nascimento', 'data nascimento', 'nasc', 'dt nascimento', 'data nasc'],
  hours: ['jornada', 'jornada semanal', 'horas', 'horas semanais', 'carga horaria', 'horas por semana', 'jornada contratual'],
  shift: ['turno', 'turno preferido', 'horario'],
  days: ['folga', 'folga fixa', 'dia de folga', 'dias de folga', 'dia folga'],
  apprentice: ['aprendiz', 'menor aprendiz'],
  salary: ['salario', 'salario mensal', 'remuneracao'],
};

function fieldOf(header: string): Field | null {
  const h = norm(header).replace(/[*:()]/g, '').trim();
  for (const f of Object.keys(HEADERS) as Field[]) if (HEADERS[f].includes(h)) return f;
  return null;
}

/** Divide texto em linhas e colunas. Detecta tabulação (colado do Excel), ponto e vírgula ou vírgula; respeita aspas. */
export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const count = (c: string) => firstLine.split(c).length - 1;
  const delim = count('\t') > 0 ? '\t' : count(';') >= count(',') && count(';') > 0 ? ';' : count(',') > 0 ? ',' : '\t';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const DOW_WORDS: [RegExp, number][] = [
  [/\bdom(ingo)?s?\b/, 0],
  [/\bseg(unda)?(-feira)?s?\b/, 1],
  [/\bter(ca)?(-feira)?s?\b/, 2],
  [/\bqua(rta)?(-feira)?s?\b/, 3],
  [/\bqui(nta)?(-feira)?s?\b/, 4],
  [/\bsex(ta)?(-feira)?s?\b/, 5],
  [/\bsab(ado)?s?\b/, 6],
];

export function parseDays(v: string): number[] | null {
  const s = norm(v);
  if (!s) return [];
  if (/^(nenhum|nenhuma|nao|-|n\/a)$/.test(s)) return [];
  const out = new Set<number>();
  for (const [re, d] of DOW_WORDS) if (re.test(s)) out.add(d);
  if (/fim de semana|fds/.test(s)) {
    out.add(6);
    out.add(0);
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}

export function parseSex(v: string): 'F' | 'M' | null | undefined {
  const s = norm(v);
  if (!s) return null;
  if (/^(f|fem|feminino|mulher)$/.test(s)) return 'F';
  if (/^(m|masc|masculino|homem)$/.test(s)) return 'M';
  return undefined; // valor que não entendi
}

export function parseBool(v: string): boolean | undefined {
  const s = norm(v);
  if (s === '') return false;
  if (/^(sim|s|x|1|true|verdadeiro|yes|y)$/.test(s)) return true;
  if (/^(nao|n|0|false|falso|no|-)$/.test(s)) return false;
  return undefined;
}

export function parseNumber(v: string): number | null {
  let s = String(v ?? '')
    .replace(/R\$|\s|h(oras?)?$/gi, '')
    .trim();
  if (!s) return null;
  // 1.234,56 (BR) ou 1234.56 (US)
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function parseDate(v: string, today = new Date()): string | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let mt = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mt) {
    y = +mt[1];
    m = +mt[2];
    d = +mt[3];
  } else if ((mt = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})$/))) {
    d = +mt[1];
    m = +mt[2];
    y = +mt[3];
    if (y < 100) y += y > today.getFullYear() % 100 ? 1900 : 2000;
  } else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  const age = today.getFullYear() - y;
  if (age < 10 || age > 100) return null;
  if (dt.getTime() > today.getTime()) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function matchShift(v: string, shifts: ShiftRef[]): string | null | undefined {
  const s = norm(v);
  if (!s || /^(qualquer|todos|indiferente|-)$/.test(s)) return null;
  const exact = shifts.find((t) => norm(t.name) === s);
  if (exact) return exact.id;
  const part = shifts.filter((t) => norm(t.name).startsWith(s) || s.startsWith(norm(t.name)) || norm(t.name).includes(s));
  if (part.length === 1) return part[0].id;
  return undefined;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Transforma as linhas da planilha em uma prévia validada. */
export function buildPreview(table: string[][], shifts: ShiftRef[], existingNames: string[], today = new Date()): { rows: PreviewRow[]; hasHeader: boolean; truncated: boolean } {
  if (table.length === 0) return { rows: [], hasHeader: false, truncated: false };

  const first = table[0].map((c) => String(c ?? ''));
  const mapped = first.map(fieldOf);
  const hasHeader = mapped.includes('name') || mapped.filter(Boolean).length >= 2;

  let cols: (Field | null)[];
  let body: string[][];
  if (hasHeader) {
    cols = mapped;
    body = table.slice(1);
  } else {
    // sem cabeçalho: "Nome" ou "Nome, Função"
    cols = ['name', 'job'];
    body = table;
  }

  const seen = new Set(existingNames.map(norm));
  const truncated = body.length > MAX_IMPORT_ROWS;
  const rows: PreviewRow[] = [];

  body.slice(0, MAX_IMPORT_ROWS).forEach((cells, i) => {
    const line = i + (hasHeader ? 2 : 1);
    const get = (f: Field) => {
      const idx = cols.indexOf(f);
      return idx >= 0 ? String(cells[idx] ?? '').trim() : '';
    };
    const name = get('name').replace(/\s+/g, ' ');
    if (!name) {
      rows.push({ line, row: null, error: 'Sem nome', warnings: [], duplicate: false });
      return;
    }
    if (name.length > 120) {
      rows.push({ line, row: null, error: 'Nome muito longo', warnings: [], duplicate: false });
      return;
    }

    const warnings: string[] = [];
    const r: ImportRow = {
      name,
      job_title: get('job').slice(0, 80) || null,
      email: null,
      phone: get('phone').slice(0, 30) || null,
      sex: null,
      birth_date: null,
      contract_weekly_hours: null,
      preferred_shift_id: null,
      fixed_days_off: [],
      is_apprentice: false,
      monthly_salary: null,
    };

    const email = get('email');
    if (email) {
      if (EMAIL_RE.test(email)) r.email = email.slice(0, 120);
      else warnings.push(`e-mail "${email}" parece errado`);
    }
    const sex = get('sex');
    if (sex) {
      const p = parseSex(sex);
      if (p === undefined) warnings.push(`sexo "${sex}" não entendido (use F ou M)`);
      else r.sex = p;
    }
    const birth = get('birth');
    if (birth) {
      const p = parseDate(birth, today);
      if (!p) warnings.push(`nascimento "${birth}" inválido (use dia/mês/ano)`);
      else r.birth_date = p;
    }
    const hours = get('hours');
    if (hours) {
      const n = parseNumber(hours);
      if (n == null || n < 1 || n > 44) warnings.push(`jornada "${hours}" fora do limite de 1 a 44 horas`);
      else r.contract_weekly_hours = Math.round(n * 2) / 2;
    }
    const shift = get('shift');
    if (shift) {
      const p = matchShift(shift, shifts);
      if (p === undefined) warnings.push(`turno "${shift}" não existe na empresa`);
      else r.preferred_shift_id = p;
    }
    const days = get('days');
    if (days) {
      const p = parseDays(days);
      if (p === null) warnings.push(`folga "${days}" não entendida (ex.: sábado, domingo)`);
      else r.fixed_days_off = p;
    }
    const app = get('apprentice');
    if (app) {
      const p = parseBool(app);
      if (p === undefined) warnings.push(`aprendiz "${app}" não entendido (use sim ou não)`);
      else r.is_apprentice = p;
    }
    const sal = get('salary');
    if (sal) {
      const n = parseNumber(sal);
      if (n == null || n < 0 || n > 10_000_000) warnings.push(`salário "${sal}" inválido`);
      else r.monthly_salary = Math.round(n * 100) / 100;
    }

    const key = norm(name);
    const duplicate = seen.has(key);
    seen.add(key);
    rows.push({ line, row: r, error: null, warnings, duplicate });
  });

  return { rows, hasHeader, truncated };
}

/** Validação rígida no servidor: aceita só o formato exato de ImportRow, nunca confia no navegador. */
export function cleanImportRow(raw: unknown, validShiftIds: Set<string>): ImportRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const name = str(o.name, 120);
  if (!name) return null;

  const sex = o.sex === 'F' || o.sex === 'M' ? o.sex : null;
  const birth = typeof o.birth_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.birth_date) && parseDate(o.birth_date) ? o.birth_date : null;
  const hours = typeof o.contract_weekly_hours === 'number' && o.contract_weekly_hours >= 1 && o.contract_weekly_hours <= 44 ? Math.round(o.contract_weekly_hours * 2) / 2 : null;
  const shift = typeof o.preferred_shift_id === 'string' && validShiftIds.has(o.preferred_shift_id) ? o.preferred_shift_id : null;
  const days = Array.isArray(o.fixed_days_off)
    ? [...new Set(o.fixed_days_off.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)
    : [];
  const salary = typeof o.monthly_salary === 'number' && o.monthly_salary >= 0 && o.monthly_salary <= 10_000_000 ? Math.round(o.monthly_salary * 100) / 100 : null;
  const email = str(o.email, 120);

  return {
    name,
    job_title: str(o.job_title, 80),
    email: email && EMAIL_RE.test(email) ? email : null,
    phone: str(o.phone, 30),
    sex,
    birth_date: birth,
    contract_weekly_hours: hours,
    preferred_shift_id: shift,
    fixed_days_off: days,
    is_apprentice: o.is_apprentice === true,
    monthly_salary: salary,
  };
}

/** Modelo de planilha para baixar. Ponto e vírgula + BOM: abre direto no Excel em português. */
export function templateCsv(shiftNames: string[], withSalary: boolean): string {
  const turno = (i: number) => shiftNames[i] ?? shiftNames[0] ?? '';
  const head = ['Nome', 'Função', 'Turno', 'Folga fixa', 'Sexo', 'Nascimento', 'Jornada semanal', 'Aprendiz', 'E-mail', 'Telefone'];
  const lines = [
    ['Ana Souza', 'Caixa', turno(0), 'Domingo', 'F', '12/03/1995', '44', 'Não', 'ana@empresa.com', '(11) 98888-7777'],
    ['Bruno Lima', 'Vendedor', turno(1), 'Sábado e domingo', 'M', '05/11/1990', '', 'Não', '', ''],
    ['Carla Dias', 'Atendente', '', '', 'F', '20/08/2008', '30', 'Sim', '', ''],
  ];
  if (withSalary) {
    head.push('Salário');
    lines[0].push('1800,00');
    lines[1].push('2100,00');
    lines[2].push('900,00');
  }
  const q = (c: string) => (/[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  return '﻿' + [head, ...lines].map((l) => l.map(q).join(';')).join('\r\n') + '\r\n';
}
