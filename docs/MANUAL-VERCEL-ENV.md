# Manual de Variáveis de Ambiente na Vercel — Cherry Sex Shop

Este guia lista **todas as variáveis de ambiente** usadas pelas APIs do projeto (`api/*.js`), onde obter cada uma e como configurar corretamente na Vercel ao subir ou replicar a loja.

> **Regra de ouro da Vercel:** sempre que criar ou alterar qualquer variável em **Settings → Environment Variables**, marque pelo menos **Production** e faça um **Redeploy** (*Deployments → ⋮ → Redeploy*) para que a nova configuração entre em vigor.

---

## 1. Resumo Rápido das Variáveis

| Variável | Status | Exemplo de Valor | Para que serve |
| --- | --- | --- | --- |
| `SUPABASE_URL` | **Obrigatória** | `https://seuprojeto.supabase.co` | URL da API do seu projeto Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | **Obrigatória** | `eyJhbGciOiJI...` ou `sb_secret_...` | Chave secreta do Supabase usada **somente no backend** para criar pedidos, validar preços/estoque e dar baixa de pagamento |
| `MP_ACCESS_TOKEN` | **Obrigatória** | `APP_USR-1234567890...` | Access Token do Mercado Pago (produção ou teste) para gerar Pix e cobrar cartão |
| `MELHOR_ENVIO_TOKEN` | **Obrigatória** (p/ frete real) | `eyJ0eXAiOiJKV1Qi...` | Token de API do Melhor Envio para cotação real de transportadoras |
| `MELHOR_ENVIO_ORIGIN_CEP` | **Obrigatória** (p/ frete real) | `11010000` | CEP de origem da loja (8 números, sem hífen) |
| `MP_WEBHOOK_SECRET` | **Recomendada** | `a1b2c3d4e5f6...` | Assinatura secreta do Webhook do Mercado Pago (ativa validação HMAC `x-signature`) |
| `MP_STATEMENT_DESCRIPTOR` | **Recomendada** | `CHERRY COMERCIO` | Nome neutro exibido na fatura do cartão do cliente (discrição) |
| `MELHOR_ENVIO_SANDBOX` | Opcional | `false` ou `true` | Define se o frete consulta Sandbox (`true`) ou Produção (`false`, padrão) |
| `MELHOR_ENVIO_USER_AGENT` | Opcional | `CherrySexShop (contato@loja.com)` | Identificação exigida pelo Melhor Envio (nome da loja + e-mail válido) |
| `NTFY_TOPIC` | Opcional | `cherry-pedidos-x9k2p8` | Tópico privado no [ntfy.sh](https://ntfy.sh) para receber push no celular a cada pedido pago |
| `NTFY_SERVER` | Opcional | `https://ntfy.sh` | Servidor ntfy personalizado (padrão: `https://ntfy.sh`) |
| `SITE_URL` | Opcional | `https://sualoja.com.br` | Domínio oficial da loja (usado no link do admin no push e na URL de webhook). Se vazio, usa o domínio automático da Vercel (`VERCEL_PROJECT_PRODUCTION_URL`) |

---

## 2. Onde Pegar Cada Variável (Passo a Passo)

### A) Supabase (`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`)
1. Acesse o painel do projeto no [Supabase](https://supabase.com/dashboard).
2. Vá em **Project Settings → API** (ou **API Keys**).
3. Copie:
   - **Project URL** → cole em `SUPABASE_URL` na Vercel (e também no `js/config.js`).
   - **service_role** (chave secreta) → cole em `SUPABASE_SERVICE_ROLE_KEY` **apenas na Vercel**.
4. **ATENÇÃO:** Nunca coloque a `SUPABASE_SERVICE_ROLE_KEY` em `js/config.js` ou em qualquer arquivo do frontend. No `js/config.js` vai somente a chave pública (`anon` / `sb_publishable_...`).

---

### B) Mercado Pago (`MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_STATEMENT_DESCRIPTOR`)
1. Acesse [Mercado Pago Developers](https://www.mercadopago.com.br/developers/panel) e abra a aplicação da loja.
2. Em **Credenciais de Produção** (ou **Credenciais de Teste** se estiver em sandbox):
   - Copie o **Access Token** (chave longa) → cole em `MP_ACCESS_TOKEN` na Vercel.
   - Copie a **Public Key** (formato `APP_USR-xxxxxxxx-xxxx-...`) → cole no `js/config.js` (nunca coloque a Public Key em `MP_ACCESS_TOKEN`!).
   - **Importante para Pix:** a conta do Mercado Pago precisa ter pelo menos **uma Chave Pix cadastrada e ativa** no app do Mercado Pago para gerar QR Code.
3. **Configurar o Webhook (`MP_WEBHOOK_SECRET`):**
   - No menu da aplicação, vá em **Webhooks → Configurar notificações**.
   - Em **URL de produção**, coloque: `https://SEU-DOMINIO/api/webhook-mp` (ex.: `https://v2-sexshop.vercel.app/api/webhook-mp`).
   - Em **Eventos**, marque **Pagamentos (`payment`)** e salve.
   - Copie a **Assinatura secreta** gerada na tela → cole em `MP_WEBHOOK_SECRET` na Vercel.
4. **Fatura discreta (`MP_STATEMENT_DESCRIPTOR`):**
   - Escolha um nome comercial neutro sem palavras sensíveis (ex.: `NOVA COMERCIO` ou razão social resumida, sem acentos, preferencialmente até 13 caracteres).

---

### C) Melhor Envio (`MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_ORIGIN_CEP`, `MELHOR_ENVIO_SANDBOX`, `MELHOR_ENVIO_USER_AGENT`)
1. Escolha o ambiente:
   - **Produção (recomendado para loja real):** acesse [melhorenvio.com.br](https://melhorenvio.com.br) e deixe `MELHOR_ENVIO_SANDBOX` = `false` (ou não crie essa variável).
   - **Sandbox (testes):** acesse [sandbox.melhorenvio.com.br](https://sandbox.melhorenvio.com.br) e defina `MELHOR_ENVIO_SANDBOX` = `true`.
2. Vá em **Integrações → Área Dev → Gerenciar tokens → Novo token**.
3. Dê um nome (ex.: `Loja Vercel`) e marque a permissão **Cotação / Cálculo de frete (`shipping-calculate`)**.
4. Copie o token gerado (sem a palavra `Bearer`) → cole em `MELHOR_ENVIO_TOKEN`.
5. Em `MELHOR_ENVIO_ORIGIN_CEP`, coloque o CEP de postagem com **8 dígitos numéricos** (ex.: `01001000`).
6. Em `MELHOR_ENVIO_USER_AGENT`, coloque `NomeDaLoja (email@seudominio.com)`.
7. **Importante:** na conta do Melhor Envio, o cadastro da loja e o endereço de remetente precisam estar preenchidos e validados para que as transportadoras retornem cotação.

---

### D) Alertas no Celular via ntfy (`NTFY_TOPIC` — Opcional)
1. Instale o aplicativo **ntfy** (Android ou iOS).
2. Invente um nome de tópico difícil de adivinhar (ex.: `cherry-vendas-7f9a2k4m`).
3. No app ntfy, clique em **+** e inscreva-se nesse exato tópico.
4. Cadastre `NTFY_TOPIC` = `cherry-vendas-7f9a2k4m` na Vercel.
5. A cada pedido confirmado como **Pago**, o celular toca com o nome do cliente, itens, cidade e valor (e ao tocar na notificação, abre direto `/admin.html`).

---

## 3. Como Cadastrar na Vercel
1. Acesse [vercel.com](https://vercel.com) → selecione o projeto da loja.
2. Clique em **Settings → Environment Variables**.
3. Para cada variável:
   - Digite o **Key** exatamente como na tabela (tudo em MAIÚSCULAS, sem espaços).
   - Cole o **Value** sem aspas extras.
   - Marque **Production** (e *Preview* se quiser testar em previews).
   - Clique em **Save**.
4. Ao terminar todas, vá em **Deployments**, clique nos **3 pontinhos (`⋮`)** do último deploy e clique em **Redeploy**.

---

## 4. Modelo Pronto para Preencher (Referência)

```env
# SUPABASE
SUPABASE_URL=https://seu-projeto.supabase.co
SUPABASE_SERVICE_ROLE_KEY=cole_aqui_a_service_role_key

# MERCADO PAGO
MP_ACCESS_TOKEN=APP_USR-cole_aqui_o_access_token_longo
MP_WEBHOOK_SECRET=cole_aqui_a_assinatura_secreta_do_webhook
MP_STATEMENT_DESCRIPTOR=COMERCIO NEUTRO

# MELHOR ENVIO
MELHOR_ENVIO_TOKEN=cole_aqui_o_token_melhor_envio
MELHOR_ENVIO_ORIGIN_CEP=01001000
MELHOR_ENVIO_SANDBOX=false
MELHOR_ENVIO_USER_AGENT=NomeDaLoja (contato@sualoja.com.br)

# OPCIONAIS
NTFY_TOPIC=nome-secreto-do-seu-topico
SITE_URL=https://sualoja.com.br
```

---

## 5. Diagnóstico Rápido (Vercel → Logs)

| Sintoma | O que procurar nos Logs da Vercel | Como resolver |
| --- | --- | --- |
| Frete retorna `fallback: true` | `Melhor Envio não configurado completamente` | Cadastrar `MELHOR_ENVIO_TOKEN` e `MELHOR_ENVIO_ORIGIN_CEP` (8 dígitos) em Production e fazer **Redeploy** |
| Frete retorna `fallback: true` | `Erro Melhor Envio: 401` | Token expirado ou ambiente invertido (`MELHOR_ENVIO_SANDBOX` não bate com o site onde o token foi gerado) |
| Frete retorna `fallback: true` | `Erro Melhor Envio: 403` | Gerar novo token marcando o escopo `shipping-calculate` |
| Pix dá erro ao gerar QR Code | `without key` ou `qr render` | Cadastrar e ativar uma Chave Pix no aplicativo do Mercado Pago |
| Cartão recusado com 401 | `Erro Mercado Pago: 401` | Conferir `MP_ACCESS_TOKEN` (não usar Public Key) e garantir que `MP_PUBLIC_KEY` em `js/config.js` é da mesma conta |
| Pagamento aprovado não vira "Pago" | `Webhook MP rejeitado` ou erro Supabase | Conferir `MP_WEBHOOK_SECRET`, URL `/api/webhook-mp` no Mercado Pago e `SUPABASE_SERVICE_ROLE_KEY` na Vercel |

