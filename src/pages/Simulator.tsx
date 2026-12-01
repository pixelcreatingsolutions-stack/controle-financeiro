import { useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ProjectionControls } from '../components/ProjectionControls';
import { useToast } from '../components/Toast';
import { Button, Card, Field, Input, PageHeader, Select, cx } from '../components/ui';
import { createTransaction } from '../db/repo';
import { EXPENSE_KINDS, KIND_LABELS, type Category } from '../db/types';
import { toISODate } from '../lib/dates';
import { formatBRL, parseAmount } from '../lib/money';
import { analyzeCapacity, applySchedule, expenseSchedule, type ProjectionMonth } from '../lib/projection';
import { useProjection } from '../lib/useProjection';

const axisMoney = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(v));
type Mode = 'avista' | 'parcelado' | 'mensal';

interface SimForm {
  amountText: string;
  mode: Mode;
  installments: number;
  startOffset: number;
  description: string;
  categoryId: string;
}

const EMPTY_SIM: SimForm = { amountText: '', mode: 'avista', installments: 3, startOffset: 0, description: '', categoryId: '' };

/** Pagamentos do gasto simulado por mês da projeção, ou `null` se o valor não for válido. */
function simSchedule(form: SimForm, horizon: number): number[] | null {
  const amount = parseAmount(form.amountText);
  if (Number.isNaN(amount) || amount <= 0) return null;
  return expenseSchedule(
    {
      amount,
      startOffset: Math.min(form.startOffset, horizon - 1),
      installments: form.mode === 'parcelado' ? form.installments : 1,
      recurring: form.mode === 'mensal',
    },
    horizon,
  );
}

const simSummary = (form: SimForm) => {
  const amount = formatBRL(parseAmount(form.amountText));
  const what = form.description ? ` (${form.description})` : '';
  if (form.mode === 'parcelado') return `${amount} em ${form.installments}x${what}`;
  if (form.mode === 'mensal') return `${amount} por mês${what}`;
  return `${amount} à vista${what}`;
};

function Verdict({ tone, title, children }: { tone: 'ok' | 'warn' | 'bad'; title: string; children?: React.ReactNode }) {
  const styles = {
    ok: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    warn: 'border-amber-200 bg-amber-50 text-amber-900',
    bad: 'border-rose-200 bg-rose-50 text-rose-900',
  }[tone];
  return (
    <div className={cx('rounded-xl border p-4', styles)}>
      <p className="text-base font-semibold">{title}</p>
      {children && <div className="mt-1 text-sm">{children}</div>}
    </div>
  );
}

function ExpenseSimulator({
  months, reserva, categories, form, update, schedule, onRegistered,
}: {
  months: ProjectionMonth[];
  reserva: number;
  categories: Category[];
  form: SimForm;
  update: (patch: Partial<SimForm>) => void;
  schedule: number[] | null;
  onRegistered: () => void;
}) {
  const toast = useToast();
  const { amountText, mode, installments, description, categoryId } = form;
  const startOffset = Math.min(form.startOffset, months.length - 1);

  const amount = parseAmount(amountText);
  const valid = schedule !== null;

  const result = useMemo(() => {
    if (!schedule) return null;
    const base = months.map((m) => m.saldo);
    const after = applySchedule(base, schedule);
    const capBefore = analyzeCapacity(base, reserva);
    const capAfter = analyzeCapacity(after, reserva);
    const minAfter = Math.min(...after);
    return { schedule, after, capBefore, capAfter, minAfter, minIdx: after.indexOf(minAfter) };
  }, [schedule, months, reserva]);

  const expenseCats = categories.filter((c) => EXPENSE_KINDS.includes(c.kind) && !c.archived);

  const register = async () => {
    if (!result || !categoryId) return;
    const day = Math.min(new Date().getDate(), 28);
    let n = 0;
    for (let i = 0; i < result.schedule.length; i++) {
      const v = result.schedule[i];
      if (!v) continue;
      const m = months[i];
      const label = mode === 'parcelado' ? ` (${++n}/${installments})` : '';
      await createTransaction({
        categoryId,
        date: toISODate(m.year, m.month0, day),
        amount: v,
        description: `${description || 'Gasto simulado'}${label}`,
      });
    }
    toast('Gasto lançado');
    onRegistered();
  };

  let verdict: React.ReactNode = null;
  if (result) {
    const { capAfter, capBefore, minAfter, minIdx } = result;
    const alreadyBelow = capBefore.primeiroAbaixoReserva >= 0;
    if (capAfter.primeiroNegativo >= 0 && capAfter.primeiroNegativo !== capBefore.primeiroNegativo) {
      verdict = (
        <Verdict tone="bad" title="Compromete seu saldo">
          O caixa fica negativo em <strong>{months[capAfter.primeiroNegativo].label}</strong>. Menor saldo:{' '}
          <strong>{formatBRL(minAfter)}</strong> em {months[minIdx].label}.
        </Verdict>
      );
    } else if (capAfter.primeiroAbaixoReserva >= 0 && !alreadyBelow) {
      verdict = (
        <Verdict tone="warn" title="Cabe, mas usa a reserva mínima">
          O caixa não fica negativo, mas cai abaixo da reserva de {formatBRL(reserva)} em{' '}
          <strong>{months[capAfter.primeiroAbaixoReserva].label}</strong> (mínimo de {formatBRL(minAfter)}).
        </Verdict>
      );
    } else if (alreadyBelow) {
      verdict = (
        <Verdict tone="bad" title="Seu caixa já fica abaixo da reserva sem este gasto">
          Mesmo sem o gasto, o caixa fica abaixo da reserva em {months[capBefore.primeiroAbaixoReserva].label}. Com o gasto,
          o menor saldo vai para {formatBRL(minAfter)}.
        </Verdict>
      );
    } else {
      verdict = (
        <Verdict tone="ok" title="Cabe no orçamento">
          O menor caixa projetado será de <strong>{formatBRL(minAfter)}</strong> em {months[minIdx].label}, acima da
          reserva mínima.
        </Verdict>
      );
    }
  }

  const chart = months.map((m, i) => ({ label: m.label, Antes: m.saldo, Depois: result?.after[i] ?? m.saldo }));

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <Card className="space-y-4 p-4 lg:col-span-2">
        <Field label="Valor total do gasto (R$)">
          <Input inputMode="decimal" placeholder="0,00" value={amountText} onChange={(e) => update({ amountText: e.target.value })} />
        </Field>
        <Field label="Forma de pagamento">
          <Select value={mode} onChange={(e) => update({ mode: e.target.value as Mode })}>
            <option value="avista">À vista</option>
            <option value="parcelado">Parcelado</option>
            <option value="mensal">Todo mês (assinatura, mensalidade)</option>
          </Select>
        </Field>
        {mode === 'parcelado' && (
          <Field label="Número de parcelas" hint={valid ? `${installments}x de ${formatBRL(amount / installments)}` : undefined}>
            <Input
              type="number"
              min={2}
              max={48}
              value={installments}
              onChange={(e) => update({ installments: Math.max(2, Math.min(48, Number(e.target.value) || 2)) })}
            />
          </Field>
        )}
        {mode === 'mensal' && <p className="-mt-2 text-xs text-slate-500">O valor informado sai todo mês, a partir do mês escolhido.</p>}
        <Field label={mode === 'avista' ? 'Mês do pagamento' : 'Mês do primeiro pagamento'}>
          <Select value={startOffset} onChange={(e) => update({ startOffset: Number(e.target.value) })}>
            {months.map((m, i) => (
              <option key={m.label} value={i}>{m.label}</option>
            ))}
          </Select>
        </Field>

        {result && (
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <p className="text-sm font-medium text-slate-700">Gostou? Lance o gasto:</p>
            <Field label="Descrição">
              <Input value={description} placeholder="Ex.: Geladeira" onChange={(e) => update({ description: e.target.value })} />
            </Field>
            <Field label="Categoria">
              <Select value={categoryId} onChange={(e) => update({ categoryId: e.target.value })}>
                <option value="">Selecione…</option>
                {EXPENSE_KINDS.map((k) => (
                  <optgroup key={k} label={KIND_LABELS[k]}>
                    {expenseCats.filter((c) => c.kind === k).map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            <Button variant="secondary" disabled={!categoryId} onClick={register}>Lançar gasto</Button>
          </div>
        )}
      </Card>

      <div className="space-y-4 lg:col-span-3">
        {verdict ?? (
          <Card className="p-4 text-sm text-slate-500">
            Informe o valor e a forma de pagamento para ver o impacto no seu caixa nos próximos meses.
          </Card>
        )}

        {result && (
          <div className="grid grid-cols-2 gap-3">
            <Card className="p-3">
              <p className="text-xs text-slate-500">Pode investir agora</p>
              <p className="tabular text-sm font-semibold">
                {formatBRL(result.capBefore.livreNoMes[0] ?? 0)} → {formatBRL(result.capAfter.livreNoMes[0] ?? 0)}
              </p>
            </Card>
            <Card className="p-3">
              <p className="text-xs text-slate-500">Gasto extra mensal possível</p>
              <p className="tabular text-sm font-semibold">
                {formatBRL(result.capBefore.mensalConstante)} → {formatBRL(result.capAfter.mensalConstante)}
              </p>
            </Card>
          </div>
        )}

        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Caixa projetado</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{ left: -10, right: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={axisMoney} />
                <Tooltip formatter={(v) => formatBRL(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line dataKey="Antes" stroke="#94a3b8" strokeDasharray="4 4" dot={false} />
                <Line dataKey="Depois" stroke="#e11d48" strokeWidth={2} dot={false} />
                <ReferenceLine y={0} stroke="#475569" />
                {reserva > 0 && <ReferenceLine y={reserva} stroke="#f59e0b" strokeDasharray="3 3" label={{ value: 'Reserva', fontSize: 10, fill: '#b45309' }} />}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {result && (
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2 text-left">Mês</th>
                  <th className="px-3 py-2 text-right">Caixa antes</th>
                  <th className="px-3 py-2 text-right">Pagamento</th>
                  <th className="px-3 py-2 text-right">Caixa depois</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m, i) => (
                  <tr key={m.label} className="border-t border-slate-100">
                    <td className="px-3 py-1.5">{m.label}</td>
                    <td className="tabular px-3 py-1.5 text-right">{formatBRL(m.saldo)}</td>
                    <td className="tabular px-3 py-1.5 text-right">{result.schedule[i] ? formatBRL(result.schedule[i]) : '–'}</td>
                    <td className={cx('tabular px-3 py-1.5 text-right font-medium', result.after[i] < 0 ? 'text-rose-700' : result.after[i] < reserva ? 'text-amber-700' : '')}>
                      {formatBRL(result.after[i])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </div>
  );
}

function SpendingCapacity({
  months, reserva, saldoAbertura, saldoInicial, schedule, summary, onClear, onEdit,
}: {
  months: ProjectionMonth[];
  reserva: number;
  saldoAbertura: number;
  saldoInicial: number;
  schedule: number[] | null;
  summary: string;
  onClear: () => void;
  onEdit: () => void;
}) {
  const base = months.map((m) => m.saldo);
  const saldos = schedule ? applySchedule(base, schedule) : base;
  const cap = analyzeCapacity(saldos, reserva);
  const capBefore = schedule ? analyzeCapacity(base, reserva) : null;
  const first = months[0];
  const paid = (i: number) => schedule?.[i] ?? 0;

  const estimatedIncome = months.some((m) => m.rendaEstimada > 0);

  return (
    <div className="space-y-4">
      <Card className="p-4 text-sm text-slate-700">
        <p>
          Caixa no início de <strong>{first?.label}</strong>: <strong className="tabular">{formatBRL(saldoAbertura)}</strong>
          {' '}= saldo inicial de {formatBRL(saldoInicial)} (Ajustes) + {formatBRL(saldoAbertura - saldoInicial)} de todos os
          lançamentos anteriores (renda − despesas − aportes, de todos os meses e anos).
        </p>
        {estimatedIncome && (
          <p className="mt-2 text-xs text-amber-800">
            Parte da renda é estimada pelos 3 meses anteriores (indicada em laranja na tabela), porque essas categorias não têm
            renda lançada no mês. Se você não vai receber esse valor, desmarque "Estimar meses sem lançamentos" ou lance a
            renda real.
          </p>
        )}
      </Card>

      {schedule && capBefore && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          <p>
            Considerando o gasto simulado de <strong>{summary}</strong>. Sem ele, você poderia gastar{' '}
            {formatBRL(capBefore.livreNoMes[0] ?? 0)} em {first?.label} ou {formatBRL(capBefore.mensalConstante)}/mês.
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onEdit}>Editar</Button>
            <Button variant="secondary" onClick={onClear}>Remover da conta</Button>
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Gasto extra único em {first?.label}</p>
          <p className="tabular mt-1 text-2xl font-bold text-emerald-700">{formatBRL(cap.livreNoMes[0] ?? 0)}</p>
          <p className="mt-1 text-xs text-slate-500">
            Além das despesas já previstas, sem deixar o caixa abaixo de {formatBRL(reserva)} neste mês nem nos seguintes.
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Gasto extra todo mês</p>
          <p className="tabular mt-1 text-2xl font-bold text-emerald-700">{formatBRL(cap.mensalConstante)}/mês</p>
          <p className="mt-1 text-xs text-slate-500">
            Valor que pode ser gasto a mais em todos os {months.length} meses, somado às despesas previstas.
          </p>
        </Card>
      </div>

      {cap.primeiroAbaixoReserva >= 0 && (
        <Verdict tone="bad" title="Não há folga no momento">
          {schedule
            ? `Com o gasto simulado, o caixa fica abaixo da reserva mínima em ${months[cap.primeiroAbaixoReserva].label}.`
            : `Mesmo sem gastos extras, o caixa fica abaixo da reserva mínima em ${months[cap.primeiroAbaixoReserva].label}.`}{' '}
          Reveja as despesas previstas ou a reserva em Ajustes.
        </Verdict>
      )}

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2 text-left">Mês</th>
              <th className="px-3 py-2 text-right">Renda</th>
              <th className="px-3 py-2 text-right">Despesas previstas</th>
              <th className="px-3 py-2 text-right">Pode gastar a mais</th>
              <th className="px-3 py-2 text-right">Limite total do mês</th>
              <th className="px-3 py-2 text-right">Caixa projetado</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m, i) => (
              <tr key={m.label} className="border-t border-slate-100">
                <td className="whitespace-nowrap px-3 py-1.5">
                  {m.label}
                  {(m.rendaEstimada > 0 || m.despesasEstimadas > 0) && <span className="ml-1 text-xs text-slate-400">*</span>}
                </td>
                <td className="tabular px-3 py-1.5 text-right">
                  {formatBRL(m.renda)}
                  {m.rendaEstimada > 0 && <span className="block text-xs text-amber-700">{formatBRL(m.rendaEstimada)} estimado</span>}
                </td>
                <td className="tabular px-3 py-1.5 text-right">
                  {formatBRL(m.despesas + paid(i))}
                  {paid(i) > 0 && <span className="block text-xs text-sky-700">inclui {formatBRL(paid(i))} simulado</span>}
                </td>
                <td className="tabular px-3 py-1.5 text-right font-semibold text-emerald-700">{formatBRL(cap.livreNoMes[i])}</td>
                <td className="tabular px-3 py-1.5 text-right">{formatBRL(m.despesas + paid(i) + cap.livreNoMes[i])}</td>
                <td className={cx('tabular px-3 py-1.5 text-right', saldos[i] < reserva && 'text-rose-700')}>{formatBRL(saldos[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
          "Pode gastar a mais" considera um único gasto extra naquele mês. Os valores não se somam: gastar a mais num mês
          reduz o limite dos seguintes. A mesma folga vale para investir; o que for investido também sai desse valor.
          * Mês com valores estimados.
        </p>
      </Card>
    </div>
  );
}

export default function Simulator() {
  const [tab, setTab] = useState<'gasto' | 'limite'>('gasto');
  const [horizon, setHorizon] = useState(12);
  const [estimate, setEstimate] = useState(true);
  const data = useProjection(horizon, estimate);
  const [sim, setSim] = useState<SimForm>(EMPTY_SIM);
  const update = (patch: Partial<SimForm>) => setSim((s) => ({ ...s, ...patch }));
  const months = data?.projection.months ?? [];
  const schedule = useMemo(() => (months.length ? simSchedule(sim, months.length) : null), [sim, months.length]);

  return (
    <>
      <PageHeader title="Simulador" />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-300 bg-white p-1">
          {([
            ['gasto', 'Simular um gasto'],
            ['limite', 'Quanto posso gastar'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cx(
                'rounded-md px-3 py-1.5 text-sm font-medium',
                tab === id ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <ProjectionControls horizon={horizon} setHorizon={setHorizon} estimate={estimate} setEstimate={setEstimate} />
      </div>

      {!data ? (
        <p className="text-slate-500">Carregando…</p>
      ) : tab === 'gasto' ? (
        <ExpenseSimulator
          months={months}
          reserva={data.reserva}
          categories={data.categories}
          form={sim}
          update={update}
          schedule={schedule}
          onRegistered={() => setSim(EMPTY_SIM)}
        />
      ) : (
        <SpendingCapacity
          months={months}
          reserva={data.reserva}
          saldoAbertura={data.projection.saldoAbertura}
          saldoInicial={data.settings.saldoInicial}
          schedule={schedule}
          summary={simSummary(sim)}
          onClear={() => setSim(EMPTY_SIM)}
          onEdit={() => setTab('gasto')}
        />
      )}
    </>
  );
}
