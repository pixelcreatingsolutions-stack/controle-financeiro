import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { DEFAULT_SETTINGS, KINDS, type Category } from './types';

export function sortCategories(list: Category[]): Category[] {
  return [...list].sort(
    (a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.order - b.order || a.name.localeCompare(b.name),
  );
}

/** `undefined` enquanto carrega. */
export function useCategories(includeArchived = true) {
  return useLiveQuery(async () => {
    const all = await db.categories.filter((c) => !c.deleted && (includeArchived || !c.archived)).toArray();
    return sortCategories(all);
  }, [includeArchived]);
}

export function useTransactionsBetween(from: string, to: string) {
  return useLiveQuery(
    () =>
      db.transactions
        .where('date')
        .between(from, to, true, true)
        .filter((t) => !t.deleted)
        .toArray(),
    [from, to],
  );
}

export function useTransactionsBefore(date: string) {
  return useLiveQuery(
    () =>
      db.transactions
        .where('date')
        .below(date)
        .filter((t) => !t.deleted)
        .toArray(),
    [date],
  );
}

export function useAllTransactions() {
  return useLiveQuery(() => db.transactions.filter((t) => !t.deleted).toArray(), []);
}

export function useSettings() {
  return useLiveQuery(async () => (await db.settings.get('settings')) ?? DEFAULT_SETTINGS, []);
}

export function usePendingCount() {
  return useLiveQuery(async () => {
    const [c, t, s] = await Promise.all([
      db.categories.where('dirty').equals(1).count(),
      db.transactions.where('dirty').equals(1).count(),
      db.settings.where('dirty').equals(1).count(),
    ]);
    return c + t + s;
  }, []);
}
