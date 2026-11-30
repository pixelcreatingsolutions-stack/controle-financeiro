import { createContext, useContext, useState, type ReactNode } from 'react';
import { MONTHS } from '../lib/dates';
import { IconButton, LeftIcon, RightIcon } from './ui';

interface Period {
  year: number;
  month0: number;
  setYear: (y: number) => void;
  setMonth: (year: number, month0: number) => void;
  shiftMonth: (delta: number) => void;
}

const PeriodContext = createContext<Period | null>(null);

export function PeriodProvider({ children }: { children: ReactNode }) {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month0, setMonth0] = useState(today.getMonth());

  const value: Period = {
    year,
    month0,
    setYear,
    setMonth: (y, m) => {
      setYear(y);
      setMonth0(m);
    },
    shiftMonth: (delta) => {
      const total = year * 12 + month0 + delta;
      setYear(Math.floor(total / 12));
      setMonth0(((total % 12) + 12) % 12);
    },
  };
  return <PeriodContext.Provider value={value}>{children}</PeriodContext.Provider>;
}

export function usePeriod() {
  const ctx = useContext(PeriodContext);
  if (!ctx) throw new Error('usePeriod fora do PeriodProvider');
  return ctx;
}

export function MonthPicker() {
  const { year, month0, shiftMonth } = usePeriod();
  return (
    <div className="flex items-center rounded-lg border border-slate-300 bg-white">
      <IconButton label="Mês anterior" onClick={() => shiftMonth(-1)}>
        <LeftIcon />
      </IconButton>
      <span className="min-w-36 text-center text-sm font-medium capitalize">
        {MONTHS[month0]} {year}
      </span>
      <IconButton label="Próximo mês" onClick={() => shiftMonth(1)}>
        <RightIcon />
      </IconButton>
    </div>
  );
}

export function YearPicker() {
  const { year, setYear } = usePeriod();
  return (
    <div className="flex items-center rounded-lg border border-slate-300 bg-white">
      <IconButton label="Ano anterior" onClick={() => setYear(year - 1)}>
        <LeftIcon />
      </IconButton>
      <span className="min-w-16 text-center text-sm font-medium">{year}</span>
      <IconButton label="Próximo ano" onClick={() => setYear(year + 1)}>
        <RightIcon />
      </IconButton>
    </div>
  );
}
