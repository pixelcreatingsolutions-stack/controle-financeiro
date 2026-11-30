import { useMemo } from 'react';
import { useAllTransactions, useCategories, useSettings } from '../db/hooks';
import { analyzeCapacity, buildProjection } from './projection';

/** Projeção do caixa a partir do mês atual (data real, não o mês selecionado na tela). */
export function useProjection(horizon = 12, estimate = true) {
  const categories = useCategories();
  const transactions = useAllTransactions();
  const settings = useSettings();

  return useMemo(() => {
    if (!categories || !transactions || !settings) return undefined;
    const today = new Date();
    const projection = buildProjection({
      categories,
      transactions,
      saldoInicial: settings.saldoInicial,
      start: { year: today.getFullYear(), month0: today.getMonth() },
      horizon,
      estimate,
    });
    const reserva = settings.reservaMinima;
    const capacity = analyzeCapacity(projection.months.map((m) => m.saldo), reserva);
    return { projection, capacity, reserva, categories, transactions, settings };
  }, [categories, transactions, settings, horizon, estimate]);
}
