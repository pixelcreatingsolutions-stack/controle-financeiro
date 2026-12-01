import { describe, expect, it } from 'vitest';
import type { Category, CategoryKind, InvestOp, Transaction } from '../db/types';
import { analyzeCapacity, applySchedule, buildProjection, expenseSchedule, freeToSpend } from './projection';

const cat = (id: string, kind: CategoryKind): Category => ({
  id, name: id, kind, order: 0, archived: 0, updatedAt: '', deleted: 0, dirty: 0,
});
let seq = 0;
const tx = (categoryId: string, date: string, amount: number, op?: InvestOp): Transaction => ({
  id: String(seq++), categoryId, date, description: '', amount, op, updatedAt: '', deleted: 0, dirty: 0,
});

const categories = [cat('salario', 'renda'), cat('ferias', 'renda'), cat('aluguel', 'fixa'), cat('mercado', 'variavel'), cat('cdb', 'investimento')];

describe('buildProjection', () => {
  const history = [
    tx('salario', '2026-08-05', 3000), tx('salario', '2026-09-05', 3000), tx('salario', '2026-10-05', 3000),
    tx('ferias', '2026-09-05', 1000),
    tx('aluguel', '2026-09-10', 1000), tx('aluguel', '2026-10-10', 1000),
    tx('mercado', '2026-08-15', 600), tx('mercado', '2026-09-15', 900), tx('mercado', '2026-10-15', 300),
  ];

  it('estima renda e despesas recorrentes e usa média para variáveis', () => {
    const p = buildProjection({
      categories, transactions: history, saldoInicial: 0, start: { year: 2026, month0: 10 }, horizon: 3, estimate: true,
    });
    // Abertura: 9000 + 1000 - 2000 - 1800
    expect(p.saldoAbertura).toBe(6200);
    expect(p.months[0]).toMatchObject({ renda: 3000, despesas: 1600, resultado: 1400, saldo: 7600, rendaEstimada: 3000 });
    expect(p.months[2].saldo).toBe(10400);
    expect(p.mediaDespesas).toBe(1266.67);
  });

  it('usa lançamentos futuros, mantém o maior valor de despesa e desconta aportes', () => {
    const p = buildProjection({
      categories,
      transactions: [
        ...history,
        tx('mercado', '2026-11-03', 800),
        tx('cdb', '2026-11-20', 500, 'aporte'),
        tx('cdb', '2026-12-20', 200, 'resgate'),
        tx('cdb', '2026-12-20', 50, 'rendimento'),
      ],
      saldoInicial: 0, start: { year: 2026, month0: 10 }, horizon: 2, estimate: true,
    });
    expect(p.months[0]).toMatchObject({ despesas: 1800, aportes: 500, resultado: 700 });
    expect(p.months[1]).toMatchObject({ despesas: 1600, aportes: -200, resultado: 1600 });
  });

  it('sem estimativa usa apenas o que foi lançado', () => {
    const p = buildProjection({
      categories, transactions: history, saldoInicial: 0, start: { year: 2026, month0: 10 }, horizon: 2, estimate: false,
    });
    expect(p.months.map((m) => m.saldo)).toEqual([6200, 6200]);
  });
});

describe('analyzeCapacity', () => {
  it('reserva o dinheiro que fará falta nos meses seguintes', () => {
    // Mês 2 tem um gasto grande: o caixa cai para 1000.
    const saldos = [3000, 4000, 1000, 2500];
    const c = analyzeCapacity(saldos, 500);
    expect(c.livreNoMes).toEqual([500, 500, 500, 2000]);
    expect(c.planoAportes).toEqual([500, 0, 0, 1500]);
    expect(c.mensalConstante).toBe(166.66);
    expect(c.primeiroAbaixoReserva).toBe(-1);
  });

  it('não sugere nada quando o caixa já fica abaixo da reserva', () => {
    const c = analyzeCapacity([800, -200, 300], 0);
    expect(c.livreNoMes).toEqual([0, 0, 300]);
    expect(c.primeiroNegativo).toBe(1);
  });
});

describe('freeToSpend', () => {
  it('mês que fecha negativo não tem nada livre, mesmo com dinheiro guardado', () => {
    // Começa com 5163; dez fecha −2137, jan +2780, fev +280.
    const f = freeToSpend([3026, 5806, 6086], 5163, 500);
    expect(f.livreNoMes).toEqual([0, 2780, 280]);
    expect(f.mensalConstante).toBe(0);
  });

  it('guarda parte da sobra para cobrir um mês negativo à frente', () => {
    // Mês 0 sobra 2000, mês 1 fecha −1000, mês 2 sobra 500.
    const f = freeToSpend([3000, 2000, 2500], 1000, 0);
    expect(f.livreNoMes).toEqual([1000, 0, 500]);
    expect(f.guardarParaDepois).toEqual([1000, 0, 0]);
  });

  it('completa a reserva antes de liberar a sobra', () => {
    const f = freeToSpend([1500, 2500], 1000, 2000);
    expect(f.completarReserva).toEqual([1000, 500]);
    expect(f.livreNoMes).toEqual([0, 500]);
  });
});

describe('simulação de gasto', () => {
  it('divide parcelas e acumula o impacto nos meses seguintes', () => {
    const s = expenseSchedule({ amount: 1000, startOffset: 1, installments: 3, recurring: false }, 5);
    expect(s).toEqual([0, 333.33, 333.33, 333.34, 0]);
    expect(applySchedule([2000, 2000, 2000, 2000, 2000], s)).toEqual([2000, 1666.67, 1333.34, 1000, 1000]);
  });

  it('gasto recorrente sai todo mês', () => {
    expect(expenseSchedule({ amount: 100, startOffset: 0, installments: 1, recurring: true }, 3)).toEqual([100, 100, 100]);
  });
});
