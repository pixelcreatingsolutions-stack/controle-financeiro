import { describe, expect, it } from 'vitest';
import { summarizeYear } from './calc';
import type { Category, CategoryKind, InvestOp, Transaction } from '../db/types';
import { addMonths } from './dates';
import { parseAmount } from './money';
import { classifyExpense, migrateKind } from './classify';

const cat = (id: string, kind: CategoryKind): Category => ({
  id, name: id, kind, order: 0, archived: 0, updatedAt: '', deleted: 0, dirty: 0,
});

let seq = 0;
const tx = (categoryId: string, date: string, amount: number, op?: InvestOp): Transaction => ({
  id: String(seq++), categoryId, date, description: '', amount, op, updatedAt: '', deleted: 0, dirty: 0,
});

const categories = [cat('salario', 'renda'), cat('agua', 'fixa'), cat('carro', 'fixa'), cat('outros', 'variavel'), cat('cdb', 'investimento')];

describe('summarizeYear', () => {
  it('reproduz o saldo acumulado da planilha', () => {
    const s = summarizeYear({
      year: 2025,
      categories,
      transactionsOfYear: [
        tx('salario', '2025-01-01', 5000),
        tx('agua', '2025-01-01', 90),
        tx('carro', '2025-01-01', 900),
        tx('outros', '2025-01-01', 500),
        tx('salario', '2025-02-01', 2500),
        tx('agua', '2025-02-01', 45),
      ],
      transactionsBefore: [],
      saldoInicial: 0,
    });

    expect(s.renda.slice(0, 2)).toEqual([5000, 2500]);
    expect(s.despesas.slice(0, 2)).toEqual([1490, 45]);
    expect(s.saldo.slice(0, 3)).toEqual([3510, 5965, 5965]);
    expect(s.byKind.fixa[0]).toBe(990);
    expect(s.byCategory.agua.slice(0, 2)).toEqual([90, 45]);
  });

  it('aportes saem do caixa, resgates voltam e rendimentos só aumentam o investido', () => {
    const s = summarizeYear({
      year: 2025,
      categories,
      transactionsOfYear: [
        tx('salario', '2025-01-05', 3000),
        tx('cdb', '2025-01-10', 1000, 'aporte'),
        tx('cdb', '2025-02-10', 20, 'rendimento'),
        tx('cdb', '2025-03-10', 300, 'resgate'),
      ],
      transactionsBefore: [],
      saldoInicial: 0,
    });
    expect(s.saldo.slice(0, 3)).toEqual([2000, 2000, 2300]);
    expect(s.investido.slice(0, 3)).toEqual([1000, 1020, 720]);
    expect(s.aportesLiquidos.slice(0, 3)).toEqual([1000, 0, -300]);
  });

  it('usa saldo inicial e anos anteriores como abertura', () => {
    const s = summarizeYear({
      year: 2026,
      categories,
      transactionsOfYear: [],
      transactionsBefore: [tx('salario', '2025-05-01', 1000), tx('agua', '2025-05-01', 200), tx('cdb', '2025-06-01', 300, 'aporte')],
      saldoInicial: 100,
    });
    expect(s.saldoAbertura).toBe(600);
    expect(s.investidoAbertura).toBe(300);
    expect(s.saldo[11]).toBe(600);
    expect(s.investido[11]).toBe(300);
  });
});

describe('classificação de despesas', () => {
  it('separa fixas e variáveis pela natureza', () => {
    expect(classifyExpense('Carro', 'variavel')).toBe('fixa');
    expect(classifyExpense('Combustível', 'fixa')).toBe('variavel');
    expect(classifyExpense('Aluguel do apartamento', 'variavel')).toBe('fixa');
    expect(classifyExpense('Restaurante', 'fixa')).toBe('variavel');
    expect(classifyExpense('Coisa nova', 'fixa')).toBe('fixa');
  });

  it('converte o antigo grupo "Custos extras"', () => {
    expect(migrateKind('Empréstimo', 'extra')).toBe('fixa');
    expect(migrateKind('Medicamentos', 'extra')).toBe('variavel');
    expect(migrateKind('Algo', 'extra')).toBe('variavel');
    expect(migrateKind('Salário', 'renda')).toBe('renda');
  });
});

describe('utilitários', () => {
  it('addMonths limita ao último dia do mês', () => {
    expect(addMonths('2025-01-31', 1)).toBe('2025-02-28');
    expect(addMonths('2025-11-15', 3)).toBe('2026-02-15');
  });

  it('parseAmount entende o formato brasileiro', () => {
    expect(parseAmount('1.234,56')).toBe(1234.56);
    expect(parseAmount('R$ 45')).toBe(45);
    expect(parseAmount('1.200')).toBe(1200);
    expect(parseAmount('12.5')).toBe(12.5);
    expect(Number.isNaN(parseAmount('abc'))).toBe(true);
  });
});
