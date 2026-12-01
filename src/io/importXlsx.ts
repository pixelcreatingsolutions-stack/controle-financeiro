import { db, notifyLocalChange } from '../db/db';
import type { Category, Transaction } from '../db/types';
import { defaultPaid, toISODate } from '../lib/dates';
import { guessYear, normalize, parseWorkbook, type ParsedRow } from './parseWorkbook';

export interface XlsxPreview {
  rows: ParsedRow[];
  guessedYear: number | null;
}

export async function readXlsx(file: File): Promise<XlsxPreview> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  return { rows: parseWorkbook(wb), guessedYear: guessYear(wb) };
}

export interface ImportResult {
  categoriesCreated: number;
  transactionsCreated: number;
  transactionsReplaced: number;
}

/**
 * Cria as categorias que faltam e um lançamento no dia 1º de cada mês com valor.
 * Com `replaceYear`, os lançamentos já existentes no ano são excluídos antes.
 */
export async function importParsedRows(rows: ParsedRow[], year: number, replaceYear: boolean): Promise<ImportResult> {
  const ts = new Date().toISOString();
  const result: ImportResult = { categoriesCreated: 0, transactionsCreated: 0, transactionsReplaced: 0 };

  await db.transaction('rw', db.categories, db.transactions, async () => {
    const existing = await db.categories.filter((c) => !c.deleted).toArray();
    const byKey = new Map(existing.map((c) => [`${c.kind}|${normalize(c.name)}`, c]));
    const nextOrder = new Map<string, number>();
    for (const c of existing) nextOrder.set(c.kind, Math.max(nextOrder.get(c.kind) ?? 0, c.order + 1));

    if (replaceYear) {
      const old = await db.transactions
        .where('date')
        .between(`${year}-01-01`, `${year}-12-31`, true, true)
        .filter((t) => !t.deleted)
        .toArray();
      await db.transactions.bulkUpdate(
        old.map((t) => ({ key: t.id, changes: { deleted: 1 as const, updatedAt: ts, dirty: 1 as const } })),
      );
      result.transactionsReplaced = old.length;
    }

    const newCats: Category[] = [];
    const newTxs: Transaction[] = [];

    for (const row of rows) {
      const key = `${row.kind}|${normalize(row.name)}`;
      let cat = byKey.get(key);
      if (!cat) {
        const order = nextOrder.get(row.kind) ?? 0;
        nextOrder.set(row.kind, order + 1);
        cat = {
          id: crypto.randomUUID(), name: row.name, kind: row.kind, order,
          archived: 0, updatedAt: ts, deleted: 0, dirty: 1,
        };
        byKey.set(key, cat);
        newCats.push(cat);
      }
      row.values.forEach((amount, month0) => {
        if (!amount) return;
        const date = toISODate(year, month0, 1);
        newTxs.push({
          id: crypto.randomUUID(),
          categoryId: cat.id,
          date,
          description: row.name,
          amount: Math.round(amount * 100) / 100,
          paid: defaultPaid(date),
          updatedAt: ts,
          deleted: 0,
          dirty: 1,
        });
      });
    }

    await db.categories.bulkAdd(newCats);
    await db.transactions.bulkAdd(newTxs);
    result.categoriesCreated = newCats.length;
    result.transactionsCreated = newTxs.length;
  });

  notifyLocalChange();
  return result;
}
