import { useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ProjectionControls } from '../components/ProjectionControls';
import { useToast } from '../components/Toast';
import { Button, Card, Field, Input, PageHeader, Select, cx } from '../components/ui';
import { createTransaction, updateSettings } from '../db/repo';
import { round2 } from '../lib/calc';
import { EXPENSE_KINDS, KIND_LABELS, type Category, type Transaction } from '../db/types';
import { monthRange, toISODate } from '../lib/dates';
import { amountToInput, formatBRL, parseAmount } from '../lib/money';
import { analyzeCapacity, applySchedule, expenseSchedule, freeToSpend, type ProjectionMonth } from '../lib/projection';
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
  months, reserva, saldoAbertura, categories, form, update, schedule, onRegistered,
}: {
  months: ProjectionMonth[];
  reserva: number;
  saldoAbertura: number;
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
    const livreMes = (saldos: number[]) => {
      const r = round2(saldos[0] - saldoAbertura);
      if (r < 0) return r;
      return Math.max(0, round2(r - Math.max(0, reserva - saldoAbertura)));
    };
    const minAfter = Math.min(...after);
    return {
      schedule,
      after,
      capBefore,
      capAfter,
      livreBefore: livreMes(base),
      livreAfter: livreMes(after),
      minAfter,
      minIdx: after.indexOf(minAfter),
    };
  }, [schedule, months, reserva, saldoAbertura]);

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
              <p className="text-xs text-slate-500">Livre para gastar em {months[0]?.label}</p>
              <p className="tabular text-sm font-semibold">
                {formatBRL(result.livreBefore)} → {formatBRL(result.livreAfter)}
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

function OpeningBalance({ label, saldoAbertura, saldoInicial }: { label: string; saldoAbertura: number; saldoInicial: number }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const value = parseAmount(text);
  const valid = !Number.isNaN(value);

  const save = async () => {
    if (!valid) return;
    // O saldo inicial absorve a diferença: os lançamentos antigos continuam iguais.
    await updateSettings({ saldoInicial: round2(saldoInicial + value - saldoAbertura) });
    setEditing(false);
    toast(`Saldo ajustado: ${label} começa com ${formatBRL(value)}`);
  };

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 border-sky-200 bg-sky-50 p-4 text-sm text-sky-950">
      {!editing ? (
        <>
          <p>
            Pelos seus lançamentos, você começou <strong>{label}</strong> com{' '}
            <strong className="tabular">{formatBRL(saldoAbertura)}</strong> em conta. Está certo?
          </p>
          <Button variant="secondary" onClick={() => { setText(amountToInput(saldoAbertura)); setEditing(true); }}>
            Não, corrigir
          </Button>
        </>
      ) : (
        <form className="flex w-full flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div className="min-w-60 flex-1">
            <Field label={`Quanto você tinha em conta de verdade no início de ${label}? (R$)`}>
              <Input inputMode="decimal" autoFocus value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </div>
          <Button type="submit" disabled={!valid}>Salvar</Button>
          <Button variant="secondary" onClick={() => setEditing(false)}>Cancelar</Button>
          <p className="w-full text-xs text-sky-800">
            O app ajusta o saldo inicial em Ajustes para bater com esse valor. Seus lançamentos não mudam.
          </p>
        </form>
      )}
    </Card>
  );
}

function SpendingCapacity({
  months, reserva, saldoAbertura, saldoInicial, schedule, summary, onClear, onEdit, categories, transactions,
}: {
  months: ProjectionMonth[];
  reserva: number;
  saldoAbertura: number;
  saldoInicial: number;
  schedule: number[] | null;
  summary: string;
  onClear: () => void;
  onEdit: () => void;
  categories: Category[];
  transactions: Transaction[];
}) {
  const base = months.map((m) => m.saldo);
  const saldos = schedule ? applySchedule(base, schedule) : base;
  const cap = analyzeCapacity(saldos, reserva);
  const free = freeToSpend(saldos, saldoAbertura, reserva);
  const first = months[0];
  const paid = (i: number) => schedule?.[i] ?? 0;

  const estimatedIncome = months.some((m) => m.rendaEstimada > 0);
  const hasInvest = months.some((m) => m.aportes !== 0);
  const opening = (i: number) => (i === 0 ? saldoAbertura : saldos[i - 1]);
  const saidas = (i: number) => months[i].despesas + paid(i) + months[i].aportes;
  const resultado = (i: number) => saldos[i] - opening(i);
  const expenseIds = useMemo(
    () => new Set(categories.filter((c) => EXPENSE_KINDS.includes(c.kind)).map((c) => c.id)),
    [categories],
  );
  // Contas a pagar ainda não saíram da conta: o "Termina com" já descontou; a carteira devolve esse valor.
  const aPagarAte = (i: number) => {
    const [, fim] = monthRange(months[i].year, months[i].month0);
    return round2(
      transactions.reduce((s, t) => {
        if (t.paid !== 0 || t.date > fim || !expenseIds.has(t.categoryId)) return s;
        return s + t.amount;
      }, 0),
    );
  };
  const aPagarNoMes = (i: number) => {
    const [ini, fim] = monthRange(months[i].year, months[i].month0);
    return round2(
      transactions.reduce((s, t) => {
        if (t.paid !== 0 || t.date < ini || t.date > fim || !expenseIds.has(t.categoryId)) return s;
        return s + t.amount;
      }, 0),
    );
  };
  const carteira = (i: number) => round2(saldos[i] + aPagarAte(i));
  // Livre no mês = sobra real (resultado), só descontando o que falta para a reserva mínima.
  const livreDoMes = (i: number) => {
    const r = round2(resultado(i));
    if (r < 0) return r;
    return Math.max(0, round2(r - free.completarReserva[i]));
  };
  // Livre acumulado = livre que sobra depois de reservar o que os meses seguintes (negativos) vão precisar.
  const livreParaAcumular = (i: number) => {
    const r = round2(resultado(i));
    if (r < 0) return r;
    return free.livreNoMes[i];
  };
  const reservadoNoMes = (i: number) => {
    if (resultado(i) <= 0) return 0;
    return Math.max(0, round2(livreDoMes(i) - free.livreNoMes[i]));
  };
  const livreAcumulado = months.map((_, i) =>
    round2(months.slice(0, i + 1).reduce((s, __, j) => s + livreParaAcumular(j), 0)),
  );
  const totalResultado = round2(saldos.length ? saldos[saldos.length - 1] - saldoAbertura : 0);
  const totalLivreMes = round2(months.reduce((s, _, i) => s + livreDoMes(i), 0));
  const totalFree = livreAcumulado[livreAcumulado.length - 1] ?? 0;
  const totalReservado = round2(months.reduce((s, _, i) => s + reservadoNoMes(i), 0));
  const m0 = first;
  const livreAgora = livreDoMes(0);
  const livreAntesSim = schedule
    ? (() => {
        const r = round2(base[0] - saldoAbertura);
        if (r < 0) return r;
        return Math.max(0, round2(r - Math.max(0, reserva - saldoAbertura)));
      })()
    : null;

  const Step = ({ label, value, sign, strong, hint }: { label: string; value: number; sign?: '+' | '−' | '='; strong?: boolean; hint?: string }) => (
    <div className={cx('flex items-baseline justify-between gap-3 py-1', strong && 'border-t border-slate-200 pt-2 font-semibold')}>
      <span className="text-slate-600">
        {sign && <span className="mr-1.5 inline-block w-3 text-center font-bold text-slate-400">{sign}</span>}
        {label}
        {hint && <span className="block pl-[1.125rem] text-xs font-normal text-slate-400">{hint}</span>}
      </span>
      <span className={cx('tabular shrink-0', value < 0 && 'text-rose-700')}>{formatBRL(value)}</span>
    </div>
  );

  return (
    <div className="space-y-4">
      {m0 && <OpeningBalance label={m0.label} saldoAbertura={saldoAbertura} saldoInicial={saldoInicial} />}

      {m0 && (
        <Card className="grid gap-4 p-4 md:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Livre para gastar em {m0.label}</p>
            <p className={cx('tabular mt-1 text-3xl font-bold', livreAgora < 0 ? 'text-rose-700' : 'text-emerald-700')}>
              {formatBRL(livreAgora)}
            </p>
            <p className="mt-2 text-sm text-slate-600">
              O que sobra da renda do mês depois das despesas previstas
              {reserva > 0 ? `, já deixando a reserva mínima de ${formatBRL(reserva)}` : ''}.
            </p>
            {resultado(0) < 0 && (
              <p className="mt-3 rounded-lg bg-rose-50 p-2 text-xs text-rose-900">
                Em {m0.label} você gasta {formatBRL(-resultado(0))} a mais do que ganha, então o livre fica negativo. Essa
                diferença sai do dinheiro que já estava em conta.
              </p>
            )}
            {totalFree > 0 && (
              <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900">
                Livre acumulado no período: <strong className="tabular">{formatBRL(totalFree)}</strong>
                {totalReservado > 0 && (
                  <> (já reservando <strong className="tabular">{formatBRL(totalReservado)}</strong> para meses no negativo)</>
                )}
                .
              </p>
            )}
            {totalFree < 0 && (
              <p className="mt-3 rounded-lg bg-rose-50 p-2 text-sm text-rose-900">
                Nos {months.length} meses o livre acumulado fecha em <strong className="tabular">{formatBRL(totalFree)}</strong>: os meses no negativo consomem mais do que a sobra livre.
              </p>
            )}
            {reservadoNoMes(0) > 0 && (
              <p className="mt-3 text-xs text-amber-800">
                Em {m0.label}, de {formatBRL(livreAgora)} de sobra, {formatBRL(reservadoNoMes(0))} ficam reservados para cobrir
                meses seguintes no negativo. O livre acumulado considera isso: {formatBRL(livreAcumulado[0] ?? 0)}.
              </p>
            )}
            {(cap.livreNoMes[0] ?? 0) > Math.max(0, livreAgora) && reserva > 0 && (
              <p className="mt-3 text-xs text-slate-500">
                Usando também o dinheiro guardado, daria para gastar até {formatBRL(cap.livreNoMes[0])} em {m0.label} sem a conta
                ficar abaixo da reserva mínima, mas isso diminui o que você tem guardado.
              </p>
            )}
          </div>

          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Como chegamos nesse valor</p>
            <Step sign="+" label="Renda prevista" value={m0.renda} hint={m0.rendaEstimada > 0 ? `${formatBRL(m0.rendaEstimada)} é estimativa` : undefined} />
            <Step sign="−" label="Despesas previstas" value={m0.despesas + paid(0)} hint={paid(0) > 0 ? `inclui ${formatBRL(paid(0))} do gasto simulado` : undefined} />
            {m0.aportes !== 0 && <Step sign="−" label="Investimentos (aportes − resgates)" value={m0.aportes} />}
            <Step sign="=" label="Sobra do mês" value={resultado(0)} strong />
            {free.completarReserva[0] > 0 && resultado(0) > 0 && (
              <Step sign="−" label="Completar a reserva mínima" value={free.completarReserva[0]} hint={`Reserva de ${formatBRL(reserva)} em Ajustes`} />
            )}
            <Step sign="=" label="Livre para gastar" value={livreAgora} strong />
            <p className="mt-2 text-xs text-slate-400">
              Dinheiro em conta no início de {m0.label}: {formatBRL(saldoAbertura)} (saldo inicial de {formatBRL(saldoInicial)} +
              tudo que entrou e saiu antes).
            </p>
          </div>
        </Card>
      )}

      {schedule && livreAntesSim != null && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          <p>
            Considerando o gasto simulado de <strong>{summary}</strong>. Sem ele, ficariam livres{' '}
            {formatBRL(livreAntesSim)} em {first?.label}.
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onEdit}>Editar</Button>
            <Button variant="secondary" onClick={onClear}>Remover da conta</Button>
          </div>
        </div>
      )}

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
              <th className="px-3 py-2 text-right">Começa com</th>
              <th className="px-3 py-2 text-right">Entra</th>
              <th className="px-3 py-2 text-right">Sai</th>
              <th className="px-3 py-2 text-right">Resultado do mês</th>
              <th className="px-3 py-2 text-right">Termina com</th>
              <th className="bg-sky-50 px-3 py-2 text-right text-sky-800">Carteira</th>
              <th className="bg-emerald-50 px-3 py-2 text-right text-emerald-800">Livre no mês</th>
              <th className="bg-emerald-50/50 px-3 py-2 text-right text-emerald-800">Livre acumulado</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m, i) => (
              <tr key={m.label} className="border-t border-slate-100">
                <td className="whitespace-nowrap px-3 py-1.5 font-medium">{m.label}</td>
                <td className="tabular px-3 py-1.5 text-right text-slate-500">{formatBRL(opening(i))}</td>
                <td className="tabular px-3 py-1.5 text-right text-emerald-700">
                  {formatBRL(m.renda)}
                  {m.rendaEstimada > 0 && <span className="block text-xs text-amber-700">{formatBRL(m.rendaEstimada)} estimado</span>}
                </td>
                <td className="tabular px-3 py-1.5 text-right text-rose-700">
                  {formatBRL(saidas(i))}
                  {paid(i) > 0 && <span className="block text-xs text-sky-700">{formatBRL(paid(i))} simulado</span>}
                  {hasInvest && m.aportes !== 0 && <span className="block text-xs text-slate-500">{formatBRL(m.aportes)} investido</span>}
                </td>
                <td className={cx('tabular px-3 py-1.5 text-right font-medium', resultado(i) < 0 ? 'text-rose-700' : 'text-emerald-700')}>
                  {resultado(i) > 0 ? '+' : ''}
                  {formatBRL(resultado(i))}
                </td>
                <td className={cx('tabular px-3 py-1.5 text-right font-semibold', saldos[i] < reserva ? 'text-rose-700' : 'text-slate-900')}>
                  {formatBRL(saldos[i])}
                </td>
                <td className={cx('tabular bg-sky-50/60 px-3 py-1.5 text-right font-semibold', carteira(i) < 0 ? 'text-rose-700' : 'text-sky-900')}>
                  {formatBRL(carteira(i))}
                  {aPagarNoMes(i) > 0 && (
                    <span className="block text-xs font-medium text-amber-700">{formatBRL(aPagarNoMes(i))} a pagar no mês</span>
                  )}
                </td>
                <td
                  className={cx(
                    'tabular bg-emerald-50/60 px-3 py-1.5 text-right font-bold',
                    livreDoMes(i) < 0 ? 'text-rose-700' : 'text-emerald-700',
                  )}
                >
                  {formatBRL(livreDoMes(i))}
                </td>
                <td
                  className={cx(
                    'tabular bg-emerald-50/30 px-3 py-1.5 text-right font-semibold',
                    livreAcumulado[i] < 0 ? 'text-rose-700' : 'text-emerald-800',
                  )}
                >
                  {formatBRL(livreAcumulado[i])}
                  {reservadoNoMes(i) > 0 && (
                    <span className="block text-xs font-medium text-amber-700">
                      reserva {formatBRL(reservadoNoMes(i))}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 font-semibold">
              <td className="px-3 py-2" colSpan={4}>Total em {months.length} meses</td>
              <td className={cx('tabular px-3 py-2 text-right', totalResultado < 0 ? 'text-rose-700' : 'text-emerald-700')}>
                {formatBRL(totalResultado)}
              </td>
              <td />
              <td className="bg-sky-50" />
              <td
                className={cx(
                  'tabular bg-emerald-50 px-3 py-2 text-right',
                  totalLivreMes < 0 ? 'text-rose-700' : 'text-emerald-700',
                )}
              >
                {formatBRL(totalLivreMes)}
              </td>
              <td
                className={cx(
                  'tabular bg-emerald-50/50 px-3 py-2 text-right',
                  totalFree < 0 ? 'text-rose-700' : 'text-emerald-800',
                )}
              >
                {formatBRL(totalFree)}
                {totalReservado > 0 && (
                  <span className="block text-xs font-medium text-amber-700">reserva {formatBRL(totalReservado)}</span>
                )}
              </td>
            </tr>
          </tfoot>
        </table>
        <div className="space-y-1 border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
          <p>
            <strong>Começa com</strong> + <strong>Entra</strong> − <strong>Sai</strong> = <strong>Termina com</strong> (saldo
            contábil no fim do mês). O <strong>resultado do mês</strong> é só Entra − Sai.
          </p>
          <p>
            <strong>Carteira</strong> é o dinheiro que de fato está na conta: o saldo do mês mais todas as despesas ainda
            não pagas até aquele mês. A linha “a pagar no mês” mostra só o total em aberto daquele mês.
          </p>
          <p>
            <strong>Livre no mês</strong> é a sobra real do mês (renda − despesas
            {reserva > 0 ? `, menos o que falta para a reserva de ${formatBRL(reserva)}` : ''}).{' '}
            <strong>Livre acumulado</strong> soma só o que sobra depois de reservar o necessário para os meses seguintes que
            fecham no negativo; a linha “reserva” mostra quanto da sobra daquele mês ficou guardado para isso.
          </p>
          {estimatedIncome && (
            <p className="text-amber-800">
              Renda "estimado": o mês não tem renda lançada e o app repetiu a dos meses anteriores. Se não vai receber, lance a renda
              real ou desmarque "Estimar meses sem lançamentos".
            </p>
          )}
        </div>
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
          saldoAbertura={data.projection.saldoAbertura}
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
          categories={data.categories}
          transactions={data.transactions}
        />
      )}
    </>
  );
}
