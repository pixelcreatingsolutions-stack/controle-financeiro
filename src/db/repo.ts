import { db, notifyLocalChange } from './db';
import { addMonths, defaultPaid } from '../lib/dates';
import {
  DEFAULT_SETTINGS,
  type Category,
  type CategoryKind,
  type InvestOp,
  type Settings,
  type Transaction,
} from './types';

const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

/* ---------------------------- Lançamentos ---------------------------- */

export interface TransactionInput {
  categoryId: string;
  date: string;
  description: string;
  amount: number;
  op?: InvestOp;
  paid?: 0 | 1;
}

/** Com repetição, `paid` vale só para o primeiro mês; os seguintes seguem o vencimento. */
export async function createTransaction(input: TransactionInput, repeatMonths = 1): Promise<string[]> {
  const ts = now();
  const rows: Transaction[] = Array.from({ length: Math.max(1, repeatMonths) }, (_, i) => {
    const date = addMonths(input.date, i);
    return {
      id: uuid(),
      ...input,
      description: input.description.trim(),
      date,
      paid: i === 0 && input.paid !== undefined ? input.paid : defaultPaid(date),
      updatedAt: ts,
      deleted: 0,
      dirty: 1,
    };
  });
  await db.transactions.bulkAdd(rows);
  notifyLocalChange();
  return rows.map((r) => r.id);
}

export async function updateTransaction(id: string, patch: Partial<TransactionInput>) {
  await db.transactions.update(id, {
    ...patch,
    ...(patch.description !== undefined && { description: patch.description.trim() }),
    updatedAt: now(),
    dirty: 1,
  });
  notifyLocalChange();
}

export async function deleteTransactions(ids: string[]) {
  const ts = now();
  await db.transactions.bulkUpdate(ids.map((key) => ({ key, changes: { deleted: 1, updatedAt: ts, dirty: 1 } })));
  notifyLocalChange();
}

export async function restoreTransactions(ids: string[]) {
  const ts = now();
  await db.transactions.bulkUpdate(ids.map((key) => ({ key, changes: { deleted: 0, updatedAt: ts, dirty: 1 } })));
  notifyLocalChange();
}

export async function duplicateTransaction(id: string): Promise<string | undefined> {
  const t = await db.transactions.get(id);
  if (!t) return;
  const [newId] = await createTransaction({
    categoryId: t.categoryId,
    date: t.date,
    description: t.description,
    amount: t.amount,
    op: t.op,
  });
  return newId;
}

export async function setTransactionsPaid(ids: string[], paid: 0 | 1) {
  const ts = now();
  await db.transactions.bulkUpdate(ids.map((key) => ({ key, changes: { paid, updatedAt: ts, dirty: 1 } })));
  notifyLocalChange();
}

/* ----------------------------- Categorias ----------------------------- */

export interface CategoryInput {
  name: string;
  kind: CategoryKind;
}

async function nextOrder(kind: CategoryKind): Promise<number> {
  const list = await db.categories.where('kind').equals(kind).toArray();
  return list.reduce((max, c) => Math.max(max, c.order), -1) + 1;
}

export async function createCategory(input: CategoryInput): Promise<string> {
  const id = uuid();
  await db.categories.add({
    id,
    name: input.name.trim(),
    kind: input.kind,
    order: await nextOrder(input.kind),
    archived: 0,
    updatedAt: now(),
    deleted: 0,
    dirty: 1,
  });
  notifyLocalChange();
  return id;
}

export async function updateCategory(id: string, patch: Partial<CategoryInput>) {
  const current = await db.categories.get(id);
  if (!current) return;
  const changes: Partial<Category> = { updatedAt: now(), dirty: 1 };
  if (patch.name !== undefined) changes.name = patch.name.trim();
  if (patch.kind !== undefined && patch.kind !== current.kind) {
    changes.kind = patch.kind;
    changes.order = await nextOrder(patch.kind);
  }
  await db.categories.update(id, changes);
  notifyLocalChange();
}

export async function setCategoryArchived(id: string, archived: boolean) {
  await db.categories.update(id, { archived: archived ? 1 : 0, updatedAt: now(), dirty: 1 });
  notifyLocalChange();
}

/** Troca a posição da categoria com a vizinha (acima ou abaixo) dentro do mesmo grupo. */
export async function moveCategory(id: string, direction: -1 | 1) {
  await db.transaction('rw', db.categories, async () => {
    const current = await db.categories.get(id);
    if (!current) return;
    const siblings = (await db.categories.where('kind').equals(current.kind).toArray())
      .filter((c) => !c.deleted)
      .sort((a, b) => a.order - b.order);
    const idx = siblings.findIndex((c) => c.id === id);
    const other = siblings[idx + direction];
    if (!other) return;
    const ts = now();
    // Reindexa o grupo inteiro para corrigir ordens repetidas vindas de outros aparelhos.
    const reordered = [...siblings];
    [reordered[idx], reordered[idx + direction]] = [reordered[idx + direction], reordered[idx]];
    await db.categories.bulkUpdate(
      reordered
        .map((c, order) => ({ c, order }))
        .filter(({ c, order }) => c.order !== order)
        .map(({ c, order }) => ({ key: c.id, changes: { order, updatedAt: ts, dirty: 1 as const } })),
    );
  });
  notifyLocalChange();
}

export async function countCategoryTransactions(categoryId: string): Promise<number> {
  return db.transactions
    .where('categoryId')
    .equals(categoryId)
    .filter((t) => !t.deleted)
    .count();
}

export class CategoryInUseError extends Error {
  constructor(public count: number) {
    super(`A categoria possui ${count} lançamento(s).`);
  }
}

/** Exclui a categoria. Se houver lançamentos, exige `moveTo` para transferi-los antes. */
export async function deleteCategory(id: string, moveTo?: string) {
  const ts = now();
  await db.transaction('rw', db.categories, db.transactions, async () => {
    const txs = await db.transactions.where('categoryId').equals(id).filter((t) => !t.deleted).toArray();
    if (txs.length && !moveTo) throw new CategoryInUseError(txs.length);
    if (txs.length && moveTo) {
      await db.transactions.bulkUpdate(
        txs.map((t) => ({ key: t.id, changes: { categoryId: moveTo, updatedAt: ts, dirty: 1 as const } })),
      );
    }
    await db.categories.update(id, { deleted: 1, updatedAt: ts, dirty: 1 });
  });
  notifyLocalChange();
}

export const DEFAULT_CATEGORIES: Record<CategoryKind, string[]> = {
  renda: ['Salário', 'Férias', 'Extras', 'Décimo terceiro', 'VA', 'Outros rendimentos'],
  fixa: [
    'Água', 'Internet', 'IPTV', 'CTRL PLAY', 'Telefone celular', 'Dízimo', 'Academia de esportes',
    'Faculdade', 'Mesada', 'Carro', 'Empréstimo', 'IPVA/Licenciamento', 'Bradesco', 'Itaú',
  ],
  variavel: [
    'Alimentação / supermercado', 'Combustível', 'Revisões do automóvel', 'Condução', 'Cartão BOM',
    'Cartão PASSAI', 'Medicamentos', 'Cuidados pessoais / Salão de beleza', 'Fim de semana', 'Férias', 'Outros',
  ],
  investimento: ['Reserva de emergência', 'Tesouro Direto', 'CDB', 'Ações / FIIs'],
};

export async function seedDefaultCategories() {
  const ts = now();
  const rows: Category[] = [];
  for (const [kind, names] of Object.entries(DEFAULT_CATEGORIES) as [CategoryKind, string[]][]) {
    names.forEach((name, order) =>
      rows.push({ id: uuid(), name, kind, order, archived: 0, updatedAt: ts, deleted: 0, dirty: 1 }),
    );
  }
  await db.categories.bulkAdd(rows);
  notifyLocalChange();
}

/* ---------------------------- Configurações ---------------------------- */

export async function getSettings(): Promise<Settings> {
  return (await db.settings.get('settings')) ?? DEFAULT_SETTINGS;
}

export async function updateSettings(patch: Partial<Pick<Settings, 'saldoInicial' | 'reservaMinima'>>) {
  const current = await getSettings();
  await db.settings.put({ ...current, ...patch, updatedAt: now(), dirty: 1 });
  notifyLocalChange();
}

/* ------------------------------- Geral ------------------------------- */

export async function clearLocalData() {
  await db.transaction('rw', db.categories, db.transactions, db.settings, async () => {
    await Promise.all([db.categories.clear(), db.transactions.clear(), db.settings.clear()]);
  });
}
