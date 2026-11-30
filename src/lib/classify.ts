import type { CategoryKind } from '../db/types';

const normalize = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Fixa: compromisso recorrente com valor previsível (contas, mensalidades, parcelas).
 * Variável: depende do consumo ou de escolhas do mês.
 */
const KNOWN: Record<string, 'fixa' | 'variavel'> = {
  'agua': 'fixa',
  'internet': 'fixa',
  'iptv': 'fixa',
  'dizimo': 'fixa',
  'academia de esportes': 'fixa',
  'ctrl play': 'fixa',
  'faculdade': 'fixa',
  'telefone celular': 'fixa',
  'emprestimo': 'fixa',
  'carro': 'fixa',
  'ipva/licenciamento': 'fixa',
  'bradesco': 'fixa',
  'itau': 'fixa',
  'mesada': 'fixa',
  'combustivel': 'variavel',
  'revisoes do automovel': 'variavel',
  'conducao': 'variavel',
  'cartao bom': 'variavel',
  'cartao passai': 'variavel',
  'medicamentos': 'variavel',
  'ferias': 'variavel',
  'fim de semana': 'variavel',
  'cuidados pessoais / salao de beleza': 'variavel',
  'alimentacao / supermercado': 'variavel',
  'outros': 'variavel',
};

const VARIABLE = /cart[aã]o|combust|gasolina|revis|manuten|condu|uber|transporte|medic|remed|farm|feria|viage|fim de semana|lazer|cuidado|salao|beleza|aliment|mercado|restaur|lanche|delivery|roupa|presente|outros/;
const FIXED = /aluguel|condom|internet|telefone|celular|plano|seguro|faculdade|escola|curso|academia|emprest|financ|parcela|consorcio|ipva|iptu|licenciamento|assinatura|streaming|agua|luz|energia|gas encanado|dizimo|mesada|pensao/;

export function classifyExpense(name: string, fallback: 'fixa' | 'variavel'): 'fixa' | 'variavel' {
  const key = normalize(name);
  if (KNOWN[key]) return KNOWN[key];
  if (FIXED.test(key)) return 'fixa';
  if (VARIABLE.test(key)) return 'variavel';
  return fallback;
}

/** Converte o grupo antigo "Custos extras" e reclassifica despesas conhecidas. */
export function migrateKind(name: string, kind: string): CategoryKind {
  if (kind === 'extra') return classifyExpense(name, 'variavel');
  if (kind === 'fixa' || kind === 'variavel') return classifyExpense(name, kind);
  return kind as CategoryKind;
}
