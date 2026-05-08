# Seguranca — Zeleno Store

Aplicacao do checklist PACT (Problema, Arquitetura, Construcao, Teste).

## Cola Rapida (10 perguntas)

| # | Pergunta | Status | Onde |
|---|---|---|---|
| 1 | Credencial no codigo? | ✅ NAO | tudo em `.env` (validado em `src/config/env.js`) |
| 2 | .env no Git? | ✅ NAO | `.gitignore` |
| 3 | Usuario sem auth acessa dado? | ✅ Bloqueia | `requireSession` middleware |
| 4 | Usuario A ve dado de B? | ✅ Bloqueia | `getCart`/services filtram por `session_token` |
| 5 | Input direto pra SQL/prompt? | ✅ Validado | Zod schemas em `src/lib/validators.js` |
| 6 | Acao irreversivel sem confirmacao? | ⚠️ Parcial | Pagamento idempotente, mas `DELETE /api/carrinho` nao pede confirm — front responsavel |
| 7 | Dado sensivel em log? | ✅ Redatado | Pino com `redact` |
| 8 | API externa sem try/catch? | ✅ Tratado | Wrappers `hubspot.js`, `mercadoPago.js`, `appsScript.js` |
| 9 | Sistema sem log? | ✅ Tem | Pino HTTP em todas as requests |
| 10 | Cliente sem manual? | ⚠️ Em construcao | `docs/` em populacao |

## Mitigacoes implementadas

### Autenticacao e sessao
- Sessao em Supabase com TTL 8h, sliding window (renova a cada request).
- Token UUID v4, gerado server-side, jamais no URL.
- Reset de senha: token de 32 bytes random, hash HMAC armazenado no HubSpot, TTL 1h.
- Anti-enumeracao: `/api/senha/esqueci` sempre retorna 200, mesmo pra email inexistente.

### Anti-brute force
- `/api/login` e `/api/cadastro`: 10 req/min por IP (`authLimiter`).
- `/api/senha/esqueci` e `/api/senha/redefinir`: 5 req/15min por IP.
- Geral: 120 req/min por IP.
- Webhooks: 600 req/min (mais permissivo, MP pode reenviar bursts).

### Validacao de input
- Zod schemas em `src/lib/validators.js`. Rejeicao com erro 400 + mensagens curtas.
- Validacao adicional para CPF (algoritmo dos 2 digitos verificadores).
- Validacao de senha: >=8 chars, letra + numero.
- File upload: MIME allow-list (jpeg/png/webp/heic/pdf), 10MB max.

### Webhooks externos
- **Mercado Pago**: HMAC-SHA256 obrigatorio em prod (`MERCADO_PAGO_WEBHOOK_SECRET`).
- Idempotency via UNIQUE(`source`, `external_id`) em `webhook_events`.
- Pagamento eh sempre RECONFERIDO via `GET /v1/payments/:id` no MP — nao confiamos no body.
- Resposta 200 mesmo em erro pra evitar reenvio em loop. Falhas registradas em `webhook_events.status='failed'`.

### Headers de seguranca (helmet)
- CSP restritiva (`script-src` whitelist explicita, sem `eval`).
- HSTS em prod (1 ano + includeSubDomains + preload).
- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`.

### CORS
- Allow-list configuravel via `CORS_ALLOWED_ORIGINS`. Vazio = permite tudo (DEV).
- Em PROD: setar restritivo.

### Logs
- Pino com `redact`: senhas, tokens, cartao, CPF.
- Helpers `maskCpf`, `maskEmail`, `maskPhone` para debug seguro.

### LGPD (ver `LGPD.md`)
- `audit_log` registra eventos sensiveis (login, reset, cadastro).
- Email armazenado como hash sha256 no audit_log (consulta sem armazenar plaintext).
- TTL configurado em todas as tabelas com PII (sessions, carts).

## Threats nao mitigados (TODO)

1. **CSRF**: rotas API usam header customizado (`X-Session-Token`), nao cookie. Mitigado por design.
2. **Replay de webhook MP**: parcial. Idempotency bloqueia reprocesso, mas nao timestamp expirado.
   Adicionar checagem `Math.abs(now - ts) < 5 min` na validacao HMAC.
3. **Migrar HMAC senha -> argon2id**: HMAC eh suficiente com secret forte e GPU resistance baixa
   por nao expor o hash, mas argon2 eh padrao moderno.
4. **WAF**: usar Vercel/Cloudflare WAF na camada de rede.
5. **Pen test**: sem feito.

## Testes de seguranca recomendados

- [ ] Tentar acesso sem `X-Session-Token` em rota protegida — deve retornar 401.
- [ ] Tentar usar token de outro usuario — sessao -> contactId, queries filtram.
- [ ] SQL injection via input — Zod rejeita; Supabase usa parametrizacao.
- [ ] XSS via campo de carrinho — front escapa; CSP barra inline.
- [ ] Webhook MP com HMAC errada em prod — rejeitado.
- [ ] Login bruteforce — bloqueia em 10 tentativas.
- [ ] `git grep "Bearer "` — sem matches em codigo (so em `.env.example` doc).
