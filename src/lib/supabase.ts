import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const clean = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/^["']|["']$/g, '') : '');

const url = clean(import.meta.env.VITE_SUPABASE_URL)
  .replace(/\/(rest|auth)\/v1.*$/, '')
  .replace(/\/+$/, '');
const key = clean(import.meta.env.VITE_SUPABASE_ANON_KEY);

function create(): SupabaseClient | null {
  const full = /^https?:\/\//.test(url) ? url : `https://${url}`;
  if (!key || key.startsWith('sb_secret_') || !/^https?:\/\/[\w-]+(\.[\w-]+)+(:\d+)?$/.test(full)) {
    if (url || key) console.error('VITE_SUPABASE_URL ou VITE_SUPABASE_ANON_KEY inválida; usando o modo local.');
    return null;
  }
  try {
    return createClient(full, key, {
      // PKCE devolve o código em ?code=, sem conflitar com as rotas em #/ do HashRouter.
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    });
  } catch (e) {
    console.error('Configuração do Supabase inválida; usando o modo local.', e);
    return null;
  }
}

/** `null` quando o projeto não foi configurado (ou foi configurado errado): o app roda só no modo local. */
export const supabase = create();
