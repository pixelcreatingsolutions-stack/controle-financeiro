import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useToast } from '../components/Toast';
import {
  ArchiveIcon, Button, Card, DownIcon, EditIcon, EmptyState, Field, IconButton, Input, Modal, PageHeader,
  PlusIcon, Select, TrashIcon, UpIcon, cx,
} from '../components/ui';
import { useCategories } from '../db/hooks';
import {
  countCategoryTransactions, createCategory, deleteCategory, moveCategory, seedDefaultCategories,
  setCategoryArchived, updateCategory,
} from '../db/repo';
import { KIND_LABELS, KINDS, type Category, type CategoryKind } from '../db/types';
import { normalize } from '../io/parseWorkbook';

const schema = z.object({
  name: z.string().trim().min(1, 'Informe o nome').max(80, 'Máximo de 80 caracteres'),
  kind: z.enum(KINDS),
});
type FormValues = z.infer<typeof schema>;

function CategoryForm({
  open,
  onClose,
  editing,
  defaultKind,
  existing,
}: {
  open: boolean;
  onClose: () => void;
  editing: Category | null;
  defaultKind: CategoryKind;
  existing: Category[];
}) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (open) reset(editing ? { name: editing.name, kind: editing.kind } : { name: '', kind: defaultKind });
  }, [open, editing, defaultKind, reset]);

  const onSubmit = async (v: FormValues) => {
    const duplicate = existing.some(
      (c) => c.id !== editing?.id && c.kind === v.kind && normalize(c.name) === normalize(v.name),
    );
    if (duplicate) {
      setError('name', { message: 'Já existe uma categoria com esse nome neste grupo' });
      return;
    }
    if (editing) {
      await updateCategory(editing.id, v);
      toast('Categoria atualizada');
    } else {
      await createCategory(v);
      toast('Categoria criada');
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Editar categoria' : 'Nova categoria'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="cat-form" disabled={isSubmitting}>Salvar</Button>
        </>
      }
    >
      <form id="cat-form" className="space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
        <Field label="Nome" error={errors.name?.message}>
          <Input autoFocus {...register('name')} />
        </Field>
        <Field label="Grupo" error={errors.kind?.message}>
          <Select {...register('kind')}>
            {KINDS.map((k) => (
              <option key={k} value={k}>{KIND_LABELS[k]}</option>
            ))}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}

function DeleteCategoryDialog({
  category,
  categories,
  onClose,
}: {
  category: Category | null;
  categories: Category[];
  onClose: () => void;
}) {
  const toast = useToast();
  const [count, setCount] = useState<number | null>(null);
  const [moveTo, setMoveTo] = useState('');

  useEffect(() => {
    setCount(null);
    setMoveTo('');
    if (category) countCategoryTransactions(category.id).then(setCount);
  }, [category]);

  if (!category) return null;
  const targets = categories.filter((c) => c.id !== category.id && !c.archived);

  const confirm = async () => {
    await deleteCategory(category.id, count ? moveTo : undefined);
    toast('Categoria excluída');
    onClose();
  };

  const archive = async () => {
    await setCategoryArchived(category.id, true);
    toast('Categoria arquivada');
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Excluir categoria"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          {!!count && !category.archived && (
            <Button variant="secondary" onClick={archive}>Arquivar</Button>
          )}
          <Button variant="danger" disabled={count === null || (!!count && !moveTo)} onClick={confirm}>
            Excluir
          </Button>
        </>
      }
    >
      {count === null ? (
        <p className="text-sm text-slate-500">Verificando lançamentos…</p>
      ) : count === 0 ? (
        <p className="text-sm text-slate-600">
          Excluir a categoria <strong>{category.name}</strong>? Ela não possui lançamentos.
        </p>
      ) : (
        <div className="space-y-3 text-sm text-slate-600">
          <p>
            A categoria <strong>{category.name}</strong> possui <strong>{count}</strong> lançamento(s). Para excluí-la,
            escolha para qual categoria eles serão movidos. Se preferir manter o histórico, arquive a categoria: ela
            some dos formulários, mas os valores continuam nos relatórios.
          </p>
          <Field label="Mover lançamentos para">
            <Select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              <option value="">Selecione…</option>
              {KINDS.map((k) => (
                <optgroup key={k} label={KIND_LABELS[k]}>
                  {targets.filter((c) => c.kind === k).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
        </div>
      )}
    </Modal>
  );
}

export default function Categories() {
  const categories = useCategories();
  const toast = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [defaultKind, setDefaultKind] = useState<CategoryKind>('fixa');
  const [toDelete, setToDelete] = useState<Category | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  if (!categories) return <p className="text-slate-500">Carregando…</p>;

  const openNew = (kind: CategoryKind) => {
    setEditing(null);
    setDefaultKind(kind);
    setFormOpen(true);
  };

  const archivedCount = categories.filter((c) => c.archived).length;

  return (
    <>
      <PageHeader
        title="Categorias"
        actions={
          <>
            {archivedCount > 0 && (
              <Button variant="secondary" onClick={() => setShowArchived(!showArchived)}>
                {showArchived ? 'Ocultar arquivadas' : `Ver arquivadas (${archivedCount})`}
              </Button>
            )}
            <Button onClick={() => openNew('fixa')}>
              <PlusIcon /> Nova
            </Button>
          </>
        }
      />

      {!categories.length && (
        <EmptyState title="Nenhuma categoria cadastrada">
          <Button className="mt-1" onClick={() => seedDefaultCategories()}>Criar categorias padrão da planilha</Button>
        </EmptyState>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {KINDS.map((kind) => {
          const all = categories.filter((c) => c.kind === kind);
          const active = all.filter((c) => !c.archived);
          const list = showArchived ? all : active;
          return (
            <Card key={kind}>
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h2 className="font-semibold">
                  {KIND_LABELS[kind]} <span className="text-sm font-normal text-slate-400">({active.length})</span>
                </h2>
                <IconButton label={`Adicionar em ${KIND_LABELS[kind]}`} onClick={() => openNew(kind)}>
                  <PlusIcon />
                </IconButton>
              </div>
              {list.length ? (
                <ul className="divide-y divide-slate-100">
                  {list.map((c) => {
                    const idx = active.findIndex((a) => a.id === c.id);
                    return (
                      <li key={c.id} className={cx('flex items-center gap-1 px-2 py-1.5 sm:px-3', c.archived === 1 && 'opacity-60')}>
                        <span className="min-w-0 flex-1 truncate px-2 text-sm">
                          {c.name}
                          {c.archived ? <span className="ml-2 text-xs text-slate-400">arquivada</span> : null}
                        </span>
                        {!c.archived && (
                          <>
                            <IconButton label="Mover para cima" disabled={idx <= 0} onClick={() => moveCategory(c.id, -1)}>
                              <UpIcon />
                            </IconButton>
                            <IconButton label="Mover para baixo" disabled={idx === active.length - 1} onClick={() => moveCategory(c.id, 1)}>
                              <DownIcon />
                            </IconButton>
                          </>
                        )}
                        <IconButton label="Editar" onClick={() => { setEditing(c); setFormOpen(true); }}>
                          <EditIcon />
                        </IconButton>
                        <IconButton
                          label={c.archived ? 'Restaurar' : 'Arquivar'}
                          onClick={async () => {
                            await setCategoryArchived(c.id, !c.archived);
                            toast(c.archived ? 'Categoria restaurada' : 'Categoria arquivada');
                          }}
                        >
                          <ArchiveIcon />
                        </IconButton>
                        <IconButton label="Excluir" className="hover:text-rose-600" onClick={() => setToDelete(c)}>
                          <TrashIcon />
                        </IconButton>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-4 py-6 text-center text-sm text-slate-400">Nenhuma categoria</p>
              )}
            </Card>
          );
        })}
      </div>

      <CategoryForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        defaultKind={defaultKind}
        existing={categories}
      />
      <DeleteCategoryDialog category={toDelete} categories={categories} onClose={() => setToDelete(null)} />
    </>
  );
}
