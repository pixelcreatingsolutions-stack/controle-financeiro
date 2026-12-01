import { lazy, Suspense, useState } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { Layout } from './components/Layout';
import { PeriodProvider } from './components/Period';
import { ToastProvider, useToast } from './components/Toast';
import { Button, Field, Input, Modal } from './components/ui';
import Login from './pages/Login';
import { useAutoSync } from './sync/useSync';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Transactions = lazy(() => import('./pages/Transactions'));
const Grid = lazy(() => import('./pages/Grid'));
const Categories = lazy(() => import('./pages/Categories'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const Investments = lazy(() => import('./pages/Investments'));
const Simulator = lazy(() => import('./pages/Simulator'));
const More = lazy(() => import('./pages/More'));
const Bills = lazy(() => import('./pages/Bills'));

function NewPasswordModal() {
  const { recovering, updatePassword } = useAuth();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const save = async () => {
    if (password.length < 6) return setError('Mínimo de 6 caracteres');
    try {
      await updatePassword(password);
      toast('Senha alterada');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modal
      open={recovering}
      onClose={() => {}}
      title="Definir nova senha"
      footer={<Button onClick={save}>Salvar senha</Button>}
    >
      <Field label="Nova senha" error={error}>
        <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
    </Modal>
  );
}

function Shell() {
  const { enabled, loading, userId } = useAuth();
  useAutoSync(userId);

  if (loading) {
    return <div className="flex min-h-dvh items-center justify-center text-slate-500">Carregando…</div>;
  }
  if (enabled && !userId) return <Login />;

  return (
    <PeriodProvider>
      <HashRouter>
        <Suspense fallback={<p className="p-6 text-slate-500">Carregando…</p>}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Dashboard />} />
              <Route path="lancamentos" element={<Transactions />} />
              <Route path="contas" element={<Bills />} />
              <Route path="investimentos" element={<Investments />} />
              <Route path="simulador" element={<Simulator />} />
              <Route path="mais" element={<More />} />
              <Route path="grade" element={<Grid />} />
              <Route path="categorias" element={<Categories />} />
              <Route path="configuracoes" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Suspense>
      </HashRouter>
      <NewPasswordModal />
    </PeriodProvider>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </ToastProvider>
  );
}
