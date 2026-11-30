import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** `null` quando o projeto não foi configurado: o app roda só no modo local. */
export const supabase: SupabaseClient | null =
  url && key ? createClient(url, key, {
        // PKCE devolve o código em ?code=, sem conflitar com as rotas em #/ do HashRouter.
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
      }) : null;
