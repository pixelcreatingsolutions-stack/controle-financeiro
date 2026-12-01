import type { Table } from 'dexie';
import { db } from '../db/db';
import type { Category, Settings, Transaction } from '../db/types';
import { supabase } from '../lib/supabase';
import { migrateKind } from '../lib/classify';
import { defaultPaid } from '../lib/dates';

/* ------------------------------ Estado ------------------------------ */

export type SyncStatus = 'idle' | 'syncing' | 'error' | 'offline' | 'disabled';

export interface SyncState {
  status: SyncStatus;
  lastSyncAt: string | null;
  error: string | null;
}

let state: SyncState = {
  status: supabase ? 'idle' : 'disabled',
  lastSyncAt: localStorage.getItem('sync:lastSyncAt'),
  error: null,
};
const listeners = new Set<() => void>();

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const syncStore = {
  get: () => state,
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

/* --------------------------- Mapeamentos --------------------------- */

interface RemoteRow {
  synced_at: string;
  updated_at: string;
  [key: string]: unknown;
}

interface SyncRow {
  id: string;
  updatedAt: string;
  dirty: 0 | 1;
}

interface TableSpec<L extends SyncRow> {
  remote: string;
  local: Table;
  conflictKey: string;
  localKey: (r: RemoteRow) => string;
  toRemote: (row: L, userId: string) => Record<string, unknown>;
  fromRemote: (r: RemoteRow) => L;
}

const categorySpec: TableSpec<Category> = {
  remote: 'categories',
  local: db.categories,
  conflictKey: 'id',
  localKey: (r) => r.id as string,
  toRemote: (c, userId) => ({
    id: c.id,
    user_id: userId,
    name: c.name,
    kind: c.kind,
    sort_order: c.order,
    archived: !!c.archived,
    deleted: !!c.deleted,
    updated_at: c.updatedAt,
  }),
  fromRemote: (r) => {
    // Registros gravados por versões antigas (grupo "Custos extras") são reclassificados e reenviados.
    const kind = migrateKind(r.name as string, r.kind as string);
    return {
      id: r.id as string,
      name: r.name as string,
      kind,
      order: r.sort_order as number,
      archived: r.archived ? 1 : 0,
      deleted: r.deleted ? 1 : 0,
      updatedAt: r.updated_at,
      dirty: kind === r.kind ? 0 : 1,
    };
  },
};

const transactionSpec: TableSpec<Transaction> = {
  remote: 'transactions',
  local: db.transactions,
  conflictKey: 'id',
  localKey: (r) => r.id as string,
  toRemote: (t, userId) => ({
    id: t.id,
    user_id: userId,
    category_id: t.categoryId,
    date: t.date,
    description: t.description,
    amount: t.amount,
    op: t.op ?? null,
    paid: t.paid === undefined ? null : !!t.paid,
    deleted: !!t.deleted,
    updated_at: t.updatedAt,
  }),
  fromRemote: (r) => ({
    id: r.id as string,
    categoryId: r.category_id as string,
    date: r.date as string,
    description: (r.description as string) ?? '',
    amount: Number(r.amount),
    ...(r.op ? { op: r.op as Transaction['op'] } : {}),
    paid: r.paid == null ? defaultPaid(r.date as string) : r.paid ? 1 : 0,
    deleted: r.deleted ? 1 : 0,
    updatedAt: r.updated_at,
    dirty: 0,
  }),
};

const settingsSpec: TableSpec<Settings> = {
  remote: 'settings',
  local: db.settings,
  conflictKey: 'user_id',
  localKey: () => 'settings',
  toRemote: (s, userId) => ({
    user_id: userId,
    saldo_inicial: s.saldoInicial,
    reserva_minima: s.reservaMinima,
    updated_at: s.updatedAt,
  }),
  fromRemote: (r) => ({
    id: 'settings',
    saldoInicial: Number(r.saldo_inicial),
    reservaMinima: Number(r.reserva_minima ?? 0),
    updatedAt: r.updated_at,
    dirty: 0,
  }),
};

// Categorias antes dos lançamentos para que a categoria exista no servidor primeiro.
const SPECS = [categorySpec, transactionSpec, settingsSpec] as unknown as TableSpec<SyncRow>[];

/* ------------------------------ Cursores ------------------------------ */

const cursorKey = (userId: string, table: string) => `sync:${userId}:${table}`;

export function resetSyncCursors() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith('sync:'))
    .forEach((k) => localStorage.removeItem(k));
  setState({ lastSyncAt: null });
}

/* ------------------------------ Pull/Push ------------------------------ */

const PAGE = 1000;

async function pull(spec: TableSpec<SyncRow>, userId: string) {
  const key = cursorKey(userId, spec.remote);
  let cursor = localStorage.getItem(key) ?? '1970-01-01T00:00:00Z';

  for (;;) {
    const { data, error } = await supabase!
      .from(spec.remote)
      .select('*')
      .gt('synced_at', cursor)
      .order('synced_at', { ascending: true })
      .limit(PAGE);
    if (error) throw error;
    const rows = (data ?? []) as RemoteRow[];
    if (!rows.length) break;

    await db.transaction('rw', spec.local, async () => {
      for (const raw of rows) {
        const r = { ...raw, updated_at: new Date(raw.updated_at).toISOString() };
        const local: SyncRow | undefined = await spec.local.get(spec.localKey(r));
        // Última gravação vence: alterações locais pendentes mais novas são preservadas.
        if (!local || !local.dirty || r.updated_at >= local.updatedAt) {
          await spec.local.put(spec.fromRemote(r));
        }
      }
    });

    cursor = rows[rows.length - 1].synced_at;
    localStorage.setItem(key, cursor);
    if (rows.length < PAGE) break;
  }
}

async function push(spec: TableSpec<SyncRow>, userId: string) {
  const dirty: SyncRow[] = await spec.local.where('dirty').equals(1).toArray();
  for (let i = 0; i < dirty.length; i += 500) {
    const chunk = dirty.slice(i, i + 500);
    const { error } = await supabase!
      .from(spec.remote)
      .upsert(chunk.map((row) => spec.toRemote(row, userId)), { onConflict: spec.conflictKey });
    if (error) throw error;

    await db.transaction('rw', spec.local, async () => {
      for (const row of chunk) {
        const current: SyncRow | undefined = await spec.local.get(row.id);
        // Só limpa a marca se o registro não foi alterado durante o envio.
        if (current && current.updatedAt === row.updatedAt) {
          await spec.local.update(row.id, { dirty: 0 });
        }
      }
    });
  }
}

/* ------------------------------ Execução ------------------------------ */

let running: Promise<void> | null = null;
let rerun = false;

export async function syncNow(userId: string): Promise<void> {
  if (!supabase) return;
  if (!navigator.onLine) {
    setState({ status: 'offline' });
    return;
  }
  if (running) {
    rerun = true;
    return running;
  }

  running = (async () => {
    setState({ status: 'syncing', error: null });
    try {
      do {
        rerun = false;
        for (const spec of SPECS) await pull(spec, userId);
        for (const spec of SPECS) await push(spec, userId);
      } while (rerun);
      const lastSyncAt = new Date().toISOString();
      localStorage.setItem('sync:lastSyncAt', lastSyncAt);
      setState({ status: 'idle', lastSyncAt });
    } catch (e) {
      const message = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      setState({ status: navigator.onLine ? 'error' : 'offline', error: message });
    } finally {
      running = null;
    }
  })();
  return running;
}
