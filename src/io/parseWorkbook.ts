import type { WorkBook } from 'xlsx';
import type { CategoryKind } from '../db/types';
import { MONTHS } from '../lib/dates';
import { parseAmount } from '../lib/money';
import { classifyExpense } from '../lib/classify';

export interface ParsedRow {
  kind: CategoryKind;
  name: string;
  /** Um valor por mês (janeiro a dezembro); 0 quando vazio. */
  values: number[];
}

export const normalize = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

type SheetGroup = 'renda' | 'fixa' | 'extra' | 'variavel';

const GROUP_HEADERS: Record<string, SheetGroup> = {
  'despesas fixas': 'fixa',
  'custos extras': 'extra',
  'despesas variaveis': 'variavel',
};

/** O grupo da planilha é só uma pista: cada despesa é classificada pela natureza (fixa ou variável). */
function kindFor(group: SheetGroup, name: string): CategoryKind {
  if (group === 'renda') return 'renda';
  return classifyExpense(name, group === 'extra' ? 'variavel' : group);
}

const SKIP = /^(total|acumulado)/;
const COLS = 'BCDEFGHIJKLM'.split('');

function cellNumber(cell: { v?: unknown } | undefined): number {
  if (!cell || cell.v == null || cell.v === '') return 0;
  if (typeof cell.v === 'number') return cell.v;
  const n = parseAmount(String(cell.v));
  return Number.isNaN(n) ? 0 : n;
}

function parseSheet(
  sheet: WorkBook['Sheets'][string],
  initialGroup: SheetGroup | null,
  maxRow: number,
): ParsedRow[] {
  const rows: ParsedRow[] = [];
  let group = initialGroup;
  let headerSeen = false;

  for (let r = 1; r <= maxRow; r++) {
    const label = sheet[`A${r}`]?.v;
    const isMonthHeader = normalize(String(sheet[`B${r}`]?.v ?? '')) === MONTHS[0];
    const name = label == null ? '' : String(label).trim();
    const key = normalize(name);

    if (isMonthHeader) headerSeen = true;
    if (key in GROUP_HEADERS) {
      group = GROUP_HEADERS[key];
      headerSeen = true;
      continue;
    }
    if (!headerSeen || isMonthHeader || !name || !group || SKIP.test(key)) continue;

    rows.push({ kind: kindFor(group, name), name, values: COLS.map((c) => cellNumber(sheet[`${c}${r}`])) });
  }
  return rows;
}

function findSheet(wb: WorkBook, name: string) {
  const real = wb.SheetNames.find((n) => normalize(n) === name);
  return real ? wb.Sheets[real] : undefined;
}

function lastRow(sheet: WorkBook['Sheets'][string]): number {
  const ref = sheet['!ref'];
  const m = ref?.match(/:[A-Z]+(\d+)$/);
  return m ? Math.min(Number(m[1]), 500) : 200;
}

/** Lê as abas "Renda" e "Despesas" no formato da planilha Gastos.xlsx. */
export function parseWorkbook(wb: WorkBook): ParsedRow[] {
  const renda = findSheet(wb, 'renda');
  const despesas = findSheet(wb, 'despesas');
  if (!renda && !despesas) throw new Error('A planilha precisa ter as abas "Renda" e/ou "Despesas".');
  return [
    ...(renda ? parseSheet(renda, 'renda', lastRow(renda)) : []),
    ...(despesas ? parseSheet(despesas, null, lastRow(despesas)) : []),
  ];
}

/** Tenta descobrir o ano pelas datas da aba "Gráfico". */
export function guessYear(wb: WorkBook): number | null {
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    for (const [addr, cell] of Object.entries(sheet)) {
      if (addr.startsWith('!')) continue;
      const c = cell as { t?: string; v?: unknown };
      if (c.t === 'd' && c.v instanceof Date) return c.v.getFullYear();
    }
  }
  return null;
}
