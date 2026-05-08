# Zeleno Store

E-commerce da Zeleno Meds. Frontend SPA + backend Node/Express.
Integrado com HubSpot CRM (fonte de pacientes/pedidos), Supabase
(sessoes/carrinhos/auditoria) e Mercado Pago (pagamento).

## Como rodar localmente

```bash
git clone <repo>
cd LojaCodigoV2
cp .env.example .env
# preencher pelo menos: HUBSPOT_TOKEN, PASSWORD_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
npm install
npm run dev
# acesse http://localhost:3000
```

## Variaveis de ambiente

Veja `.env.example`. Obrigatorias:

- `HUBSPOT_TOKEN` — Private App do HubSpot (escopos: contacts/deals/line_items/products)
- `PASSWORD_SECRET` — secret HMAC pra senhas (>=32 chars random)
- `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` — banco da Loja

Recomendadas em prod:

- `MERCADO_PAGO_WEBHOOK_SECRET` — obrigatorio em prod, valida HMAC
- `CORS_ALLOWED_ORIGINS` — em prod, restringir as origens conhecidas

## Estrutura

```
.
├── server.js                Entry minimo (boot, middlewares globais, routers)
├── public/                  Frontend SPA (HTML/CSS/JS vanilla)
├── src/
│   ├── config/
│   │   ├── env.js           Validacao e load de variaveis
│   │   └── constants.js     TTLs, pipelines, stages, properties
│   ├── lib/                 Utilitarios sem efeito de negocio
│   │   ├── logger.js        Pino com redacao de PII
│   │   ├── supabase.js      Cliente service role
│   │   ├── hubspot.js       Wrapper HTTP com retry/timeout
│   │   ├── crypto.js        Hash de senha, tokens, HMAC
│   │   ├── validators.js    Zod schemas + regras CPF/email/senha
│   │   ├── normalizers.js   Helpers puros de string/numero
│   │   └── appsScript.js    Apps Script (planilha cupons/docs)
│   ├── middleware/
│   │   ├── security.js      helmet + CORS allow-list + rate limit
│   │   ├── auth.js          requireSession + requireN8nAuth
│   │   ├── validate.js      validateBody(zodSchema)
│   │   └── errorHandler.js  404 + erro generico
│   ├── services/
│   │   ├── sessions.js      Sessoes em Supabase
│   │   ├── carts.js         Carrinhos em Supabase com TTL
│   │   ├── contacts.js      HubSpot contacts
│   │   ├── deals.js         HubSpot deals + line items
│   │   ├── products.js      HubSpot products
│   │   ├── coupons.js       Apps Script de cupons
│   │   ├── mercadoPago.js   API + HMAC + idempotency
│   │   └── notifications.js n8n webhooks
│   ├── routes/
│   │   ├── auth.routes.js         /api/login /api/logout /api/cadastro /api/senha/* /api/area-cliente
│   │   ├── produtos.routes.js     /api/produtos /api/sincronizar-cupons
│   │   ├── carrinho.routes.js     /api/carrinho* /api/checkout
│   │   ├── mercadoPago.routes.js  /api/mercado-pago/*
│   │   ├── documentos.routes.js   /api/documentos /api/documentacao/upload
│   │   ├── n8n.routes.js          /api/n8n/*
│   │   └── health.routes.js       /health
│   └── db/migrations/       SQL de Supabase (rodar manualmente, em ordem)
└── docs/
    ├── ARCHITECTURE.md
    ├── SECURITY.md
    └── LGPD.md
```

## Banco (Supabase)

1. Crie projeto em https://supabase.com
2. Em SQL Editor, rode os arquivos em `src/db/migrations/` em ordem (001 -> 005)
3. Copie `Project URL` e `service_role key` para o `.env`

Tabelas criadas:
- `sessions` — sessoes ativas (TTL 8h)
- `carts` — carrinhos (TTL 30min ativo, 1 dia em pagamento pendente)
- `webhook_events` — idempotencia + auditoria de webhooks
- `audit_log` — trilha LGPD de eventos sensiveis (login, reset, cadastro)

## Testes

(em construcao - planejado vitest)

```bash
# verificacao basica de secrets no codigo
npm run lint:secrets
```

## Deploy

```bash
# Vercel
vercel --prod
```

Configurar variaveis de ambiente na dashboard Vercel.

## Documentacao adicional

- [Arquitetura](docs/ARCHITECTURE.md) — diagrama, fluxos, decisoes
- [Seguranca](docs/SECURITY.md) — checklist PACT, threats e mitigacoes
- [LGPD](docs/LGPD.md) — tratamento de dados, retencao, direitos do titular
