# SECURITY HARDENING PLAN — Etapa 26B (28/09/2026)

> [Índice da documentação](../README.md) › **Segurança**

> Plano, não implementação. Cada item diz o gatilho (fase) em que precisa estar pronto. Riscos: `RISK_REGISTER.md`.

## 1. Admin account takeover

| Controle | Estado hoje (evidência) | Classificação |
|---|---|---|
| Limite de login (conta sempre; IP e IP+conta só com IP confiável) | **26C.1**: política explícita `CLIENT_IP_SOURCE` (padrão `none`), bypass por "IP confiável" removido, auditoria sem IP forjado; 12 testes + A/B HTTP | **PRODUCTION BLOCKER (config)**: definir `CLIENT_IP_SOURCE` e fechar o acesso direto ao origin (Fase 1) |
| Sem enumeração (mesma resposta; hash dummy) | Implementado (`spendPasswordTime`; teste "conta inexistente se comporta igual") | ok |
| Política de senha forte do admin | Implementada; `ops:readiness` bloqueia senha conhecida | ok (trocar a senha do seed antes da Fase 1) |
| Cookies da sessão | Auth.js (httpOnly; `__Secure-` com HTTPS) | ok com `AUTH_URL` HTTPS |
| CSRF | Origin×Host das Server Actions (Next) + Origin nas rotas `POST` | ok |
| Session fixation | JWT emitido no login | ok |
| Revogação | **B1**: sessão no servidor (`admin_sessions`, R-125 corrigido); troca/redefinição de senha, desativação e 2FA revogam; "Sair" revoga; lista de sessões e "encerrar as outras" em Segurança; 30 min parada / 8 h | feito; "derrubar TODAS as sessões do painel" no B3 |
| Mudança de papel | Efeito imediato; último admin protegido; auditado | falta step-up → **POST-LAUNCH** |
| Mudança de e-mail de staff | Não existe (superfície ausente) | ok — quando existir: confirmação no e-mail antigo + step-up |
| **MFA obrigatório para admins** | **B1 (15/10/2026, `R-02_2FA_PAINEL.md`)**: TOTP obrigatório para Administrador, trava `ADMIN_MFA` na prontidão | feito no código; ativação pelos administradores antes da produção |
| Cookie de dispositivo assinado (OWASP) contra DoS de bloqueio (R-34) | Não existe | POST-LAUNCH (antes, se houver ataque sustentado); não usar IP como identidade |
| WebAuthn/passkeys + 2ª chave reserva | Não existe | POST-LAUNCH (preferido ao TOTP como fator principal) |
| TOTP | **B1**: RFC 6238 sem dependência nova, anti-repetição, bloqueio progressivo no banco | feito |
| Recovery codes offline | **B1**: 10 códigos de uso único (HMAC-SHA256 com o `AUTH_SECRET`; R-02 §13) | feito |
| Break-glass | **B1**: `pnpm ops:admin-reset-2fa` (acesso ao banco, auditado); procedimento completo no plano de emergência (B3) | feito (script); B3 documenta |
| Step-up auth (papéis, estorno alto, config de pagamento) | **B1**: reautenticação (código de novo, vale 5 min) em estorno, promoção, Empresa/WhatsApp, liberar códigos, usuários e papéis — `stepUp` em `config/admin-actions.ts` | feito |

## 2. Rede / cabeçalhos
- IP de cliente (painel): `lib/client-ip.ts` com política explícita `CLIENT_IP_SOURCE`/`TRUSTED_PROXY_HOPS` — **feito em 26C.1**; falta configurar no deploy e fechar o origin (Fase 1). Loja: **feito no PR #25** (R-33/R-57) — todos os limitadores da loja e o login do painel usam `rateLimitIpKey`, com o balde `ip-indisponivel` para IP desconhecido; sem política, ver R-52.
- CSP com nonce (remover `'unsafe-inline'` de `script-src`) — POST-LAUNCH (R-17).
- HSTS já ativo com domínio HTTPS (`config/security-headers.ts:35`).

## 3. Pagamento
- **Feito (26C.3)**: timeout explícito em toda chamada ao MP (`PAYMENT_GATEWAY_TIMEOUT_MS`); falhas classificadas; estorno com
  resposta perdida = `unknown` (valor reservado, nunca "falhou"); conciliação só-consulta (manual `refunds.execute`, job com
  lock/backoff, webhook); id do estorno no MP guardado; allowlist da resposta. Threat model: ativo = dinheiro do cliente/loja ·
  ameaça = estorno duplicado · vetor = resposta ambígua/retry/concorrência · mitigação = `unknown` + reserva no teto (serviço e
  trigger) + chave estável + claim/lock + índice único · teste = executa-e-perde-a-resposta, crash window, 10× simultâneo ·
  residual = R-06 (sem homologação real). R-38 (atribuição por valor) corrigido no código — ver abaixo.
- **R-38 (PR aberto)**: identidade do estorno só pelo id do gateway; HTTP de erro/busca vazia/prazo nunca liberam saldo; teto
  desconta estornos do MP sem vínculo (consulta obrigatória antes de estornar); alvo = pagamento que financiou o pedido.
- **Feito (R-37, 29/09 — fechamento com o CI do PR)**: criação de cobrança com resposta perdida. Threat model: ativo = dinheiro
  do cliente e estoque · ameaças = 2ª cobrança da mesma tentativa, dinheiro recebido sem estoque/sem pedido, pagamento sumindo em
  auditoria · vetores = timeout/reset/5xx, refresh/abas/10× simultâneo, troca de forma de pagamento, webhook × resposta ×
  conciliação, expiração da reserva × aprovação tardia, cancelamento × aprovação · mitigações = tentativa persistida antes da
  chamada com chave/referência próprias, `unknown` + conciliação só-consulta, 1 tentativa viva (serviço + índice), hold com teto,
  liquidação atômica (pedido → pagamento → produtos → reservas), `payment_exceptions` com bloqueio de expedição (serviço +
  trigger), recusa ≠ cancelamento, nova tentativa revalida estoque e tem limite, rollback fail-closed · testes = `r37-*.test.ts`,
  `r37.spec.ts` · residual = R-06, R-40, exceções sem alerta ativo (R-23).
- Janela anti-replay do `ts` do webhook — opcional (R-25).
- Nenhum PAN/CVV no servidor — manter: cartão só via Bricks/SDK do MP com tokenização quando for ativado; revisar o fluxo inteiro antes de ligar cartão.

## 4. Upload
- Imagem de produto pelo mesmo `sanitizeImage` dos anexos (conteúdo real + EXIF removido) — Fase 3 (R-10).
- Antivírus para PDF — POST-LAUNCH (R-22).

## 5. Logs / PII
- Trocar `console.error(e)` completo por nome/código + id de correlação (R-16) — Fase 2.
- Nunca logar: senha, cookie, token, corpo de webhook, mensagem de atendimento, URL de anexo privado, CPF.

## 6. Dependências
- Nada no runtime com advisory (28/09). Ferramentas de dev/build com advisories (R-24): atualizar em janela própria.
- `next-auth` beta: acompanhar (R-18). `onlyBuiltDependencies` no pnpm (R-30). Nenhum major automático.

## 7. Arquitetura preservada para MFA
O 26C.1 não muda sessão nem Auth.js: `loginWithCredentials` continua sendo o único ponto de verificação de senha, o que permite encaixar depois um 2º fator (TOTP/passkey), recovery codes, step-up e revogação de sessão (`sessionsValidAfter`) sem refazer o login.

## 8. Escala
- Rate limits em memória → armazenamento compartilhado antes de 2+ instâncias (R-13).

## 9. Processo
- Revisar `THREAT_MODEL_ADMIN.md` (R-28) e `SECURITY_BASELINE.md` a cada item acima concluído.
- Cada correção: teste que falha antes e passa depois; commit separado da auditoria.

## 10. CI / supply chain (26C.2)
Feito (`.github/workflows/ci.yml`):
- `permissions: contents: read` (least privilege) e `actions/checkout` com `persist-credentials: false` (o token não fica no `.git` do runner).
- Nenhum secret do repositório no job: `AUTH_SECRET`/`APP_ENCRYPTION_KEY` são gerados no job, mascarados (`::add-mask::`) e
  descartados; banco `postgres:16` efêmero do serviço. PR de fork não recebe segredos (padrão do GitHub para `pull_request`).
- E2E hermético: `playwright.config.ts` RECUSA rodar com qualquer credencial real de integração ou `AI_PROVIDER≠none`, e com
  `DATABASE_URL` que não termine em `_test`.
- Nenhum `env`/`printenv`/`cat .env` no workflow. O log do servidor anexado ao artefato mascara credenciais de URL de banco.
- Artefatos só quando o E2E falha, retenção 7 dias; sem `.env`. Os traces contêm cookies das contas FICTÍCIAS, válidos só
  para o segredo efêmero do job (R-36).
- `concurrency` com cancelamento e `timeout-minutes: 60` (sem job pendurado consumindo minutos).
- Sem `continue-on-error`, `|| true`, retries ou `.skip` para esconder falha.

Recomendado (não aplicado por código — configuração do repositório / próxima revisão):
- **Proteção do `main`**: PR obrigatório, status check `ci / verify` obrigatório, sem push direto, sem force-push.
- **Fixar actions por SHA** (R-35) + Dependabot para `github-actions`.
- Se o repositório virar público: revisar a exposição dos artefatos (R-36) e exigir aprovação para workflows de forks.
