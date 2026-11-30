# Controle Financeiro

Aplicativo web para controlar renda, despesas, saldo e investimentos, criado a partir da planilha `Gastos.xlsx`.

- **Responsivo**: menu lateral no computador e barra inferior no celular.
- **Funciona offline**: pode ser instalado como aplicativo (PWA). Os dados ficam no aparelho (IndexedDB) e são sincronizados com a nuvem quando a internet volta.
- **Sincronização entre aparelhos** com login (Supabase). Em caso de conflito, vale a alteração mais recente.
- **CRUD completo** de lançamentos (com repetição mensal, duplicar e excluir com "desfazer"), categorias (reordenar, arquivar, excluir movendo lançamentos) e parâmetros.
- **Despesas fixas e variáveis**: fixas são compromissos recorrentes com valor previsível (contas, mensalidades, parcelas); variáveis dependem do consumo do mês. A importação e os dados antigos (grupo "Custos extras") são classificados automaticamente.
- **Investimentos**: aportes (saem do caixa), resgates (voltam ao caixa) e rendimentos (só aumentam o investido). Mostra a carteira, quanto pode investir agora, o aporte mensal possível e um plano de aportes mês a mês que guarda o dinheiro que vai ser preciso nos meses seguintes.
- **Simulador de gasto**: informe valor, forma (à vista, parcelado ou todo mês) e mês; o app diz se o gasto cabe, se usa a reserva mínima ou se deixa o caixa negativo, e mostra o impacto mês a mês.
- **Quanto posso gastar**: gasto extra único possível em cada mês e gasto extra fixo mensal, sem comprometer o mês atual nem os seguintes.
- **Importação da planilha** `Gastos.xlsx` e backup/restauração em JSON.

### Como as sugestões são calculadas

1. O caixa dos próximos meses é projetado com os lançamentos já feitos (inclusive os futuros, criados com "Repetir").
2. Meses sem lançamento podem ser estimados pelos 3 meses anteriores: renda e despesas fixas recorrentes repetem o último valor e despesas variáveis usam a média. A estimativa é conservadora: nas despesas vale o maior valor entre o lançado e o estimado.
3. O valor que pode sair num mês (gasto ou aporte) é o **menor caixa projetado daquele mês em diante, menos a reserva mínima**. Assim, o dinheiro que fará falta mais à frente nunca é usado.
4. A reserva mínima é definida em **Ajustes** (há atalhos para 1, 3 ou 6 meses de despesas).

## Rodar no computador

Requer Node.js 20 ou superior.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # testes dos cálculos e da importação
npm run build    # gera a versão de produção em dist/
```

Sem as variáveis do Supabase, o app roda no **modo local**: sem login, com os dados apenas naquele navegador.

## Configurar a nuvem (Supabase, gratuito)

1. Crie um projeto em [supabase.com](https://supabase.com).
2. No painel, abra **SQL Editor**, cole o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) e clique em **Run**. Isso cria as tabelas e as regras de segurança: cada usuário só vê os próprios dados.
3. Em **Authentication > URL Configuration**, defina:
   - **Site URL**: `https://pixelcreatingsolutions-stack.github.io/controle-financeiro/`
   - **Redirect URLs**: `https://pixelcreatingsolutions-stack.github.io/controle-financeiro/` e `http://localhost:5173/`
4. Em **Project Settings > API**, copie a **Project URL** e a chave **anon public**.
5. Para rodar no computador, copie `.env.example` para `.env` e preencha as duas variáveis.

## Publicar no GitHub Pages

O workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) testa, gera e publica o site quando disparado manualmente em **Actions > Deploy no GitHub Pages > Run workflow** (a publicação automática fica com o Netlify).

1. No repositório do GitHub, abra **Settings > Pages** e, em **Source**, escolha **GitHub Actions**.
2. Em **Settings > Secrets and variables > Actions**, crie os segredos `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` com os valores do passo 4 acima. Sem eles, o site publicado funciona no modo local.
3. Rode novamente o workflow em **Actions > Deploy no GitHub Pages > Run workflow**.

O endereço fica `https://pixelcreatingsolutions-stack.github.io/controle-financeiro/`.

## Publicar no Netlify

A configuração está em [`netlify.toml`](netlify.toml).

- **Pelo GitHub**: em [app.netlify.com](https://app.netlify.com), clique em **Add new site > Import an existing project**, escolha o repositório e confirme. Cada `push` na `main` publica de novo.
- **Sem GitHub**: rode `npm run build` e arraste a pasta `dist` para [app.netlify.com/drop](https://app.netlify.com/drop).

Para a sincronização, crie as variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` em **Site configuration > Environment variables** e publique de novo. No Supabase, adicione o endereço do Netlify (`https://SEU-SITE.netlify.app/`) em **Site URL** e **Redirect URLs**. Arrastando a pasta `dist`, as variáveis precisam estar no `.env` antes do `npm run build`.

## Primeiro uso

1. Crie sua conta na tela de login (é preciso internet na primeira vez em cada aparelho).
2. Em **Ajustes > Importar planilha**, escolha o `Gastos.xlsx`. Cada valor mensal vira um lançamento no dia 1º do mês, e o ano é detectado automaticamente (2025).
3. Instale o app: no celular, use **Adicionar à tela inicial** no menu do navegador.

## Como funciona a sincronização

```mermaid
flowchart LR
  UI[Telas] --> Local[IndexedDB no aparelho]
  Local --> Sync[Motor de sincronização]
  Sync -->|envia alterações pendentes| Nuvem[(Supabase)]
  Nuvem -->|baixa o que mudou| Sync
```

- Toda alteração é salva primeiro no aparelho e marcada como pendente.
- A sincronização roda ao abrir o app, quando a internet volta, ao voltar para a aba, alguns segundos após cada alteração e a cada minuto.
- Exclusões são lógicas, para que também cheguem aos outros aparelhos.
- O servidor rejeita gravações mais antigas que a versão salva (última alteração vence).

## Estrutura

| Pasta | Conteúdo |
| --- | --- |
| `src/db` | Banco local (Dexie) e operações de CRUD |
| `src/sync` | Sincronização com o Supabase |
| `src/lib/calc.ts` | Cálculos da planilha (com testes) |
| `src/lib/projection.ts` | Projeção do caixa, plano de aportes e simulações (com testes) |
| `src/lib/classify.ts` | Classificação de despesas em fixas e variáveis |
| `src/io` | Importação do `.xlsx` e backup JSON |
| `src/pages` | Painel, Lançamentos, Investimentos, Simulador, Grade anual, Categorias, Ajustes, Login |
| `supabase/schema.sql` | Tabelas, gatilhos e regras de segurança |
