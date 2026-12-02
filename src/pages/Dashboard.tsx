import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../auth/AuthProvider';
import { MonthPicker, usePeriod } from '../components/Period';
import { useOnline, useSyncState } from '../sync/useSync';
import { TransactionForm } from '../components/TransactionForm';
import { Button, Card, EmptyState, PageHeader, PlusIcon, cx } from '../components/ui';
import { seedDefaultCategories } from '../db/repo';
import { useAllTransactions } from '../db/hooks';
import { EXPENSE_KINDS, KIND_LABELS, type Category } from '../db/types';
import { sum } from '../lib/calc';
import { addDays, defaultDateFor, MONTHS_SHORT, todayISO } from '../lib/dates';
import { formatBRL } from '../lib/money';
import { useYearSummary } from '../lib/useYearSummary';
import { useProjection } from '../lib/useProjection';

function Stat({ label, value, tone, hint }: { label: string; value: number; tone?: 'pos' | 'neg' | 'auto'; hint?: string }) {
  const color =
    tone === 'pos' ? 'text-emerald-700' : tone === 'neg' ? 'text-rose-700' : tone === 'auto' ? (value < 0 ? 'text-rose-700' : 'text-emerald-700') : 'text-slate-900';
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={cx('tabular mt-1 text-lg font-bold sm:text-2xl', color)}>{formatBRL(value)}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Card>
  );
}

function BillsAlert({ categories }: { categories: Category[] }) {
  const all = useAllTransactions();
  if (!all) return null;
  const expenseIds = new Set(categories.filter((c) => EXPENSE_KINDS.includes(c.kind)).map((c) => c.id));
  const today = todayISO();
  const week = addDays(today, 7);
  const pending = all.filter((t) => t.paid === 0 && expenseIds.has(t.categoryId));
  const late = pending.filter((t) => t.date < today);
  const soon = pending.filter((t) => t.date >= today && t.date <= week);
  if (!late.length && !soon.length) return null;
  const total = (l: typeof all) => formatBRL(l.reduce((s, t) => s + t.amount, 0));
  return (
    <Link
      to="/contas"
      className={cx(
        'mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm',
        late.length ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-amber-200 bg-amber-50 text-amber-900',
      )}
    >
      <span>
        {late.length > 0 && <><strong>{late.length} conta(s) atrasada(s)</strong> ({total(late)}){soon.length > 0 && ' · '}</>}
        {soon.length > 0 && <><strong>{soon.length} vencendo em 7 dias</strong> ({total(soon)})</>}
      </span>
      <span className="font-medium underline">Ver contas</span>
    </Link>
  );
}

export default function Dashboard() {
  const { year, month0 } = usePeriod();
  const { summary, categories, settings } = useYearSummary(year);
  const [formOpen, setFormOpen] = useState(false);
  const { userId } = useAuth();
  const online = useOnline();
  const { lastSyncAt } = useSyncState();
  const proj = useProjection();

  if (!summary || !categories || !settings) return <p className="text-slate-500">Carregando…</p>;

  // Num aparelho novo, espera o primeiro download para não criar categorias duplicadas.
  if (!categories.length && userId && online && !lastSyncAt) {
    return <p className="text-slate-500">Baixando seus dados…</p>;
  }

  if (!categories.length) {
    return (
      <>
        <PageHeader title="Painel" />
        <EmptyState title="Comece configurando suas categorias">
          <p>Crie as categorias da sua planilha ou importe o arquivo Gastos.xlsx com os valores.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button onClick={() => seedDefaultCategories()}>Criar categorias padrão</Button>
            <Link to="/configuracoes">
              <Button variant="secondary">Importar planilha</Button>
            </Link>
          </div>
        </EmptyState>
      </>
    );
  }

  const m = month0;
  const livreAgora = proj?.capacity.livreNoMes[0] ?? 0;
  const chartData = MONTHS_SHORT.map((label, i) => ({
    label,
    Renda: summary.renda[i],
    Despesas: summary.despesas[i],
    Saldo: summary.saldo[i],
  }));

  const topExpenses = categories
    .filter((c) => EXPENSE_KINDS.includes(c.kind))
    .map((c) => ({ c, v: summary.byCategory[c.id]?.[m] ?? 0 }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v)
    .slice(0, 6);
  const maxExpense = topExpenses[0]?.v ?? 1;

  return (
    <>
      <PageHeader
        title="Painel"
        actions={
          <>
            <MonthPicker />
            <Button className="max-md:hidden" onClick={() => setFormOpen(true)}>
              <PlusIcon /> Lançamento
            </Button>
          </>
        }
      />

      <BillsAlert categories={categories} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Renda do mês" value={summary.renda[m]} tone="pos" />
        <Stat label="Despesas do mês" value={summary.despesas[m]} tone="neg" />
        <Stat label="Resultado do mês" value={summary.resultado[m]} tone="auto" />
        <Stat
          label="Sobra acumulada no ano"
          value={sum(summary.resultado.slice(0, m + 1))}
          tone="auto"
          hint={m === 0 ? `Em ${MONTHS_SHORT[0]}/${year}` : `De ${MONTHS_SHORT[0]} a ${MONTHS_SHORT[m]}/${year}`}
        />
        <Stat label="Saldo em caixa" value={summary.saldo[m]} tone="auto" hint="Acumulado no fim do mês" />
        <Stat label="Total investido" value={summary.investido[m]} hint="Aportes - resgates + rendimentos" />
        <Link to="/investimentos" className="block">
          <Stat
            label="Pode investir agora"
            value={livreAgora}
            tone="pos"
            hint="Sem faltar dinheiro nos próximos 12 meses"
          />
        </Link>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-2">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-semibold">Renda x despesas em {year}</h2>
            <span className="text-xs text-slate-500">
              Ano: {formatBRL(sum(summary.renda))} / {formatBRL(sum(summary.despesas))}
            </span>
          </div>
          <div className="h-64 sm:h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ left: -10, right: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                <Tooltip formatter={(v) => formatBRL(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Renda" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Despesas" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                <Line dataKey="Saldo" stroke="#0ea5e9" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Despesas por grupo</h2>
          <ul className="space-y-2 text-sm">
            {EXPENSE_KINDS.map((k) => (
              <li key={k} className="flex justify-between">
                <span className="text-slate-600">{KIND_LABELS[k]}</span>
                <span className="tabular font-medium">{formatBRL(summary.byKind[k][m])}</span>
              </li>
            ))}
            <li className="flex justify-between border-t border-slate-100 pt-2">
              <span className="text-slate-600">Investido no mês (líquido)</span>
              <span className="tabular font-medium">{formatBRL(summary.aportesLiquidos[m])}</span>
            </li>
          </ul>

          <h2 className="mb-3 mt-6 font-semibold">Maiores despesas do mês</h2>
          {topExpenses.length ? (
            <ul className="space-y-3">
              {topExpenses.map(({ c, v }) => (
                <li key={c.id}>
                  <div className="flex justify-between text-sm">
                    <span className="truncate text-slate-700">{c.name}</span>
                    <span className="tabular font-medium">{formatBRL(v)}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                    <div className="h-1.5 rounded-full bg-rose-400" style={{ width: `${(v / maxExpense) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Nenhuma despesa neste mês.</p>
          )}
        </Card>
      </div>

      <button
        type="button"
        aria-label="Novo lançamento"
        onClick={() => setFormOpen(true)}
        className="fixed bottom-28 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg md:hidden"
      >
        <PlusIcon />
      </button>

      <TransactionForm open={formOpen} onClose={() => setFormOpen(false)} defaults={{ date: defaultDateFor(year, month0) }} />
    </>
  );
}
