import Dexie, { type EntityTable } from 'dexie';
import { migrateKind } from '../lib/classify';
import { defaultPaid } from '../lib/dates';
import type { Category, Settings, Transaction } from './types';

export const db = new Dexie('controle-financeiro') as Dexie & {
  categories: EntityTable<Category, 'id'>;
  transactions: EntityTable<Transaction, 'id'>;
  settings: EntityTable<Settings, 'id'>;
};

const stores = {
  categories: 'id, kind, order, dirty, deleted',
  transactions: 'id, date, categoryId, dirty, deleted',
  settings: 'id, dirty',
};

db.version(1).stores(stores);

// v2: despesas passam a ter só dois grupos (fixas e variáveis) e entra a reserva mínima.
db.version(2)
  .stores(stores)
  .upgrade(async (tx) => {
    const ts = new Date().toISOString();
    await tx
      .table('categories')
      .toCollection()
      .modify((c: Category & { kind: string }) => {
        const kind = migrateKind(c.name, c.kind);
        if (kind !== c.kind) {
          c.kind = kind;
          c.updatedAt = ts;
          c.dirty = 1;
        }
      });
    await tx
      .table('settings')
      .toCollection()
      .modify((s: Settings & { investPct?: number }) => {
        s.reservaMinima ??= 0;
        delete s.investPct;
      });
  });

// v3: contas a pagar. O que já venceu fica como pago; o que vence depois de hoje, a pagar.
db.version(3)
  .stores(stores)
  .upgrade(async (tx) => {
    const ts = new Date().toISOString();
    await tx
      .table('transactions')
      .toCollection()
      .modify((t: Transaction) => {
        if (t.paid !== undefined) return;
        t.paid = defaultPaid(t.date);
        t.updatedAt = ts;
        t.dirty = 1;
      });
  });

/** Disparado após qualquer escrita local; o motor de sync escuta para enviar as mudanças. */
export const localChanges = new EventTarget();

export function notifyLocalChange() {
  localChanges.dispatchEvent(new Event('change'));
}
