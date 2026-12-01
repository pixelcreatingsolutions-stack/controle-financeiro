import { useMemo, useState } from 'react';
import { MonthPicker, usePeriod } from '../components/Period';
import { TransactionForm } from '../components/TransactionForm';
import { useToast } from '../components/Toast';
import { Button, Card, EmptyState, PageHeader, PlusIcon, cx } from '../components/ui';
import { useAllTransactions, useCategories } from '../db/hooks';
import { setTransactionsPaid } from '../db/repo';
import { EXPENSE_KINDS, KIND_LABELS, type Category, type Transaction } from '../db/types';
import { defaultDateFor, formatDateBR, MONTHS, monthRange, todayISO } from '../lib/dates';
import { formatBRL } from '../lib/money';

const total = (list: Transaction[]) => list.reduce((s, t) => s + t.amount, 0);

function daysUntil(date: string, today: string) {
  return Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
}

function dueLabel(t: Transaction, today: string) {
  if (t.paid !== 0) return `Vencimento ${formatDateBR(t.date)}`;
  const d = daysUntil(t.date, today);
  if (d < 0) return `Venceu há ${-d} dia${d === -1 ? '' : 's'} (${formatDateBR(t.date)})`;
  if (d === 0) return 'Vence hoje';
  if (d === 1) return 'Vence amanhã';
  return `Vence em ${formatDateBR(t.date)}`;
}

function BillList({
  title, list, catById, today, tone, onToggle, onEdit, empty,
}: {
  title: string;
  list: Transaction[];
  catById: Map<string, Category>;
  today: string;
  tone: 'late' | 'open' | 'paid';
  onToggle: (t: Transaction) => void;
  onEdit: (t: Transaction) => void;
  empty?: string;
}) {
  if (!list.length && !empty) return null;
  return (
    <section>
      <div className="mb-1 flex items-baseline justify-between px-1">
        <h2 className={cx('text-xs font-semibold uppercase tracking-wide', tone === 'late' ? 'text-rose-700' : 'text-slate-500')}>
          {title} ({list.length})
        </h2>
        <span className="tabular text-xs font-semibold text-slate-600">{formatBRL(total(list))}</span>
      </div>
      <Card className="divide-y divide-slate-100">
        {!list.length && <p className="px-4 py-3 text-sm text-slate-500">{empty}</p>}
        {list.map((t) => {
          const c = catById.get(t.categoryId);
          const soon = tone === 'open' && daysUntil(t.date, today) <= 3;
          return (
            <div key={t.id} className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onEdit(t)}>
                <p className={cx('truncate text-sm font-medium', tone === 'paid' ? 'text-slate-500 line-through decoration-slate-300' : 'text-slate-800')}>
                  {t.description || c?.name || 'Sem descrição'}
                </p>
                <p className={cx('truncate text-xs', tone === 'late' ? 'text-rose-700' : soon ? 'text-amber-700' : 'text-slate-500')}>
                  {dueLabel(t, today)}
                  {c && ` · ${c.name} (${KIND_LABELS[c.kind].replace('Despesas ', '')})`}
                </p>
              </button>
              <span className="tabular shrink-0 text-sm font-semibold text-slate-800">{formatBRL(t.amount)}</span>
              <Button variant={tone === 'paid' ? 'secondary' : 'primary'} className="shrink-0" onClick={() => onToggle(t)}>
                {tone === 'paid' ? 'Desfazer' : 'Pagar'}
              </Button>
            </div>
          );
        })}
      </Card>
    </section>
  );
}

export default function Bills() {
  const { year, month0 } = usePeriod();
  const all = useAllTransactions();
  const categories = useCategories();
  const toast = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const today = todayISO();
  const [from, to] = monthRange(year, month0);

  const catById = useMemo(() => new Map((categories ?? []).map((c) => [c.id, c])), [categories]);

  const { late, open, paid } = useMemo(() => {
    const bills = (all ?? []).filter((t) => {
      const kind = catById.get(t.categoryId)?.kind;
      return kind && EXPENSE_KINDS.includes(kind);
    });
    const byDate = (a: Transaction, b: Transaction) => a.date.localeCompare(b.date) || b.amount - a.amount;
    return {
      late: bills.filter((t) => t.paid === 0 && t.date < today).sort(byDate),
      open: bills.filter((t) => t.paid === 0 && t.date >= today && t.date >= from && t.date <= to).sort(byDate),
      paid: bills.filter((t) => t.paid !== 0 && t.date >= from && t.date <= to).sort(byDate),
    };
  }, [all, catById, today, from, to]);

  const toggle = async (t: Transaction) => {
    const next = t.paid === 0 ? 1 : 0;
    await setTransactionsPaid([t.id], next);
    toast(next ? 'Conta marcada como paga' : 'Conta voltou para a pagar', {
      action: { label: 'Desfazer', onClick: () => setTransactionsPaid([t.id], t.paid === 0 ? 0 : 1) },
    });
  };

  const edit = (t: Transaction) => {
    setEditing(t);
    setFormOpen(true);
  };

  const monthName = `${MONTHS[month0].toLowerCase()} de ${year}`;
  const loading = !all || !categories;

  return (
    <>
      <PageHeader
        title="Contas"
        actions={
          <>
            <MonthPicker />
            <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
              <PlusIcon /> Nova conta
            </Button>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-3 gap-3 text-center">
        <Card className={cx('p-3', late.length > 0 && 'border-rose-200 bg-rose-50')}>
          <p className="text-xs text-slate-500">Atrasadas</p>
          <p className={cx('tabular text-sm font-semibold sm:text-base', late.length ? 'text-rose-700' : 'text-slate-900')}>{formatBRL(total(late))}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-slate-500">A pagar no mês</p>
          <p className="tabular text-sm font-semibold text-amber-700 sm:text-base">{formatBRL(total(open))}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-slate-500">Pagas no mês</p>
          <p className="tabular text-sm font-semibold text-emerald-700 sm:text-base">{formatBRL(total(paid))}</p>
        </Card>
      </div>

      {loading ? (
        <p className="text-slate-500">Carregando…</p>
      ) : !late.length && !open.length && !paid.length ? (
        <EmptyState title={`Nenhuma conta em ${monthName}`}>
          <p>Lance uma despesa com "Já paga" desmarcado para ela aparecer aqui até ser paga.</p>
          <Button className="mt-3" onClick={() => { setEditing(null); setFormOpen(true); }}>
            <PlusIcon /> Nova conta
          </Button>
        </EmptyState>
      ) : (
        <div className="space-y-5">
          <BillList title="Atrasadas" list={late} catById={catById} today={today} tone="late" onToggle={toggle} onEdit={edit} />
          <BillList
            title={`A pagar em ${monthName}`}
            list={open}
            catById={catById}
            today={today}
            tone="open"
            onToggle={toggle}
            onEdit={edit}
            empty="Nenhuma conta pendente neste mês."
          />
          <BillList
            title={`Pagas em ${monthName}`}
            list={paid}
            catById={catById}
            today={today}
            tone="paid"
            onToggle={toggle}
            onEdit={edit}
            empty="Nenhuma conta paga neste mês."
          />
        </div>
      )}

      <TransactionForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        onlyKinds={EXPENSE_KINDS}
        title={editing ? 'Editar conta' : 'Nova conta'}
        defaults={{ date: defaultDateFor(year, month0), paid: false }}
      />
    </>
  );
}
