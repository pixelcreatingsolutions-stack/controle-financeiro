export type CategoryKind = 'renda' | 'fixa' | 'variavel' | 'investimento';

export const KIND_LABELS: Record<CategoryKind, string> = {
  renda: 'Renda',
  fixa: 'Despesas fixas',
  variavel: 'Despesas variáveis',
  investimento: 'Investimentos',
};

export const KINDS: CategoryKind[] = ['renda', 'fixa', 'variavel', 'investimento'];
export const EXPENSE_KINDS: CategoryKind[] = ['fixa', 'variavel'];

/** Operação de um lançamento em categoria de investimento. */
export type InvestOp = 'aporte' | 'resgate' | 'rendimento';

export const INVEST_OP_LABELS: Record<InvestOp, string> = {
  aporte: 'Aporte',
  resgate: 'Resgate',
  rendimento: 'Rendimento',
};

/** 0/1 em vez de boolean porque o IndexedDB não indexa booleanos. */
type Flag = 0 | 1;

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  order: number;
  archived: Flag;
  updatedAt: string;
  deleted: Flag;
  dirty: Flag;
}

export interface Transaction {
  id: string;
  categoryId: string;
  /** YYYY-MM-DD */
  date: string;
  description: string;
  /** Sempre positivo; a direção vem do grupo da categoria (e de `op` nos investimentos). */
  amount: number;
  op?: InvestOp;
  /** Só tem efeito em despesas: 0 = conta a pagar (a data é o vencimento), 1 = paga. */
  paid?: Flag;
  updatedAt: string;
  deleted: Flag;
  dirty: Flag;
}

export interface Settings {
  id: 'settings';
  saldoInicial: number;
  /** Valor mínimo que deve sobrar em caixa em qualquer mês (colchão para imprevistos). */
  reservaMinima: number;
  updatedAt: string;
  dirty: Flag;
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'settings',
  saldoInicial: 0,
  reservaMinima: 0,
  updatedAt: new Date(0).toISOString(),
  dirty: 0,
};
