import { Fragment } from 'react';
import { useNavigate } from 'react-router-dom';
import { YearPicker, usePeriod } from '../components/Period';
import { Card, PageHeader, cx } from '../components/ui';
import { EXPENSE_KINDS, KIND_LABELS, KINDS, type Category, type CategoryKind } from '../db/types';
import { sum } from '../lib/calc';
import { MONTHS_SHORT } from '../lib/dates';
import { formatNumber } from '../lib/money';
import { useYearSummary } from '../lib/useYearSummary';

const TOTAL_LABEL: Record<CategoryKind, string> = {
  renda: 'Acumulado de rendimentos',
  fixa: 'Total das despesas fixas',
  variavel: 'Total de despesas variáveis',
  investimento: 'Aportes - resgates',
};

function Cell({ value, onClick, strong, signed }: { value: number; onClick?: () => void; strong?: boolean; signed?: boolean }) {
  const text = value ? formatNumber(value) : '–';
  const color = signed && value < 0 ? 'text-rose-700' : value ? '' : 'text-slate-300';
  return (
    <td className={cx('tabular whitespace-nowrap px-3 py-1.5 text-right', strong && 'font-semibold', color)}>
      {onClick ? (
        <button type="button" onClick={onClick} className="rounded px-1 hover:bg-emerald-50 hover:text-emerald-800">
          {text}
        </button>
      ) : (
        text
      )}
    </td>
  );
}

function Row({
  label,
  values,
  strong,
  signed,
  onCell,
  tone,
}: {
  label: string;
  values: number[];
  strong?: boolean;
  signed?: boolean;
  onCell?: (month0: number) => void;
  tone?: string;
}) {
  return (
    <tr className={cx('border-t border-slate-100', tone)}>
      <th
        scope="row"
        className={cx(
          'sticky left-0 z-10 max-w-44 truncate whitespace-nowrap px-3 py-1.5 text-left font-normal sm:max-w-64',
          tone ?? 'bg-white',
          strong && 'font-semibold',
        )}
        title={label}
      >
        {label}
      </th>
      {values.map((v, i) => (
        <Cell key={i} value={v} strong={strong} signed={signed} onClick={onCell && v ? () => onCell(i) : undefined} />
      ))}
      <Cell value={sum(values)} strong signed={signed} />
    </tr>
  );
}

export default function Grid() {
  const { year, setMonth } = usePeriod();
  const { summary, categories, settings } = useYearSummary(year);
  const navigate = useNavigate();

  if (!summary || !categories || !settings) return <p className="text-slate-500">Carregando…</p>;

  const openCell = (c: Category, month0: number) => {
    setMonth(year, month0);
    navigate(`/lancamentos?categoria=${c.id}`);
  };

  const head = (
    <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
      <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2 text-left">Categoria</th>
      {MONTHS_SHORT.map((m) => (
        <th key={m} className="px-3 py-2 text-right">{m}</th>
      ))}
      <th className="px-3 py-2 text-right">Total</th>
    </tr>
  );

  return (
    <>
      <PageHeader title="Grade anual" actions={<YearPicker />} />
      <p className="mb-3 text-sm text-slate-500">
        Valores somados a partir dos lançamentos. Toque em um valor para ver os lançamentos daquele mês.
      </p>

      <div className="space-y-4">
        {KINDS.map((kind) => {
          const rows = categories.filter(
            (c) => c.kind === kind && (!c.archived || sum(summary.byCategory[c.id] ?? []) !== 0),
          );
          return (
            <Card key={kind} className="overflow-hidden">
              <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">{KIND_LABELS[kind]}</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>{head}</thead>
                  <tbody>
                    {rows.map((c) => (
                      <Row
                        key={c.id}
                        label={c.name}
                        values={summary.byCategory[c.id] ?? Array(12).fill(0)}
                        onCell={(m) => openCell(c, m)}
                      />
                    ))}
                    <Row label={TOTAL_LABEL[kind]} values={summary.byKind[kind]} strong signed tone="bg-slate-50" />
                  </tbody>
                </table>
              </div>
            </Card>
          );
        })}

        <Card className="overflow-hidden">
          <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Saldo</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>{head}</thead>
              <tbody>
                <Row label="Renda total" values={summary.renda} />
                {EXPENSE_KINDS.map((k) => (
                  <Fragment key={k}>
                    <Row label={KIND_LABELS[k]} values={summary.byKind[k]} />
                  </Fragment>
                ))}
                <Row label="Total de despesas em geral" values={summary.despesas} strong />
                <Row label="Investido no mês (líquido)" values={summary.aportesLiquidos} signed />
                <Row label="Resultado do mês" values={summary.resultado} signed />
                <tr className="border-t border-slate-200 bg-emerald-50">
                  <th scope="row" className="sticky left-0 z-10 bg-emerald-50 px-3 py-1.5 text-left font-semibold">
                    Saldo em caixa
                  </th>
                  {summary.saldo.map((v, i) => (
                    <Cell key={i} value={v} strong signed />
                  ))}
                  <td />
                </tr>
                <tr className="border-t border-slate-100">
                  <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-1.5 text-left font-normal">
                    Total investido
                  </th>
                  {summary.investido.map((v, i) => (
                    <Cell key={i} value={v} signed />
                  ))}
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          {summary.saldoAbertura !== 0 && (
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
              Saldo de abertura de {year}: {formatNumber(summary.saldoAbertura)} (saldo inicial + anos anteriores).
            </p>
          )}
        </Card>
      </div>
    </>
  );
}
