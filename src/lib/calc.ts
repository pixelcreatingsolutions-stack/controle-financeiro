import type { Category, CategoryKind, Transaction } from '../db/types';
import { EXPENSE_KINDS } from '../db/types';

type Months = number[];

const zeros = (): Months => Array.from({ length: 12 }, () => 0);
export const round2 = (v: number) => Math.round(v * 100) / 100;

export function isExpense(kind: CategoryKind): boolean {
  return EXPENSE_KINDS.includes(kind);
}

/** Efeito no dinheiro em caixa: renda entra, despesa sai, aporte sai, resgate entra, rendimento não mexe no caixa. */
export function cashEffect(t: Transaction, kind: CategoryKind | undefined): number {
  if (!kind) return 0;
  if (kind === 'renda') return t.amount;
  if (kind === 'investimento') {
    if (t.op === 'resgate') return t.amount;
    if (t.op === 'rendimento') return 0;
    return -t.amount;
  }
  return -t.amount;
}

/** Efeito no total investido: aporte e rendimento somam, resgate subtrai. */
export function investedEffect(t: Transaction, kind: CategoryKind | undefined): number {
  if (kind !== 'investimento') return 0;
  return t.op === 'resgate' ? -t.amount : t.amount;
}

export interface YearSummary {
  /** Soma por categoria e mês: byCategory[categoryId][mês]. Investimentos já com sinal (resgate negativo). */
  byCategory: Record<string, Months>;
  byKind: Record<CategoryKind, Months>;
  renda: Months;
  despesas: Months;
  /** Aportes menos resgates do mês (dinheiro que saiu do caixa para investimentos). */
  aportesLiquidos: Months;
  /** Renda - despesas - aportes líquidos. */
  resultado: Months;
  /** Dinheiro em caixa acumulado no fim de cada mês. */
  saldo: Months;
  /** Total investido no fim de cada mês (aportes - resgates + rendimentos). */
  investido: Months;
  saldoAbertura: number;
  investidoAbertura: number;
}

/**
 * Reproduz as abas Renda, Despesas e Saldo da planilha para um ano.
 * A abertura é o saldo inicial configurado mais o resultado de todos os anos anteriores.
 */
export function summarizeYear(params: {
  year: number;
  categories: Category[];
  transactionsOfYear: Transaction[];
  transactionsBefore: Transaction[];
  saldoInicial: number;
}): YearSummary {
  const { year, categories, transactionsOfYear, transactionsBefore, saldoInicial } = params;
  const kindById = new Map(categories.map((c) => [c.id, c.kind]));

  const byCategory: Record<string, Months> = {};
  const byKind: Record<CategoryKind, Months> = { renda: zeros(), fixa: zeros(), variavel: zeros(), investimento: zeros() };
  const caixa = zeros();
  const invest = zeros();

  for (const t of transactionsOfYear) {
    const [y, m] = t.date.split('-').map(Number);
    if (y !== year) continue;
    const kind = kindById.get(t.categoryId);
    if (!kind) continue;
    const i = m - 1;
    caixa[i] += cashEffect(t, kind);
    invest[i] += investedEffect(t, kind);
    if (kind === 'investimento') {
      if (t.op === 'rendimento') continue;
      const v = t.op === 'resgate' ? -t.amount : t.amount;
      (byCategory[t.categoryId] ??= zeros())[i] += v;
      byKind.investimento[i] += v;
    } else {
      (byCategory[t.categoryId] ??= zeros())[i] += t.amount;
      byKind[kind][i] += t.amount;
    }
  }

  let saldoAbertura = saldoInicial;
  let investidoAbertura = 0;
  for (const t of transactionsBefore) {
    const kind = kindById.get(t.categoryId);
    saldoAbertura += cashEffect(t, kind);
    investidoAbertura += investedEffect(t, kind);
  }
  saldoAbertura = round2(saldoAbertura);
  investidoAbertura = round2(investidoAbertura);

  for (const k of Object.keys(byCategory)) byCategory[k] = byCategory[k].map(round2);
  for (const k of Object.keys(byKind) as CategoryKind[]) byKind[k] = byKind[k].map(round2);

  const renda = byKind.renda;
  const despesas = zeros().map((_, i) => round2(byKind.fixa[i] + byKind.variavel[i]));
  const aportesLiquidos = byKind.investimento;
  const resultado = caixa.map(round2);
  const saldo = cumulative(saldoAbertura, resultado);
  const investido = cumulative(investidoAbertura, invest.map(round2));

  return { byCategory, byKind, renda, despesas, aportesLiquidos, resultado, saldo, investido, saldoAbertura, investidoAbertura };
}

export function cumulative(start: number, deltas: number[]): number[] {
  const out: number[] = [];
  deltas.forEach((d, i) => out.push(round2((i === 0 ? start : out[i - 1]) + d)));
  return out;
}

export const sum = (list: number[]) => round2(list.reduce((a, b) => a + b, 0));
