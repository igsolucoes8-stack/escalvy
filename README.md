# Escalvy

SaaS para o empresário montar a escala de trabalho com IA e ver, na hora, o que está fora da regra.
Next.js (Vercel) + Supabase (banco, login, segurança por linha).

```
web/                 aplicativo Next.js 16 (é a raiz do deploy na Vercel)
  src/engine/        motor de regras e gerador de escala (JavaScript, com testes)
  src/app/           telas: login, empresa, convites, equipe, regras, escala, portal do funcionário
supabase/
  migrations/        esquema do banco, em ordem (0001 a 0006)
  tests/             testes de isolamento entre empresas e de publicação (SQL)
docs/                análise completa do produto e base legal
(raiz)               protótipo antigo em HTML puro (index.html, app.js...), só como referência
```

## Rodar no seu computador

```powershell
cd web
copy .env.example .env.local     # preencha com a URL e a chave "publishable" do seu projeto Supabase
npm install
npm run dev                      # http://localhost:3000
```

Testes e verificações:

```powershell
cd web
npm run test:engine   # grupos de verificação do motor de regras e do gerador (termina com "TUDO OK")
npm run lint
npm run build
```

### Testar o Claude e o e-mail com chaves de verdade

Coloque as chaves **você mesmo** no arquivo `web/.env.local` (não cole chaves em conversas nem em commits):

```
ANTHROPIC_API_KEY=sk-ant-...
RESEND_API_KEY=re_...
EMAIL_FROM="Escalvy <onboarding@resend.dev>"
```

```powershell
cd web
npm run test:ai
npm run test:email -- seu@email.com
```

- `test:ai` roda 6 pedidos reais (gasta centavos). Passa quando o Claude acerta as frases livres e ignora a tentativa de mudar as regras. Se todas as respostas vierem do "leitor local", a chamada ao Claude está falhando: leia as linhas `[ai]`.
- `test:email` envia um convite de verdade. Com o remetente de teste `onboarding@resend.dev`, o Resend só entrega para o e-mail dono da conta; para convidar qualquer pessoa, verifique um domínio seu no Resend.
- Reinicie `npm run dev` depois de mudar o `.env.local`.

Testes do banco: abra `supabase/tests/*.sql` no editor SQL do Supabase de **desenvolvimento** e execute.
Cada linha do relatório termina com `[esperado ...]`. O "erro" no final é proposital (desfaz a transação).

## Publicar na Vercel (pelo GitHub)

1. Crie um repositório no GitHub e envie esta pasta (`git add . && git commit && git push`).
2. Na Vercel: **Add New → Project**, escolha o repositório e defina **Root Directory = `web`**.
3. Em **Environment Variables**, cadastre as mesmas duas variáveis do `.env.local`:
   `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
   Opcionais (veja `web/.env.example`):
   - `ANTHROPIC_API_KEY` (e `ANTHROPIC_MODEL`): ativa o Claude nos pedidos em texto ("Ana folga sábado"). Sem ela, um leitor local entende os pedidos simples.
     Atenção LGPD: o pedido e os nomes da equipe vão para a Anthropic para serem interpretados; informe isso na política de privacidade.
   - `RESEND_API_KEY` e `EMAIL_FROM`: envia o convite por e-mail. Sem elas, o app mostra o link para copiar ou mandar pelo WhatsApp.
4. No painel do Supabase, em **Authentication → URL Configuration**:
   - **Site URL**: o endereço do site na Vercel;
   - **Redirect URLs**: `https://SEU-SITE.vercel.app/auth/callback` (e `http://localhost:3000/auth/callback` para desenvolver).
   Sem isso, o link de confirmação de e-mail não volta para o app.
5. Faça o deploy. Cada `git push` publica de novo, e cada pull request ganha um endereço de teste.

## Antes do primeiro cliente real

- Trocar o Supabase para o plano **Pro** (backups diários, sem pausa por inatividade).
- Configurar um servidor de e-mail próprio no Supabase (o padrão tem limite baixo de envios).
- Revisão das regras por advogado trabalhista (ver `docs/ANALISE_PRODUTO.md`).
- Termos de uso, política de privacidade e contrato de tratamento de dados (LGPD).
- Nunca colocar a chave `service_role` no código nem na Vercel pública.
