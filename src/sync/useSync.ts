import { useEffect, useSyncExternalStore } from 'react';
import { localChanges } from '../db/db';
import { syncNow, syncStore } from './sync';

export function useSyncState() {
  return useSyncExternalStore(syncStore.subscribe, syncStore.get);
}

const INTERVAL_MS = 60_000;
const DEBOUNCE_MS = 1_500;

/** Sincroniza ao abrir, ao voltar a internet, ao voltar para a aba, após alterações locais e periodicamente. */
export function useAutoSync(userId: string | null) {
  useEffect(() => {
    if (!userId) return;
    const run = () => void syncNow(userId);
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const onLocalChange = () => {
      clearTimeout(debounce);
      debounce = setTimeout(run, DEBOUNCE_MS);
    };
    const onVisible = () => document.visibilityState === 'visible' && run();

    run();
    const interval = setInterval(run, INTERVAL_MS);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', onVisible);
    localChanges.addEventListener('change', onLocalChange);
    return () => {
      clearInterval(interval);
      clearTimeout(debounce);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVisible);
      localChanges.removeEventListener('change', onLocalChange);
    };
  }, [userId]);
}

export function useOnline() {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener('online', cb);
      window.addEventListener('offline', cb);
      return () => {
        window.removeEventListener('online', cb);
        window.removeEventListener('offline', cb);
      };
    },
    () => navigator.onLine,
  );
}
