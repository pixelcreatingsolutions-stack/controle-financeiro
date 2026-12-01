export const MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

export const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const pad = (n: number) => String(n).padStart(2, '0');

export function toISODate(year: number, month0: number, day: number): string {
  return `${year}-${pad(month0 + 1)}-${pad(day)}`;
}

export function todayISO(): string {
  const d = new Date();
  return toISODate(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Situação inicial de uma conta: paga se já venceu, a pagar se vence depois de hoje. */
export const defaultPaid = (date: string): 0 | 1 => (date <= todayISO() ? 1 : 0);

/** Hoje, se o mês selecionado for o atual; senão o dia 1º do mês selecionado. */
export function defaultDateFor(year: number, month0: number): string {
  const d = new Date();
  return d.getFullYear() === year && d.getMonth() === month0 ? todayISO() : toISODate(year, month0, 1);
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d + n);
  return toISODate(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Soma meses mantendo o dia, limitado ao último dia do mês de destino (31/01 + 1 = 28/02). */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ty = Math.floor(total / 12);
  const tm = total % 12;
  const lastDay = new Date(ty, tm + 1, 0).getDate();
  return toISODate(ty, tm, Math.min(d, lastDay));
}

export function parseISO(iso: string): { year: number; month0: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { year: y, month0: m - 1, day: d };
}

export function formatDateBR(iso: string): string {
  const { year, month0, day } = parseISO(iso);
  return `${pad(day)}/${pad(month0 + 1)}/${year}`;
}

export function monthRange(year: number, month0: number): [string, string] {
  const last = new Date(year, month0 + 1, 0).getDate();
  return [toISODate(year, month0, 1), toISODate(year, month0, last)];
}
