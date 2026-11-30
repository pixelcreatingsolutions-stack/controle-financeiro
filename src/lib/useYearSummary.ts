import { useMemo } from 'react';
import { useCategories, useSettings, useTransactionsBefore, useTransactionsBetween } from '../db/hooks';
import { summarizeYear } from './calc';

export function useYearSummary(year: number) {
  const categories = useCategories();
  const settings = useSettings();
  const ofYear = useTransactionsBetween(`${year}-01-01`, `${year}-12-31`);
  const before = useTransactionsBefore(`${year}-01-01`);

  const summary = useMemo(() => {
    if (!categories || !settings || !ofYear || !before) return undefined;
    return summarizeYear({
      year,
      categories,
      transactionsOfYear: ofYear,
      transactionsBefore: before,
      saldoInicial: settings.saldoInicial,
    });
  }, [year, categories, settings, ofYear, before]);

  return { summary, categories, settings, transactions: ofYear };
}
