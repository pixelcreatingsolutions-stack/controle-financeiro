import type { Category, CategoryKind, Transaction } from '../db/types';
import { cashEffect, round2 } from './calc';
import { MONTHS_SHORT } from './dates';

const HISTORY = 3;

const monthIndex = (year: number, month0: number) => year * 12 + month0;
const txMonthIndex = (t: Transaction) => {
  const [y, m] = t.date.split('-').map(Number);
  return monthIndex(y, m - 1);
};
const floor2 = (v: number) => Math.floor(v * 100 + 1e-6) / 100;

export interface ProjectionMonth {
  year: number;
  month0: number;
  label: string;
  renda: number;
  despesas: number;
  /** Aportes menos resgates já lançados para o mês. */
  aportes: number;
  /** Parte de renda/despesas que veio da estimativa (meses sem lançamento). */
  rendaEstimada: number;
  despesasEstimadas: number;
  resultado: number;
  /** Dinheiro em caixa no fim do mês. */
  saldo: number;
}

export interface Projection {
  /** Caixa no início do primeiro mês projetado. */
  saldoAbertura: number;
  months: ProjectionMonth[];
  /** Média mensal de despesas dos últimos 3 meses fechados. */
  mediaDespesas: number;
}

/**
 * Projeta o caixa a partir do mês `start`.
 * Com `estimate`, meses sem lançamento recebem uma estimativa conservadora baseada nos 3 meses anteriores:
 * - renda e despesas fixas recorrentes (presentes em 2 dos 3 meses) repetem o último valor;
 * - despesas variáveis usam a média dos 3 meses;
 * - despesas usam o maior valor entre o lançado e o estimado (o mês atual pode estar incompleto);
 * - renda só é estimada quando não há nenhum lançamento daquela categoria no mês.
 */
export function buildProjection(params: {
  categories: Category[];
  transactions: Transaction[];
  saldoInicial: number;
  start: { year: number; month0: number };
  horizon: number;
  estimate: boolean;
}): Projection {
  const { categories, transactions, saldoInicial, start, horizon, estimate } = params;
  const kindById = new Map<string, CategoryKind>(categories.map((c) => [c.id, c.kind]));
  const startIdx = monthIndex(start.year, start.month0);

  let saldoAbertura = saldoInicial;
  const registered = new Map<string, number[]>();
  const history = new Map<string, number[]>();
  const aportes = Array<number>(horizon).fill(0);

  for (const t of transactions) {
    const kind = kindById.get(t.categoryId);
    if (!kind) continue;
    const idx = txMonthIndex(t);
    if (idx < startIdx) {
      saldoAbertura += cashEffect(t, kind);
      const h = idx - (startIdx - HISTORY);
      if (h >= 0 && kind !== 'investimento') {
        const arr = history.get(t.categoryId) ?? Array<number>(HISTORY).fill(0);
        arr[h] += t.amount;
        history.set(t.categoryId, arr);
      }
      continue;
    }
    const off = idx - startIdx;
    if (off >= horizon) continue;
    if (kind === 'investimento') {
      aportes[off] -= cashEffect(t, kind);
      continue;
    }
    const arr = registered.get(t.categoryId) ?? Array<number>(horizon).fill(0);
    arr[off] += t.amount;
    registered.set(t.categoryId, arr);
  }

  const renda = Array<number>(horizon).fill(0);
  const despesas = Array<number>(horizon).fill(0);
  const rendaEst = Array<number>(horizon).fill(0);
  const despEst = Array<number>(horizon).fill(0);
  let historyExpenses = 0;

  for (const c of categories) {
    if (c.kind === 'investimento') continue;
    const reg = registered.get(c.id) ?? Array<number>(horizon).fill(0);
    const hist = history.get(c.id) ?? Array<number>(HISTORY).fill(0);
    if (c.kind !== 'renda') historyExpenses += hist.reduce((a, b) => a + b, 0);

    let est = 0;
    if (estimate) {
      const nonZero = hist.filter((v) => v > 0);
      const recurring = nonZero.length >= 2;
      if (c.kind === 'variavel') est = hist.reduce((a, b) => a + b, 0) / HISTORY;
      else if (recurring) est = nonZero[nonZero.length - 1];
    }

    for (let i = 0; i < horizon; i++) {
      if (c.kind === 'renda') {
        const v = reg[i] > 0 ? reg[i] : est;
        renda[i] += v;
        rendaEst[i] += v - reg[i];
      } else {
        const v = Math.max(reg[i], est);
        despesas[i] += v;
        despEst[i] += v - reg[i];
      }
    }
  }

  saldoAbertura = round2(saldoAbertura);
  const months: ProjectionMonth[] = [];
  let saldo = saldoAbertura;
  for (let i = 0; i < horizon; i++) {
    const idx = startIdx + i;
    const resultado = round2(renda[i] - despesas[i] - aportes[i]);
    saldo = round2(saldo + resultado);
    months.push({
      year: Math.floor(idx / 12),
      month0: idx % 12,
      label: `${MONTHS_SHORT[idx % 12]}/${String(Math.floor(idx / 12)).slice(2)}`,
      renda: round2(renda[i]),
      despesas: round2(despesas[i]),
      aportes: round2(aportes[i]),
      rendaEstimada: round2(rendaEst[i]),
      despesasEstimadas: round2(despEst[i]),
      resultado,
      saldo,
    });
  }

  return { saldoAbertura, months, mediaDespesas: round2(historyExpenses / HISTORY) };
}

export interface Capacity {
  /** Valor único que pode sair no mês i sem que nenhum mês seguinte fique abaixo da reserva. */
  livreNoMes: number[];
  /** Plano de aportes: o máximo a investir em cada mês, considerando os aportes anteriores do próprio plano. */
  planoAportes: number[];
  /** Valor fixo que pode sair todos os meses (gasto ou aporte recorrente) sem furar a reserva. */
  mensalConstante: number;
  primeiroAbaixoReserva: number;
  primeiroNegativo: number;
}

export function analyzeCapacity(saldos: number[], reserva: number): Capacity {
  const n = saldos.length;
  const sufMin = Array<number>(n);
  for (let i = n - 1; i >= 0; i--) sufMin[i] = Math.min(saldos[i], i + 1 < n ? sufMin[i + 1] : Infinity);

  const livreNoMes = sufMin.map((v) => Math.max(0, floor2(v - reserva)));

  let acumulado = 0;
  const planoAportes = sufMin.map((v) => {
    const x = Math.max(0, floor2(v - reserva - acumulado));
    acumulado = round2(acumulado + x);
    return x;
  });

  let mensal = Infinity;
  saldos.forEach((s, k) => (mensal = Math.min(mensal, (s - reserva) / (k + 1))));

  return {
    livreNoMes,
    planoAportes,
    mensalConstante: n ? Math.max(0, floor2(mensal)) : 0,
    primeiroAbaixoReserva: saldos.findIndex((s) => s < reserva),
    primeiroNegativo: saldos.findIndex((s) => s < 0),
  };
}

export interface FreeToSpend {
  /** Sobra do próprio mês que pode ser gasta sem usar o dinheiro com que o mês começa. */
  livreNoMes: number[];
  /** Quanto da sobra do mês precisa ficar guardada para cobrir meses seguintes que fecham no negativo. */
  guardarParaDepois: number[];
  /** Quanto da sobra do mês precisa ficar guardada para completar a reserva mínima. */
  completarReserva: number[];
  /** Valor fixo que pode sair todos os meses sem que o dinheiro em conta caia abaixo do inicial (ou da reserva). */
  mensalConstante: number;
}

/**
 * Dinheiro realmente livre em cada mês: a sobra do mês (renda − despesas), sem tocar no que já estava em conta
 * no início dele, descontando o que precisa ficar guardado para os meses seguintes e para a reserva mínima.
 */
export function freeToSpend(saldos: number[], saldoAbertura: number, reserva: number): FreeToSpend {
  const n = saldos.length;
  const sufMin = Array<number>(n);
  for (let i = n - 1; i >= 0; i--) sufMin[i] = Math.min(saldos[i], i + 1 < n ? sufMin[i + 1] : Infinity);
  const opening = (i: number) => (i === 0 ? saldoAbertura : saldos[i - 1]);

  const livreNoMes = sufMin.map((v, i) => Math.max(0, floor2(v - Math.max(opening(i), reserva))));
  const guardarParaDepois = saldos.map((s, i) => round2(s - sufMin[i]));
  const completarReserva = saldos.map((_, i) => round2(Math.max(0, reserva - opening(i))));

  const piso = Math.max(saldoAbertura, reserva);
  let mensal = Infinity;
  saldos.forEach((s, k) => (mensal = Math.min(mensal, (s - piso) / (k + 1))));

  return { livreNoMes, guardarParaDepois, completarReserva, mensalConstante: n ? Math.max(0, floor2(mensal)) : 0 };
}

export interface SimulatedExpense {
  amount: number;
  /** Mês do primeiro pagamento (0 = primeiro mês da projeção). */
  startOffset: number;
  /** 1 = à vista; N = parcelado em N meses (valor total dividido). */
  installments: number;
  /** Se verdadeiro, `amount` sai todo mês a partir de `startOffset`. */
  recurring: boolean;
}

/** Valor que sai em cada mês por causa do gasto simulado. */
export function expenseSchedule(e: SimulatedExpense, horizon: number): number[] {
  const out = Array<number>(horizon).fill(0);
  if (!(e.amount > 0)) return out;
  if (e.recurring) {
    for (let i = e.startOffset; i < horizon; i++) out[i] = e.amount;
    return out;
  }
  const n = Math.max(1, Math.floor(e.installments));
  const parcela = floor2(e.amount / n);
  for (let p = 0; p < n; p++) {
    const i = e.startOffset + p;
    if (i >= horizon) break;
    // A última parcela absorve a diferença de centavos.
    out[i] = p === n - 1 ? round2(e.amount - parcela * (n - 1)) : parcela;
  }
  return out;
}

export function applySchedule(saldos: number[], schedule: number[]): number[] {
  let acc = 0;
  return saldos.map((s, i) => {
    acc += schedule[i] ?? 0;
    return round2(s - acc);
  });
}
