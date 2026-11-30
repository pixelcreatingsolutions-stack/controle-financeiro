import { db, notifyLocalChange } from '../db/db';
import type { Category, Settings, Transaction } from '../db/types';

interface BackupFile {
  app: 'controle-financeiro';
  version: 1;
  exportedAt: string;
  categories: Category[];
  transactions: Transaction[];
  settings: Settings | null;
}

export async function exportBackup() {
  const data: BackupFile = {
    app: 'controle-financeiro',
    version: 1,
    exportedAt: new Date().toISOString(),
    categories: await db.categories.filter((c) => !c.deleted).toArray(),
    transactions: await db.transactions.filter((t) => !t.deleted).toArray(),
    settings: (await db.settings.get('settings')) ?? null,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `controle-financeiro-${data.exportedAt.slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Mescla o backup com os dados atuais (registros com o mesmo id são substituídos). */
export async function importBackup(file: File): Promise<{ categories: number; transactions: number }> {
  const data = JSON.parse(await file.text()) as BackupFile;
  if (data.app !== 'controle-financeiro' || !Array.isArray(data.categories) || !Array.isArray(data.transactions)) {
    throw new Error('Arquivo de backup inválido.');
  }
  const ts = new Date().toISOString();
  const mark = <T,>(row: T) => ({ ...row, updatedAt: ts, dirty: 1 as const, deleted: 0 as const });

  await db.transaction('rw', db.categories, db.transactions, db.settings, async () => {
    await db.categories.bulkPut(data.categories.map(mark));
    await db.transactions.bulkPut(data.transactions.map(mark));
    if (data.settings) await db.settings.put({ ...data.settings, id: 'settings', updatedAt: ts, dirty: 1 });
  });
  notifyLocalChange();
  return { categories: data.categories.length, transactions: data.transactions.length };
}
