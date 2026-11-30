import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';
import { Button, Card, ConfirmDialog, Field, Input, Modal, PageHeader } from '../components/ui';
import { usePendingCount, useSettings } from '../db/hooks';
import { clearLocalData, updateSettings } from '../db/repo';
import { KIND_LABELS } from '../db/types';
import { exportBackup, importBackup } from '../io/backup';
import { importParsedRows, readXlsx, type XlsxPreview } from '../io/importXlsx';
import { amountToInput, formatBRL, parseAmount } from '../lib/money';
import { useProjection } from '../lib/useProjection';
import { syncNow } from '../sync/sync';
import { useOnline, useSyncState } from '../sync/useSync';

const amountField = z.string().refine((v) => {
  const n = parseAmount(v || '0');
  return !Number.isNaN(n) && n >= 0;
}, 'Valor inválido');

const settingsSchema = z.object({
  reservaMinima: amountField,
  saldoInicial: z.string().refine((v) => !Number.isNaN(parseAmount(v || '0')), 'Valor inválido'),
});
type SettingsValues = z.infer<typeof settingsSchema>;

function ParametersCard() {
  const settings = useSettings();
  const proj = useProjection();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<SettingsValues>({ resolver: zodResolver(settingsSchema) });

  useEffect(() => {
    if (settings)
      reset({
        reservaMinima: amountToInput(settings.reservaMinima),
        saldoInicial: amountToInput(settings.saldoInicial),
      });
  }, [settings, reset]);

  const onSubmit = async (v: SettingsValues) => {
    await updateSettings({
      reservaMinima: parseAmount(v.reservaMinima || '0'),
      saldoInicial: parseAmount(v.saldoInicial || '0'),
    });
    toast('Configurações salvas');
  };

  const media = proj?.projection.mediaDespesas ?? 0;

  return (
    <Card className="p-4">
      <h2 className="mb-1 font-semibold">Parâmetros</h2>
      <p className="mb-4 text-sm text-slate-500">
        A reserva mínima é o valor que deve sobrar em caixa em todos os meses. Investimentos e simulações nunca usam
        esse dinheiro.
      </p>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="space-y-2">
          <Field label="Reserva mínima em caixa (R$)" error={errors.reservaMinima?.message}>
            <Input inputMode="decimal" {...register('reservaMinima')} />
          </Field>
          {media > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
              <span>Despesa média: {formatBRL(media)}/mês. Usar</span>
              {[1, 3, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
                  onClick={() => setValue('reservaMinima', amountToInput(Math.ceil(media * n)), { shouldDirty: true })}
                >
                  {n} {n === 1 ? 'mês' : 'meses'}
                </button>
              ))}
            </div>
          )}
        </div>
        <Field label="Saldo inicial (R$)" error={errors.saldoInicial?.message} hint="Dinheiro em caixa antes do primeiro lançamento">
          <Input inputMode="decimal" {...register('saldoInicial')} />
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={!isDirty || isSubmitting}>Salvar parâmetros</Button>
        </div>
      </form>
    </Card>
  );
}

function ImportCard() {
  const toast = useToast();
  const xlsxInput = useRef<HTMLInputElement>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<XlsxPreview | null>(null);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);

  const onXlsx = async (file?: File) => {
    if (!file) return;
    try {
      const p = await readXlsx(file);
      if (!p.rows.length) throw new Error('Nenhuma categoria encontrada na planilha.');
      setPreview(p);
      if (p.guessedYear) setYear(String(p.guessedYear));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Não foi possível ler a planilha', { kind: 'error' });
    } finally {
      if (xlsxInput.current) xlsxInput.current.value = '';
    }
  };

  const doImport = async () => {
    if (!preview) return;
    const y = Number(year);
    if (!Number.isInteger(y) || y < 1900 || y > 2200) {
      toast('Ano inválido', { kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      const r = await importParsedRows(preview.rows, y, replace);
      toast(`${r.transactionsCreated} lançamentos e ${r.categoriesCreated} categorias importados`);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const onBackup = async (file?: File) => {
    if (!file) return;
    try {
      const r = await importBackup(file);
      toast(`Backup restaurado: ${r.transactions} lançamentos, ${r.categories} categorias`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Backup inválido', { kind: 'error' });
    } finally {
      if (backupInput.current) backupInput.current.value = '';
    }
  };

  const valuesCount = preview?.rows.reduce((n, r) => n + r.values.filter(Boolean).length, 0) ?? 0;

  return (
    <Card className="p-4">
      <h2 className="mb-1 font-semibold">Importar e exportar</h2>
      <p className="mb-4 text-sm text-slate-500">
        Importe a planilha Gastos.xlsx (abas Renda e Despesas). Cada valor mensal vira um lançamento no dia 1º do mês.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => xlsxInput.current?.click()}>Importar planilha (.xlsx)</Button>
        <Button variant="secondary" onClick={() => exportBackup()}>Exportar backup (.json)</Button>
        <Button variant="secondary" onClick={() => backupInput.current?.click()}>Restaurar backup</Button>
      </div>
      <input ref={xlsxInput} type="file" accept=".xlsx,.xls" hidden onChange={(e) => onXlsx(e.target.files?.[0])} />
      <input ref={backupInput} type="file" accept=".json,application/json" hidden onChange={(e) => onBackup(e.target.files?.[0])} />

      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        title="Importar planilha"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPreview(null)}>Cancelar</Button>
            <Button onClick={doImport} disabled={busy}>{busy ? 'Importando…' : 'Importar'}</Button>
          </>
        }
      >
        {preview && (
          <div className="space-y-4 text-sm">
            <p className="text-slate-600">
              Encontradas <strong>{preview.rows.length}</strong> categorias e <strong>{valuesCount}</strong> valores mensais.
            </p>
            <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              {preview.rows.map((r, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="truncate">{r.name}</span>
                  <span className="shrink-0 text-slate-400">{KIND_LABELS[r.kind]}</span>
                </li>
              ))}
            </ul>
            <Field label="Ano dos valores">
              <Input inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} />
            </Field>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
              <span className="text-slate-600">Substituir os lançamentos já existentes neste ano (evita duplicar ao importar de novo)</span>
            </label>
          </div>
        )}
      </Modal>
    </Card>
  );
}

function AccountCard() {
  const { enabled, email, userId, signOut } = useAuth();
  const online = useOnline();
  const { status, lastSyncAt, error } = useSyncState();
  const pending = usePendingCount() ?? 0;
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const toast = useToast();

  if (!enabled) {
    return (
      <Card className="p-4">
        <h2 className="mb-1 font-semibold">Modo local</h2>
        <p className="mb-4 text-sm text-slate-500">
          Os dados ficam apenas neste aparelho. Para sincronizar entre aparelhos, configure o Supabase (veja o README).
          Faça backups com frequência.
        </p>
        <Button variant="danger" onClick={() => setConfirmClear(true)}>Apagar todos os dados</Button>
        <ConfirmDialog
          open={confirmClear}
          title="Apagar todos os dados"
          danger
          confirmLabel="Apagar"
          message="Todos os lançamentos, categorias e configurações deste aparelho serão apagados. Esta ação não pode ser desfeita."
          onConfirm={async () => {
            await clearLocalData();
            toast('Dados apagados');
          }}
          onClose={() => setConfirmClear(false)}
        />
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <h2 className="mb-1 font-semibold">Conta e sincronização</h2>
      <dl className="mb-4 grid gap-1 text-sm">
        <div className="flex gap-2"><dt className="text-slate-500">Conta:</dt><dd className="font-medium">{email}</dd></div>
        <div className="flex gap-2">
          <dt className="text-slate-500">Status:</dt>
          <dd>{!online ? 'Offline' : status === 'syncing' ? 'Sincronizando…' : status === 'error' ? `Erro: ${error}` : 'Conectado'}</dd>
        </div>
        <div className="flex gap-2"><dt className="text-slate-500">Alterações pendentes:</dt><dd>{pending}</dd></div>
        <div className="flex gap-2">
          <dt className="text-slate-500">Última sincronização:</dt>
          <dd>{lastSyncAt ? new Date(lastSyncAt).toLocaleString('pt-BR') : 'nunca'}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={!online || !userId} onClick={() => userId && syncNow(userId)}>
          Sincronizar agora
        </Button>
        <Button variant="danger" onClick={() => setConfirmLogout(true)}>Sair</Button>
      </div>
      <ConfirmDialog
        open={confirmLogout}
        title="Sair da conta"
        danger
        confirmLabel="Sair"
        message={
          pending
            ? `Existem ${pending} alteração(ões) que ainda não foram enviadas para a nuvem e serão perdidas. Conecte-se à internet e sincronize antes de sair.`
            : 'Os dados deste aparelho serão removidos. Eles continuam salvos na nuvem e voltam quando você entrar novamente.'
        }
        onConfirm={() => signOut()}
        onClose={() => setConfirmLogout(false)}
      />
    </Card>
  );
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Ajustes" />
      <div className="space-y-4">
        <AccountCard />
        <ParametersCard />
        <ImportCard />
        <Card className="p-4 text-sm text-slate-500">
          <h2 className="mb-1 font-semibold text-slate-800">Instalar o aplicativo</h2>
          No celular, abra o menu do navegador e escolha <strong>Adicionar à tela inicial</strong> (ou{' '}
          <strong>Instalar app</strong>). No computador, use o ícone de instalação na barra de endereço. Depois de
          instalado, o app abre mesmo sem internet.
        </Card>
      </div>
    </>
  );
}
