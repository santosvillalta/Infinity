# Threat model — painel administrativo e atendimento (Etapa 26A.0)

> [Índice da documentação](../README.md) › **Segurança**

> Base: código em 27/09/2026 (após a Correção RBAC). Cada linha diz o que EXISTE, a LACUNA conhecida e o TESTE que prova.
> Lacunas marcadas "→ 26A.x" têm correção planejada no bloco indicado; "NEEDS_REVIEW" = decisão de negócio/infra.
> Premissa: navegador pode mentir, requisições podem ser forjadas, conta pode ser comprometida, duas pessoas agem ao mesmo tempo.

## Ativos
Dinheiro (pagamentos, estornos `payment_refunds`), estoque (ledger `inventory_movements`), pedidos/envios, dados pessoais de clientes
(nome, e-mail, telefone, endereço, conversas de atendimento, fotos/anexos privados), contas da equipe e seus papéis, preços/promoções,
segredos (AUTH_SECRET, DATABASE_URL, MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET, RESEND_API_KEY, ANTHROPIC_API_KEY, ML/ME tokens), backups.

## Superfícies
Server Actions do painel (`src/app/(admin)/admin/**/actions.ts`, envelopadas por `runAdminAction`), rotas `api/*` (suporte, pós-venda/fotos,
manutenção, analytics, busca/sugestões, health, webhook MP, auth), downloads privados (`admin/*/anexos|arquivos`, `minha-conta/*`),
`uploads/[...path]`, middleware `/admin/*`, jobs (`src/jobs/runner.ts`), integrações de saída (ViaCEP, MP, ML, Melhor Envio, Resend, Anthropic).

## Tabela

| Tema | Ativo | Ameaça | Vetor | Mitigação (existente) | Lacuna | Teste | Risco residual |
|---|---|---|---|---|---|---|---|
| AUTH | contas da equipe | login indevido | senha fraca/vazada | argon2 (`@node-rs/argon2`), senha provisória obriga troca (permissões vazias até trocar), sessão guardada no servidor (`admin_sessions`, 30 min parada / 8 h; troca de senha, desativação e 2FA revogam — R-125), **2FA TOTP obrigatório para administrador** com códigos de recuperação e reautenticação nas ações críticas (B1 — `R-02_2FA_PAINEL.md`) | passkeys/WebAuthn (pós-lançamento); 1º acesso do administrador só com senha até ativar (trava `ADMIN_MFA`) | `password-change.test`, `admin-ops.test`, `admin-2fa.test`, `admin-sessions.test`, `admin-step-up.test`, `admin-2fa.spec`, `admin-sessao.spec` | baixo depois da ativação — revisão independente do B1 |
| SESSION | sessão admin | sessão velha com privilégio antigo | JWT de 8 h com snapshot de permissões | **26A (corrigido)**: JWT só identifica (id+iat); middleware, layout, páginas e serviços releem do banco a cada requisição; desativar/trocar papel vale na próxima requisição | revogar UMA sessão específica (logout remoto) não existe; só desativar usuário ou trocar senha | `rbac-26a.test`, `admin-route-guard.test` | baixo |
| SESSION | cookie | roubo/fixação | XSS, rede | cookie Auth.js HttpOnly + SameSite=Lax; `__Secure-` em HTTPS; JWT reemitido no login (sem fixação de id) | — | — | baixo |
| RBAC | todas as ações | escalada | chamar Server Action/serviço sem a tela | `requirePermission` NO SERVIÇO (regra 2/29); middleware por rota (`routePermissions`); menu = mesma função `hasPermission` | — | `rbac.test`, `admin-route-guard.test` (menu ⇔ rota para todo papel), testes por domínio | baixo |
| PRIVILEGE ESCALATION | papéis | usuário dá a si mais poder | `users.write` concedendo papel com permissões que ele não tem | `users.service` recusa conceder permissão que o ator não possui | — | `admin-ops.test`, `password-change.test` (papel não escala) | baixo |
| REFUND / RBAC | dinheiro | atendimento movimenta dinheiro | Server Action/serviço de estorno | **26A.0**: `refunds.execute` = admin + financeiro; `executeCancellation` exige a permissão do EFEITO (não pago = `orders.status`; pago = `refunds.execute`) | — | `rbac-26a-refunds.test` (serviço, Server Action real, legado, cancelamento pago) | baixo |
| IDOR (cliente) | pedidos/atendimentos/anexos | ver dado de outro cliente | trocar número/UUID na URL | dono no `where` (`getCustomerOrderDetail(me.id…)`, `getCustomerCase`), mesma tela para inexistente e alheio | — | `stage26-support`, `customer-account`, E2E stage26 (IDOR caso/anexo) | baixo |
| IDOR (admin) | registros | admin sem permissão lê por ID | URL direta | permissão por rota + serviço; downloads privados checam permissão | escopo por equipe/loja não existe (single-tenant) | `rbac-26a.test` (URL direta) | baixo |
| CSRF | mutations | ação disparada de outro site | form/POST cross-site | Server Actions: checagem de Origin do Next; rotas API com mutation (`suporte`, `pos-venda/fotos`, `manutencao`, `analytics`) checam Origin; cookie SameSite=Lax | o webhook MP é propositalmente aberto (assinatura HMAC) | `stage26-route` (CSRF), E2E stage26 | baixo |
| XSS | admin/cliente | script em mensagem/nome/nota | texto de cliente/admin renderizado | React escapa; único `dangerouslySetInnerHTML` é JSON-LD com `<` escapado; mensagens em texto puro (`whitespace-pre-wrap`); e-mails com `escapeHtml` | CSP com `'unsafe-inline'` em script (necessário ao Next sem nonce) | `templates.test`, E2E stage26 (XSS como texto) | médio-baixo (CSP permissiva) |
| SQL/ORM | banco | injeção | filtro/ordenação | Prisma parametrizado; `$queryRaw` com template (parametrizado); nenhum `*Unsafe`; filtros por allowlist Zod | — | revisão (grep `Unsafe(` = 0) | baixo |
| MASS ASSIGNMENT | registros | cliente/admin grava campo proibido | campos extras no form/JSON | Zod `.strict()` / allowlist nos serviços; prioridade/estado/autor nunca vêm do navegador | revisar formulários novos da 26A a cada bloco | `stage26-route` (campos extras), `stage26-support` | baixo |
| SSRF | rede interna | servidor busca URL do atacante | URL fornecida | integrações só chamam hosts FIXOS (ViaCEP com `redirect:"error"`, MP, ML, ME, Resend, Anthropic); imagem de produto por URL NÃO é baixada pelo servidor | `resourceId` do webhook MP entra no path da API sem validar formato (host fixo; exige assinatura válida) → 26A.7 | `viacep-provider.test` | baixo |
| OPEN REDIRECT | usuários | redirecionar para site falso | `callbackUrl`/`voltar` | admin: só caminhos `/admin…` (não `/admin/login`); cliente: `safeBack` | endurecer admin com helper único (`\\`, `//`, controle) → 26A.7 | — | baixo |
| BRUTE FORCE | contas | adivinhar senha | login | admin: 10 tentativas / 15 min por (IP+e-mail); cliente: por IP, por e-mail e por IP+e-mail | admin sem limite só por e-mail (IP rotativo) nem só por IP (muitos e-mails) → 26A.7 | `auth.test` (limitador) | médio até 26A.7 |
| CREDENTIAL STUFFING | contas | lista de senhas vazadas | muitos e-mails de um IP | ver acima; auditoria `auth.login.failed` | idem | — | médio até 26A.7 |
| ENUMERATION | e-mails | descobrir quem tem conta | login/reset | mesmo custo de tempo com usuário inexistente (hash dummy); mensagens genéricas | a auditoria de falha grava o e-mail digitado (dado pessoal no log de auditoria) — NEEDS_REVIEW | `customer-account.test` | baixo |
| RATE LIMIT | disponibilidade | abuso de formulário/fila | criar atendimento em massa | limites por cliente/ator (`config/support.ts` etc.) | **em memória, por processo**: reinício zera, multi-instância não compartilha; IP vem de `x-forwarded-for` (falsificável sem proxy confiável) — NEEDS_REVIEW (infra) | `stage26-support` (limite) | médio em produção multi-instância |
| UPLOAD | armazenamento/usuários | arquivo malicioso | foto/PDF | tipo pelo CONTEÚDO, EXIF removido, PDF com JS/embutidos recusado, tamanho/quantidade por mensagem e por caso, nome exibido sanitizado, chave aleatória | sem antivírus — NEEDS_REVIEW | `attachment-validate.test`, `stage26-support` | médio-baixo |
| PATH TRAVERSAL | disco | ler arquivo fora da pasta | `uploads/[...path]` | recusa `..`, `\0`, ponto inicial; `path.resolve` + prefixo da raiz; só extensões de imagem | — | revisão | baixo |
| PRIVATE STORAGE | anexos/fotos/etiquetas | acesso sem dono | URL de download | rotas checam dono (cliente) ou permissão (equipe); `no-store`; PDF como download | — | E2E stage26 (anexo alheio) | baixo |
| PAYMENT | dinheiro | aprovar pagamento falso | webhook forjado | HMAC do MP (`x-signature`), idempotência na inbox, status sempre relido do gateway | o corpo é gravado ANTES da validação e sem limite de tamanho (abuso de armazenamento por requisição anônima) → 26A.7 | `payments.test` | médio até 26A.7 |
| REFUND | dinheiro | estorno acima do pago / duplicado | valor forjado, duplo clique | teto calculado no servidor sob `FOR UPDATE` + trigger; chave de idempotência gerada no servidor; sem gateway → `manual_pending` (nunca sucesso inventado) | — | `stage25-returns`, `rbac-26a-refunds` | baixo |
| RACE CONDITIONS | pedido/estoque/estorno | dois operadores ao mesmo tempo | cliques simultâneos | locks `FOR UPDATE`, versão otimista (pós-venda, devolução, atendimento), claims atômicos | preço/promoção concorrentes: revisar no 26A.5 | `stage25-concurrency`, `stage26-support` (concorrência) | baixo-médio |
| REPLAY / IDEMPOTENCY | efeitos | reenviar a mesma requisição | reload/duplo submit | chaves `k` por formulário, `client_key`/`create_key` no atendimento, inbox do webhook única | — | `stage26-support`, `rbac-26a-refunds` (repetir não estorna) | baixo |
| SECRETS | credenciais | vazar no cliente/log | bundle, erro | `config/env` só no servidor; `runAdminAction` nunca devolve stack; readiness sem valores | — | `env.test` | baixo |
| PII | clientes | vazar em log/analytics/e-mail | logs, eventos | analytics só códigos (sem texto/e-mail/nome); auditoria do atendimento sem corpo; e-mail sem corpo da conversa | ver ENUMERATION (e-mail na auditoria de falha) | `stage26-route` (meta allowlist), `templates.test` | baixo-médio |
| CACHE LEAK | páginas privadas | página de um usuário servida a outro | CDN/proxy | `Cache-Control: private, no-store` em `/admin` e áreas do cliente; rotas `force-dynamic` | — | revisão (`next.config.ts`) | baixo |
| CORS | APIs | leitura cross-origin | fetch de outro site | nenhuma rota envia `Access-Control-Allow-Origin` (padrão = mesma origem) | — | revisão | baixo |
| CSP / CLICKJACKING | usuários | injeção/iframe | página em iframe | CSP `frame-ancestors 'none'` + `X-Frame-Options: DENY`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`; HSTS em HTTPS | `script-src 'unsafe-inline'` (nonce exigiria renderização dinâmica total) — NEEDS_REVIEW | `ops.test` (`buildSecurityHeaders`) | médio-baixo |
| DEPENDENCIES | build/runtime | pacote vulnerável | npm | versões fixadas no lockfile | sem `pnpm audit` automatizado; CI Linux não roda — NEEDS_REVIEW | — | médio |
| CI/CD | build | regressão não detectada | sem CI | suíte local completa | CI Linux não executado nesta máquina — REQUER REVISÃO | — | médio |
| BACKUPS | dados | perda/vazamento | backup sem anexos, arquivo exposto | `pg_dump` antes de cada migration (em `backups/`, fora do web root) | anexos privados (volume) fora do dump; backups sem criptografia — NEEDS_REVIEW | — | médio |
| DoS | disponibilidade | inundar rotas | requisições em massa | limites por rota/ator; tamanho máximo de upload | sem limite global por IP; webhook sem limite de corpo → 26A.7 | — | médio (depende de proxy/WAF em produção) |
| BUSINESS LOGIC ABUSE | fila/estoque/dinheiro | manipular prioridade, reservar estoque, estornar duas vezes | campos ocultos, texto "URGENTE" | estados e efeitos só no servidor; atendimento nunca executa domínio; prioridade (26A.2) calculada só de tipo+assunto+espera, NUNCA do texto | — | 26A.2: testes de manipulação de prioridade | baixo |

## Decisões desta revisão
- `refunds.execute`: admin + financeiro (migration `20261002120000_rbac_refunds`, rollback `scripts/dev/rollback-26a-rbac.sql`).
- Sessão: sem snapshot de permissões no JWT; política única `adminRouteDecision` + `hasPermission` com usuário do banco.
- Correções planejadas no 26A.7: limite do webhook MP (tamanho + não persistir corpo de requisição sem assinatura válida além do necessário), validação de `resourceId`, limitadores de login admin por e-mail e por IP, helper único de redirect seguro do painel.

## Atualização 28/09 (26B/26C.1)
- 26A.7 CONCLUÍDO (provado por `tests/db/stage26a-webhook.test.ts`, 15 testes): corpo do webhook não é gravado antes da assinatura, limite de 16 KB, `resourceId` numérico estrito, id do corpo = id assinado.
- BRUTE FORCE / CREDENTIAL STUFFING (26C.1 — R-01): IP só de origem confiável (`lib/client-ip.ts`, `CLIENT_IP_SOURCE`); limite por CONTA sempre (20 falhas/15 min, e-mail normalizado); IP e IP+conta só com IP confiável (sem balde comum); "IP confiável" que desbloqueava a conta REMOVIDO; auditoria com IP resolvido ou nulo. Lacunas: configurar o proxy e fechar o origin no deploy; bloqueio renovável por ataque sustentado (R-34); limitadores da loja ainda no 1º XFF (R-33). Detalhes: `docs/08-historico/HANDOFF_26C.md`.
