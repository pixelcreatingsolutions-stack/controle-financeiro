import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '../auth/AuthProvider';
import { Button, Card, Field, Input } from '../components/ui';
import { useOnline } from '../sync/useSync';

const schema = z.object({
  email: z.email('E-mail inválido'),
  password: z.string().min(6, 'Mínimo de 6 caracteres'),
});
type Values = z.infer<typeof schema>;

type Mode = 'signin' | 'signup';

const translate = (msg: string) =>
  ({
    'Invalid login credentials': 'E-mail ou senha incorretos.',
    'Email not confirmed': 'Confirme seu e-mail antes de entrar.',
    'User already registered': 'Este e-mail já está cadastrado.',
  })[msg] ?? msg;

export default function Login() {
  const { signIn, signUp, resetPassword } = useAuth();
  const online = useOnline();
  const [mode, setMode] = useState<Mode>('signin');
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  const onSubmit = async (v: Values) => {
    setMessage(null);
    try {
      if (mode === 'signin') await signIn(v.email, v.password);
      else {
        const { needsConfirmation } = await signUp(v.email, v.password);
        if (needsConfirmation) setMessage({ text: 'Conta criada! Abra o link enviado para o seu e-mail e depois entre.' });
      }
    } catch (e) {
      setMessage({ text: translate(e instanceof Error ? e.message : String(e)), error: true });
    }
  };

  const onReset = async () => {
    const email = getValues('email');
    if (!email) {
      setMessage({ text: 'Digite seu e-mail para receber o link de redefinição.', error: true });
      return;
    }
    try {
      await resetPassword(email);
      setMessage({ text: 'Enviamos um link de redefinição de senha para o seu e-mail.' });
    } catch (e) {
      setMessage({ text: translate(e instanceof Error ? e.message : String(e)), error: true });
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-14 w-14" />
          <h1 className="text-xl font-bold">Controle Financeiro</h1>
          <p className="text-sm text-slate-500">{mode === 'signin' ? 'Entre para acessar seus dados' : 'Crie sua conta'}</p>
        </div>

        {!online && (
          <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            Você está offline. É preciso internet para entrar pela primeira vez neste aparelho.
          </p>
        )}

        <form className="space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
          <Field label="E-mail" error={errors.email?.message}>
            <Input type="email" autoComplete="email" {...register('email')} />
          </Field>
          <Field label="Senha" error={errors.password?.message}>
            <Input type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} {...register('password')} />
          </Field>

          {message && (
            <p className={`rounded-lg p-3 text-sm ${message.error ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-800'}`}>
              {message.text}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={isSubmitting || !online}>
            {isSubmitting ? 'Aguarde…' : mode === 'signin' ? 'Entrar' : 'Criar conta'}
          </Button>
        </form>

        <div className="mt-4 flex flex-col items-center gap-2 text-sm">
          <button type="button" className="text-emerald-700 hover:underline" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setMessage(null); }}>
            {mode === 'signin' ? 'Não tem conta? Criar conta' : 'Já tem conta? Entrar'}
          </button>
          {mode === 'signin' && (
            <button type="button" className="text-slate-500 hover:underline" onClick={onReset}>
              Esqueci minha senha
            </button>
          )}
        </div>
      </Card>
    </div>
  );
}
