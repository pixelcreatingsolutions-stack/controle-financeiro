import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { guessYear, parseWorkbook } from './parseWorkbook';

const file = new URL('../../Gastos.xlsx', import.meta.url);
const hasLocalXlsx = existsSync(file);

describe.skipIf(!hasLocalXlsx)('parseWorkbook com Gastos.xlsx', () => {
  // Ler dentro de cada teste: o corpo do describe roda na coleta mesmo com skipIf.
  const load = () => parseWorkbook(XLSX.read(readFileSync(file), { cellDates: true }));
  const find = (name: string) => load().find((r) => r.name.trim() === name);

  it('lê renda, despesas e grupos', () => {
    const rows = load();
    expect(find('Salário')).toMatchObject({ kind: 'renda' });
    expect(find('Salário')!.values[0]).toBe(5000);
    expect(find('Água')).toMatchObject({ kind: 'fixa' });
    expect(find('Água')!.values[0]).toBe(90);
    expect(find('Carro')).toMatchObject({ kind: 'fixa' });
    expect(find('Combustível')).toMatchObject({ kind: 'variavel' });
    expect(find('Cartão PASSAI')).toMatchObject({ kind: 'variavel' });
    expect(find('Outros')).toMatchObject({ kind: 'variavel' });
    expect(rows.every((r) => ['renda', 'fixa', 'variavel'].includes(r.kind))).toBe(true);
    expect(rows.some((r) => /total|acumulado/i.test(r.name))).toBe(false);
  });

  it('descobre o ano', () => {
    expect(guessYear(XLSX.read(readFileSync(file), { cellDates: true }))).toBe(2025);
  });
});

describe('parseWorkbook sintético', () => {
  it('ignora linhas de total e respeita os cabeçalhos de grupo', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Despesas'],
      ['Despesas fixas', 'janeiro', 'fevereiro'],
      ['Luz', 100, '1.200,50'],
      ['Total das despesas', 100],
      ['Custos extras'],
      ['Cartão', 300],
      ['Financiamento', 900],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, 'Despesas');
    const rows = parseWorkbook(wb);
    expect(rows.map((r) => [r.kind, r.name, r.values[0], r.values[1]])).toEqual([
      ['fixa', 'Luz', 100, 1200.5],
      ['variavel', 'Cartão', 300, 0],
      ['fixa', 'Financiamento', 900, 0],
    ]);
  });
});
