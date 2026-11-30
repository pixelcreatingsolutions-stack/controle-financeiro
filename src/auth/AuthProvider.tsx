import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { clearLocalData } from '../db/repo';
import { resetSyncCursors } from '../sync/sync';

interface AuthContextValue {
  /** Sem Supabase configurado o app funciona sem login. */
  enabled: boolean;
  loading: boolean;
  session: Session | null;
  userId: string | null;
  email: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ needsConfirmation: boolean }>;
  resetPassword: (email: string) => Promise<void>;
  /** Verdadeiro após abrir o link de redefinição de senha. */
  recovering: boolean;
  updatePassword: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const OWNER_KEY = 'owner';

/** Os dados locais pertencem a um usuário; outro usuário no mesmo aparelho começa do zero. */
async function claimLocalData(userId: string) {
  const owner = localStorage.getItem(OWNER_KEY);
  if (owner && owner !== userId) {
    await clearLocalData();
    resetSyncCursors();
  }
  localStorage.setItem(OWNER_KEY, userId);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(!!supabase);
  const [claimedFor, setClaimedFor] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;

  useEffect(() => {
    if (userId && claimedFor !== userId) claimLocalData(userId).then(() => setClaimedFor(userId));
  }, [userId, claimedFor]);

  const value: AuthContextValue = {
    enabled: !!supabase,
    loading: loading || (!!userId && claimedFor !== userId),
    session,
    userId,
    email: session?.user.email ?? null,
    async signIn(email, password) {
      const { error } = await supabase!.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async signUp(email, password) {
      const { data, error } = await supabase!.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.origin + window.location.pathname },
      });
      if (error) throw error;
      return { needsConfirmation: !data.session };
    },
    async resetPassword(email) {
      const { error } = await supabase!.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + window.location.pathname,
      });
      if (error) throw error;
    },
    recovering,
    async updatePassword(password) {
      const { error } = await supabase!.auth.updateUser({ password });
      if (error) throw error;
      setRecovering(false);
    },
    async signOut() {
      await supabase!.auth.signOut({ scope: 'local' });
      await clearLocalData();
      resetSyncCursors();
      localStorage.removeItem(OWNER_KEY);
      setClaimedFor(null);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fora do AuthProvider');
  return ctx;
}
