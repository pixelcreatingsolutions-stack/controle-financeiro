import { Component, type ReactNode } from 'react';

async function resetCache() {
  const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
  await Promise.all(regs.map((r) => r.unregister()));
  const keys = (await window.caches?.keys()) ?? [];
  await Promise.all(keys.map((k) => caches.delete(k)));
  location.reload();
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="mx-auto max-w-md p-6 text-center">
        <h1 className="text-lg font-semibold">Algo deu errado ao abrir o app</h1>
        <p className="mt-2 text-sm text-slate-600">Seus dados continuam salvos neste aparelho.</p>
        <pre className="mt-4 overflow-auto rounded bg-slate-100 p-3 text-left text-xs text-red-700">{error.message}</pre>
        <div className="mt-4 flex justify-center gap-2">
          <button className="rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white" onClick={() => location.reload()}>
            Recarregar
          </button>
          <button className="rounded-lg border px-4 py-2 text-sm" onClick={resetCache}>
            Limpar cache e recarregar
          </button>
        </div>
      </div>
    );
  }
}
