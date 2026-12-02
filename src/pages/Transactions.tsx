import { Fragment, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MonthPicker, YearPicker, usePeriod } from '../components/Period';
import { TransactionForm } from '../components/TransactionForm';
import { useToast } from '../components/Toast';
import {
  Button, Card, ConfirmDialog, CopyIcon, EditIcon, EmptyState, IconButton, Input, PageHeader, PlusIcon,
  SearchIcon, Select, TrashIcon, cx,
} from '../components/ui';
import { useCategories, useTransactionsBetween } from '../db/hooks';
import { deleteTransactions, duplicateTransaction, restoreTransactions } from '../db/repo';
import { INVEST_OP_LABELS, KIND_LABELS, KINDS, type CategoryKind, type Transaction } from '../db/types';
import { cashEffect } from '../lib/calc';
import { defaultDateFor, formatDateBR, monthRange, parseISO } from '../lib/dates';
import { formatBRL } from '../lib/money';
import { normalize } from '../io/parseWorkbook';

/** A lista já vem ordenada por data. */
function byDate(list: Transaction[]) {
  const groups: { date: string; list: Transaction[] }[] = [];
  for (const t of list) {
    const last = groups[groups.length - 1];
    if (last?.date === t.date) last.list.push(t);
    else groups.push({ date: t.date, list: [t] });
  }
  return groups;
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function weekdayDate(iso: string) {
  const { year, month0, day } = parseISO(iso);
  return `${formatDateBR(iso)} · ${WEEKDAYS[new Date(year, month0, day).getDay()]}`;
}

export default function Transactions() {
  const { year, month0 } = usePeriod();
  const [params, setParams] = useSearchParams();
  const [wholeYear, setWholeYear] = useState(false);
  const [search, setSearch] = useState('');
  const kind = (params.get('grupo') ?? '') as CategoryKind | '';
  const categoryId = params.get('categoria') ?? '';

  const [from, to] = wholeYear ? [`${year}-01-01`, `${year}-12-31`] : monthRange(year, month0);
  const transactions = useTransactionsBetween(from, to);
  const categories = useCategories();
  const toast = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [toDelete, setToDelete] = useState<Transaction | null>(null);

  const catById = useMemo(() => new Map((categories ?? []).map((c) => [c.id, c])), [categories]);

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === 'grupo') next.delete('categoria');
    setParams(next, { replace: true });
  };

  const filtered = useMemo(() => {
    const q = normalize(search);
    return (transactions ?? [])
      .filter((t) => {
        const c = catById.get(t.categoryId);
        if (kind && c?.kind !== kind) return false;
        if (categoryId && t.categoryId !== categoryId) return false;
        if (q && !normalize(`${t.description} ${c?.name ?? ''}`).includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
  }, [transactions, catById, kind, categoryId, search]);

  const totals = useMemo(() => {
    let renda = 0;
    let despesas = 0;
    for (const t of filtered) {
      const v = cashEffect(t, catById.get(t.categoryId)?.kind);
      if (v > 0) renda += v;
      else despesas -= v;
    }
    return { renda, despesas };
  }, [filtered, catById]);

  const sections = useMemo(() => {
    const entradas: Transaction[] = [];
    const saidas: Transaction[] = [];
    const semCaixa: Transaction[] = [];
    for (const t of filtered) {
      const v = cashEffect(t, catById.get(t.categoryId)?.kind);
      (v > 0 ? entradas : v < 0 ? saidas : semCaixa).push(t);
    }
    return [
      { key: 'entradas', title: 'Entradas', list: entradas, total: totals.renda, color: 'text-emerald-700' },
      { key: 'saidas', title: 'Saídas', list: saidas, total: totals.despesas, color: 'text-rose-700' },
      { key: 'rendimentos', title: 'Rendimentos (não mexem no caixa)', list: semCaixa, total: semCaixa.reduce((s, t) => s + t.amount, 0), color: 'text-sky-700' },
    ].filter((s) => s.list.length || s.key !== 'rendimentos');
  }, [filtered, catById, totals]);

  const remove = async (t: Transaction) => {
    await deleteTransactions([t.id]);
    toast('Lançamento excluído', { action: { label: 'Desfazer', onClick: () => restoreTransactions([t.id]) } });
  };

  const openNew = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const categoriesForFilter = (categories ?? []).filter((c) => !kind || c.kind === kind);

  return (
    <>
      <PageHeader
        title="Lançamentos"
        actions={
          <>
            {wholeYear ? <YearPicker /> : <MonthPicker />}
            <Button variant="secondary" onClick={() => setWholeYear(!wholeYear)}>
              {wholeYear ? 'Ver mês' : 'Ver ano'}
            </Button>
            <Button className="max-md:hidden" onClick={openNew}>
              <PlusIcon /> Novo
            </Button>
          </>
        }
      />

      <Card className="mb-4 grid gap-3 p-3 sm:grid-cols-3">
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
            <SearchIcon />
          </span>
          <Input className="pl-10" placeholder="Buscar" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select value={kind} onChange={(e) => setFilter('grupo', e.target.value)}>
          <option value="">Todos os grupos</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>{KIND_LABELS[k]}</option>
          ))}
        </Select>
        <Select value={categoryId} onChange={(e) => setFilter('categoria', e.target.value)}>
          <option value="">Todas as categorias</option>
          {categoriesForFilter.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
      </Card>

      <div className="mb-4 grid grid-cols-3 gap-3 text-center">
        <Card className="p-3">
          <p className="text-xs text-slate-500">Entradas</p>
          <p className="tabular text-sm font-semibold text-emerald-700 sm:text-base">{formatBRL(totals.renda)}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-slate-500">Saídas</p>
          <p className="tabular text-sm font-semibold text-rose-700 sm:text-base">{formatBRL(totals.despesas)}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-slate-500">Diferença</p>
          <p className={cx('tabular text-sm font-semibold sm:text-base', totals.renda - totals.despesas < 0 ? 'text-rose-700' : 'text-slate-900')}>
            {formatBRL(totals.renda - totals.despesas)}
          </p>
        </Card>
      </div>

      {!transactions ? (
        <p className="text-slate-500">Carregando…</p>
      ) : !filtered.length ? (
        <EmptyState title="Nenhum lançamento encontrado">
          <Button className="mt-1" onClick={openNew}>
            <PlusIcon /> Adicionar lançamento
          </Button>
        </EmptyState>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {sections.map((s) => (
            <section key={s.key} className={cx(s.key === 'rendimentos' && 'lg:col-span-2')}>
              <div className="mb-1 flex items-baseline justify-between px-1">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {s.title} ({s.list.length})
                </h3>
                <span className={cx('tabular text-sm font-bold', s.color)}>Total {formatBRL(s.total)}</span>
              </div>
              <Card className="divide-y divide-slate-100">
                {!s.list.length && <p className="px-4 py-3 text-sm text-slate-500">Nenhuma {s.title.toLowerCase().replace(/s$/, '')} no período.</p>}
                {(s.key === 'saidas' ? byDate(s.list) : [{ date: '', list: s.list }]).map((g) => (
                <Fragment key={g.date || s.key}>
                {g.date && (
                  <div className="flex items-baseline justify-between bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 sm:px-4">
                    <span>{weekdayDate(g.date)}</span>
                    <span className="tabular text-rose-700">{formatBRL(g.list.reduce((sum, t) => sum + t.amount, 0))}</span>
                  </div>
                )}
                {g.list.map((t) => {
                  const c = catById.get(t.categoryId);
                  const effect = cashEffect(t, c?.kind);
                  const sign = effect < 0 ? '-' : '+';
                  const color = effect < 0 ? 'text-rose-700' : effect > 0 ? 'text-emerald-700' : 'text-sky-700';
                  const group = c ? (c.kind === 'investimento' ? INVEST_OP_LABELS[t.op ?? 'aporte'] : KIND_LABELS[c.kind]) : '';
                  return (
                    <div key={t.id} className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left"
                        onClick={() => {
                          setEditing(t);
                          setFormOpen(true);
                        }}
                      >
                        <p className="truncate text-sm font-medium text-slate-800">
                          {t.paid === 0 && effect < 0 && c?.kind !== 'investimento' && (
                            <span className="mr-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-800">A pagar</span>
                          )}
                          {t.description || c?.name || 'Sem descrição'}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {s.key !== 'saidas' && `${formatDateBR(t.date).slice(0, 5)} · `}
                          {c ? `${c.name} · ${group}` : 'Categoria removida'}
                        </p>
                      </button>
                      <span className={cx('tabular shrink-0 text-sm font-semibold', color)}>
                        {sign}
                        {formatBRL(t.amount)}
                      </span>
                      <div className="flex shrink-0">
                        <IconButton label="Editar" className="max-sm:hidden" onClick={() => { setEditing(t); setFormOpen(true); }}>
                          <EditIcon />
                        </IconButton>
                        <IconButton
                          label="Duplicar"
                          onClick={async () => {
                            await duplicateTransaction(t.id);
                            toast('Lançamento duplicado');
                          }}
                        >
                          <CopyIcon />
                        </IconButton>
                        <IconButton label="Excluir" className="hover:text-rose-600" onClick={() => setToDelete(t)}>
                          <TrashIcon />
                        </IconButton>
                      </div>
                    </div>
                  );
                })}
                </Fragment>
                ))}
              </Card>
            </section>
          ))}
        </div>
      )}

      <button
        type="button"
        aria-label="Novo lançamento"
        onClick={openNew}
        className="fixed bottom-28 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg md:hidden"
      >
        <PlusIcon />
      </button>

      <TransactionForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        defaults={{ categoryId: categoryId || undefined, date: defaultDateFor(year, month0) }}
      />

      <ConfirmDialog
        open={!!toDelete}
        title="Excluir lançamento"
        danger
        confirmLabel="Excluir"
        message={
          toDelete && (
            <>
              Excluir <strong>{toDelete.description || catById.get(toDelete.categoryId)?.name}</strong> de{' '}
              {formatBRL(toDelete.amount)} em {formatDateBR(toDelete.date)}?
            </>
          )
        }
        onConfirm={() => toDelete && remove(toDelete)}
        onClose={() => setToDelete(null)}
      />
    </>
  );
}
