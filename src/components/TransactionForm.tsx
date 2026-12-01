import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useCategories } from '../db/hooks';
import { createTransaction, updateTransaction } from '../db/repo';
import { INVEST_OP_LABELS, KIND_LABELS, KINDS, type CategoryKind, type InvestOp, type Transaction } from '../db/types';
import { todayISO } from '../lib/dates';
import { amountToInput, parseAmount } from '../lib/money';
import { Button, Field, Input, Modal, Select } from './ui';
import { useToast } from './Toast';

const schema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe a data'),
  amount: z.string().refine((v) => {
    const n = parseAmount(v);
    return !Number.isNaN(n) && n > 0;
  }, 'Informe um valor maior que zero'),
  categoryId: z.string().min(1, 'Escolha uma categoria'),
  description: z.string().max(200, 'Máximo de 200 caracteres'),
  repeat: z.string(),
  op: z.enum(['aporte', 'resgate', 'rendimento']),
  paid: z.boolean(),
});

type FormValues = z.infer<typeof schema>;

const REPEAT_OPTIONS = [1, 2, 3, 6, 12, 24];

export function TransactionForm({
  open,
  onClose,
  editing,
  defaults,
  onlyKinds,
  title,
}: {
  open: boolean;
  onClose: () => void;
  editing?: Transaction | null;
  defaults?: { date?: string; categoryId?: string; op?: InvestOp; paid?: boolean };
  /** Restringe as categorias mostradas (ex.: só investimentos). */
  onlyKinds?: CategoryKind[];
  title?: string;
}) {
  const categories = useCategories();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (!open) return;
    reset(
      editing
        ? {
            date: editing.date,
            amount: amountToInput(editing.amount),
            categoryId: editing.categoryId,
            description: editing.description,
            repeat: '1',
            op: editing.op ?? 'aporte',
            paid: editing.paid !== 0,
          }
        : {
            date: defaults?.date ?? todayISO(),
            amount: '',
            categoryId: defaults?.categoryId ?? '',
            description: '',
            repeat: '1',
            op: defaults?.op ?? 'aporte',
            paid: defaults?.paid ?? (defaults?.date ?? todayISO()) <= todayISO(),
          },
    );
  }, [open, editing, defaults?.date, defaults?.categoryId, defaults?.op, defaults?.paid, reset]);

  const selectedId = watch('categoryId');
  const selectedKind = categories?.find((c) => c.id === selectedId)?.kind;
  const isInvestment = selectedKind === 'investimento';
  const isExpense = selectedKind === 'fixa' || selectedKind === 'variavel';
  const repeat = Number(watch('repeat') ?? 1);

  const onSubmit = async (v: FormValues) => {
    const input = {
      date: v.date,
      amount: parseAmount(v.amount),
      categoryId: v.categoryId,
      description: v.description,
      op: isInvestment ? v.op : undefined,
      paid: isExpense ? (v.paid ? 1 : 0) as 0 | 1 : 1 as const,
    };
    if (editing) {
      await updateTransaction(editing.id, input);
      toast('Lançamento atualizado');
    } else {
      const repeat = Number(v.repeat);
      await createTransaction(input, repeat);
      toast(repeat > 1 ? `${repeat} lançamentos criados` : 'Lançamento criado');
    }
    onClose();
  };

  const kinds = onlyKinds ?? KINDS;
  const visible = (categories ?? []).filter(
    (c) => kinds.includes(c.kind) && (!c.archived || c.id === editing?.categoryId),
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title ?? (editing ? 'Editar lançamento' : 'Novo lançamento')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="tx-form" disabled={isSubmitting}>
            Salvar
          </Button>
        </>
      }
    >
      <form id="tx-form" className="space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor (R$)" error={errors.amount?.message}>
            <Input inputMode="decimal" placeholder="0,00" autoFocus {...register('amount')} />
          </Field>
          <Field label="Data" error={errors.date?.message}>
            <Input type="date" {...register('date')} />
          </Field>
        </div>

        <Field label="Categoria" error={errors.categoryId?.message}>
          <Select {...register('categoryId')}>
            <option value="">Selecione…</option>
            {kinds.map((kind) => {
              const list = visible.filter((c) => c.kind === kind);
              if (!list.length) return null;
              return (
                <optgroup key={kind} label={KIND_LABELS[kind]}>
                  {list.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.archived ? ' (arquivada)' : ''}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </Select>
        </Field>

        {isInvestment && (
          <Field
            label="Operação"
            hint="Aporte sai do caixa, resgate volta para o caixa, rendimento só aumenta o valor investido"
          >
            <Select {...register('op')}>
              {(Object.keys(INVEST_OP_LABELS) as InvestOp[]).map((op) => (
                <option key={op} value={op}>{INVEST_OP_LABELS[op]}</option>
              ))}
            </Select>
          </Field>
        )}

        {isExpense && (
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" {...register('paid')} />
            <span>
              Já paga
              <span className="block text-xs text-slate-500">
                Desmarcado, fica em Contas a pagar com vencimento na data acima
                {!editing && repeat > 1 && '. Nas repetições, os meses que ainda não venceram ficam a pagar'}.
              </span>
            </span>
          </label>
        )}

        <Field label="Descrição" error={errors.description?.message}>
          <Input placeholder="Opcional" {...register('description')} />
        </Field>

        {!editing && (
          <Field label="Repetir" hint="Cria o mesmo lançamento nos meses seguintes">
            <Select {...register('repeat')}>
              {REPEAT_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? 'Não repetir' : `Por ${n} meses`}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </form>
    </Modal>
  );
}
