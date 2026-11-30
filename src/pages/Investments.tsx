import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ProjectionControls } from '../components/ProjectionControls';
import { TransactionForm } from '../components/TransactionForm';
import { useToast } from '../components/Toast';
import { Button, Card, ConfirmDialog, EmptyState, IconButton, PageHeader, PlusIcon, TrashIcon, cx } from '../components/ui';
import { createCategory, deleteTransactions, restoreTransactions } from '../db/repo';
import { INVEST_OP_LABELS, type InvestOp, type Transaction } from '../db/types';
import { investedEffect, round2 } from '../lib/calc';
import { formatDateBR, todayISO } from '../lib/dates';
import { formatBRL } from '../lib/money';
import { useProjection } from '../lib/useProjection';

const axisMoney = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(v));

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={cx('tabular mt-1 text-lg font-bold sm:text-2xl', tone ?? 'text-slate-900')}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Card>
  );
}

export default function Investments() {
  const [horizon, setHorizon] = useState(12);
  const [estimate, setEstimate] = useState(true);
  const data = useProjection(horizon, estimate);
  const toast = useToast();
  const [form, setForm] = useState<{ op: InvestOp; categoryId?: string; editing?: Transaction } | null>(null);
  const [toDelete, setToDelete] = useState<Transaction | null>(null);

  const portfolio = useMemo(() => {
    if (!data) return undefined;
    const invCats = data.categories.filter((c) => c.kind === 'investimento');
    const ids = new Set(invCats.map((c) => c.id));
    const today = todayISO();
    const byCat = new Map<string, number>();
    const movements: Transaction[] = [];
    for (const t of data.transactions) {
      if (!ids.has(t.categoryId)) continue;
      movements.push(t);
      if (t.date <= today) byCat.set(t.categoryId, (byCat.get(t.categoryId) ?? 0) + investedEffect(t, 'investimento'));
    }
    movements.sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
    const total = round2([...byCat.values()].reduce((a, b) => a + b, 0));
    return { invCats, byCat, movements, total };
  }, [data]);

  if (!data || !portfolio) return <p className="text-slate-500">Carregando…</p>;

  const { projection, capacity, reserva } = data;
  const months = projection.months;
  let acumulado = 0;
  const rows = months.map((m, i) => {
    acumulado = round2(acumulado + capacity.planoAportes[i]);
    return {
      ...m,
      aporte: capacity.planoAportes[i],
      caixaApos: round2(m.saldo - acumulado),
      estimado: m.rendaEstimada > 0 || m.despesasEstimadas > 0,
    };
  });
  const catName = new Map(portfolio.invCats.map((c) => [c.id, c.name]));

  const remove = async (t: Transaction) => {
    await deleteTransactions([t.id]);
    toast('Movimentação excluída', { action: { label: 'Desfazer', onClick: () => restoreTransactions([t.id]) } });
  };

  const openForm = async (op: InvestOp, categoryId?: string) => {
    if (!portfolio.invCats.length) {
      const id = await createCategory({ name: 'Reserva de emergência', kind: 'investimento' });
      setForm({ op, categoryId: id });
      return;
    }
    setForm({ op, categoryId });
  };

  return (
    <>
      <PageHeader
        title="Investimentos"
        actions={
          <>
            <Button onClick={() => openForm('aporte')}>
              <PlusIcon /> Aporte
            </Button>
            <Button variant="secondary" onClick={() => openForm('resgate')}>Resgate</Button>
            <Button variant="secondary" onClick={() => openForm('rendimento')}>Rendimento</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total investido" value={formatBRL(portfolio.total)} hint="Até hoje" />
        <Stat
          label="Pode investir agora"
          value={formatBRL(capacity.livreNoMes[0] ?? 0)}
          tone="text-emerald-700"
          hint={`Sem faltar dinheiro nos próximos ${horizon} meses`}
        />
        <Stat
          label="Aporte mensal possível"
          value={`${formatBRL(capacity.mensalConstante)}/mês`}
          tone="text-emerald-700"
          hint="Mesmo valor todo mês"
        />
        <Stat label="Reserva mínima" value={formatBRL(reserva)} hint="Fica sempre em caixa" />
      </div>

      {reserva === 0 && (
        <Card className="mt-3 border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Você ainda não definiu uma reserva mínima. Sem ela, as sugestões podem deixar o caixa zerado em algum mês.{' '}
          <Link to="/configuracoes" className="font-semibold underline">Definir em Ajustes</Link>
        </Card>
      )}
      {capacity.primeiroAbaixoReserva >= 0 && (
        <Card className="mt-3 border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
          Atenção: mesmo sem novos aportes, o caixa fica abaixo da reserva mínima em{' '}
          <strong>{months[capacity.primeiroAbaixoReserva].label}</strong>
          {capacity.primeiroNegativo >= 0 && <> e negativo em <strong>{months[capacity.primeiroNegativo].label}</strong></>}.
          Antes de investir, revise despesas ou considere um resgate.
        </Card>
      )}

      <Card className="mt-4 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Plano de aportes sugerido</h2>
            <p className="text-sm text-slate-500">
              Quanto investir em cada mês para nunca faltar dinheiro nos meses seguintes. O plano guarda o que vai ser
              preciso mais à frente.
            </p>
          </div>
          <ProjectionControls horizon={horizon} setHorizon={setHorizon} estimate={estimate} setEstimate={setEstimate} />
        </div>

        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ left: -10, right: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={axisMoney} />
              <Tooltip formatter={(v) => formatBRL(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="aporte" name="Aporte sugerido" fill="#10b981" radius={[4, 4, 0, 0]} />
              <Line dataKey="saldo" name="Caixa sem aportes" stroke="#94a3b8" strokeDasharray="4 4" dot={false} />
              <Line dataKey="caixaApos" name="Caixa após aportes" stroke="#0ea5e9" strokeWidth={2} dot={false} />
              {reserva > 0 && <ReferenceLine y={reserva} stroke="#f59e0b" strokeDasharray="3 3" label={{ value: 'Reserva', fontSize: 10, fill: '#b45309' }} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 text-left">Mês</th>
                <th className="px-3 py-2 text-right">Renda</th>
                <th className="px-3 py-2 text-right">Despesas</th>
                <th className="px-3 py-2 text-right">Caixa sem aportes</th>
                <th className="px-3 py-2 text-right">Aporte sugerido</th>
                <th className="px-3 py-2 text-right">Caixa após</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-3 py-1.5 capitalize">
                    {r.label}
                    {r.estimado && <span className="ml-1 text-xs text-slate-400" title="Inclui valores estimados">*</span>}
                  </td>
                  <td className="tabular px-3 py-1.5 text-right">{formatBRL(r.renda)}</td>
                  <td className="tabular px-3 py-1.5 text-right">{formatBRL(r.despesas)}</td>
                  <td className={cx('tabular px-3 py-1.5 text-right', r.saldo < reserva && 'text-rose-700')}>{formatBRL(r.saldo)}</td>
                  <td className="tabular px-3 py-1.5 text-right font-semibold text-emerald-700">{r.aporte ? formatBRL(r.aporte) : '–'}</td>
                  <td className={cx('tabular px-3 py-1.5 text-right', r.caixaApos < reserva && 'text-rose-700')}>{formatBRL(r.caixaApos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-slate-500">
            * Mês com valores estimados a partir dos 3 meses anteriores. Para mais precisão, lance a renda e as despesas
            futuras (use "Repetir" no lançamento).
          </p>
        </div>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Carteira</h2>
          {portfolio.invCats.length ? (
            <ul className="divide-y divide-slate-100">
              {portfolio.invCats.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span>
                  <span className="tabular text-sm font-semibold">{formatBRL(round2(portfolio.byCat.get(c.id) ?? 0))}</span>
                  <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openForm('aporte', c.id)}>
                    Aportar
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-6 text-center text-sm text-slate-500">
              Nenhum investimento cadastrado. Crie categorias no grupo Investimentos em{' '}
              <Link to="/categorias" className="text-emerald-700 underline">Categorias</Link>.
            </p>
          )}
        </Card>

        <Card>
          <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Movimentações</h2>
          {portfolio.movements.length ? (
            <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
              {portfolio.movements.map((t) => {
                const op = t.op ?? 'aporte';
                return (
                  <li key={t.id} className="flex items-center gap-3 px-4 py-2">
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setForm({ op, editing: t })}>
                      <p className="truncate text-sm font-medium">{INVEST_OP_LABELS[op]} · {catName.get(t.categoryId)}</p>
                      <p className="truncate text-xs text-slate-500">{formatDateBR(t.date)}{t.description ? ` · ${t.description}` : ''}</p>
                    </button>
                    <span className={cx('tabular text-sm font-semibold', op === 'resgate' ? 'text-rose-700' : 'text-emerald-700')}>
                      {op === 'resgate' ? '-' : '+'}{formatBRL(t.amount)}
                    </span>
                    <IconButton label="Excluir" className="hover:text-rose-600" onClick={() => setToDelete(t)}>
                      <TrashIcon />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="p-4">
              <EmptyState title="Nenhuma movimentação">Registre seu primeiro aporte.</EmptyState>
            </div>
          )}
        </Card>
      </div>

      <TransactionForm
        open={!!form}
        onClose={() => setForm(null)}
        editing={form?.editing}
        defaults={{ op: form?.op, categoryId: form?.categoryId }}
        onlyKinds={['investimento']}
        title={form?.editing ? 'Editar movimentação' : form ? `Novo ${INVEST_OP_LABELS[form.op].toLowerCase()}` : undefined}
      />
      <ConfirmDialog
        open={!!toDelete}
        title="Excluir movimentação"
        danger
        confirmLabel="Excluir"
        message={toDelete && <>Excluir {INVEST_OP_LABELS[toDelete.op ?? 'aporte'].toLowerCase()} de {formatBRL(toDelete.amount)} em {formatDateBR(toDelete.date)}?</>}
        onConfirm={() => toDelete && remove(toDelete)}
        onClose={() => setToDelete(null)}
      />
    </>
  );
}
