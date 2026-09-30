# LAUNCH READINESS — Etapa 26B (28/09/2026)

> FEATURE FREEZE em vigor até o lançamento: só bugs, segurança, performance, confiabilidade, testes, documentação,
> configuração de produção e monitoramento. Riscos: `RISK_REGISTER.md` · bugs: `BUG_TRIAGE.md`.

## Veredito atual: **NÃO PRONTO PARA PRODUÇÃO**
O núcleo transacional está bem construído e testado (Vitest 988/988; CI Linux do GitHub Actions verde de ponta a ponta
desde 26C.2, incluindo E2E autocontido — último: run 36517492741). O que impede: **não existe emissão fiscal — NF-e é obrigatória
para qualquer venda real (R-39, STAGE 27)**; configuração de produção ausente (domínio, MP, Resend, políticas, dados da empresa —
`ops:readiness` BLOCKED com 9 bloqueantes), IP de login forjável (R-01 — mitigado no código em 26C.1, falta configurar o proxy do deploy), backup sem
arquivos (R-04) e pagamento nunca homologado (R-06). Nenhum CRITICAL de código comprovado.

## Evidência de base (28/09)
| Verificação | Resultado |
|---|---|
| Vitest | 87 arquivos, 865/865 (banco `_test` local) |
| CI Linux (run 36476870363) | install, migrations, typecheck, lint, Vitest, build OK; **E2E falhou** (não autocontido) |
| **CI GitHub Actions (26C.2, run 36508494768, 29/09)** | **VERDE**: commit `d8a5554`, `ubuntu-latest`, 12m34s — migrations 20/20, typecheck, lint, Vitest 881/881, build, E2E `main` 94 passed/3 skipped/0 failed, `endereco` 6/6; sem integração externa real; 0 artifacts |
| CI local em modo CI (26C.2, 29/09) | env limpo, banco recriado pelo próprio pipeline, `prisma migrate deploy`, build de produção: `pnpm test:e2e` verde em 3 rodadas seguidas (`HANDOFF_26C.md` §26C.2) — **ainda não executado no GitHub Actions** |
| E2E preparado (fixtures) | 94 passados + 3 pulados por desenho; endereço 6/6 (rodada 9) |
| Build de produção | OK |
| Backup → restore (formato produção) | **Provado**: 20/20 migrations, contagens idênticas, app sobe e responde |
| `pnpm audit` | nada no runtime; advisories só em ferramentas de dev/build |
| `pnpm ops:readiness` | BLOCKED FOR PRODUCTION (9 bloqueantes de configuração) |

## Matriz de readiness
Legenda: **PRONTO** (código + teste) · **RESSALVA** (funciona, com risco registrado) · **BLOQUEADO** (falta algo para produção) · **NÃO VERIFICADO**.

| Área | Item | Estado | Evidência / risco |
|---|---|---|---|
| LOJA | Home, navegação, catálogo, categorias | PRONTO | E2E `catalogo`, `fluxos-criticos` |
| | Busca | PRONTO | E2E `busca` (inclui XSS, corrida de respostas) |
| | Produto, packs/ofertas | PRONTO | E2E `produto`, preço do servidor |
| | Conteúdo comercial real (preço, estoque, foto, medidas) | BLOQUEADO | `ops:readiness` (dado do negócio, não código) |
| COMPRA | Carrinho, endereço, CEP | PRONTO | E2E `checkout`, `checkout-endereco` (fixture) |
| | Frete | RESSALVA | Tabela própria + retirada provados; Melhor Envio não configurado |
| | Checkout / total / promoções | PRONTO | valor sempre recalculado no servidor (`payments.test`, `checkout.test`) |
| | Pagamento | BLOQUEADO | R-06 (sem credenciais/homologação); cartão desligado |
| | Confirmação | RESSALVA | R-07 (sem e-mail real) |
| CLIENTE | Cadastro, confirmação, login, recuperação, sessão | RESSALVA | E2E `conta` A–J; depende de e-mail real (R-07) |
| | Minha Conta, pedidos, documentos | PRONTO | IDOR testado; #418 intermitente (R-21) |
| | Atendimento, pós-venda | PRONTO | E2E `stage25`, `stage26`, `stage26a`; IDOR/CSRF/XSS |
| ADMIN | Login / sessão | RESSALVA | R-01 mitigado no código (26C.1): IP só de origem confiável, sem bypass por IP; falta `CLIENT_IP_SOURCE` + origin fechado no deploy; R-34; R-02 (MFA) para Fase 3 |
| | RBAC | PRONTO | `rbac-26a*`, `admin-route-guard` |
| | Overview, pedidos, operação, produtos, preços, promoções, categorias, estoque, frete, financeiro | PRONTO | E2E `fluxos-criticos` 29/29, navegação corrigida (`34e9ec4`), frete (`82e7d56`) |
| | Atendimento, pós-venda (painel) | PRONTO | E2E `stage26`, `stage26a`, `pos-compra` |
| | Upload de imagem de produto | RESSALVA | R-10 |
| CORE | Orders, OrderItems | PRONTO | idempotência, clique duplo, snapshot |
| | Payments | RESSALVA | R-06 (homologação real); R-12 resolvido para o MP (26C.3); R-37 resolvido no código (29/09 — tentativa + conciliação + liquidação atômica + exceções; fechamento com o CI do PR); R-40 (validade do Pix × reserva) |
| | Refunds | PRONTO NA ARQUITETURA / RESSALVA | R-03 resolvido (26C.3: `unknown` reserva o teto + conciliação); falta homologar com o MP real (R-06) |
| | Reservations, InventoryMovements | PRONTO | concorrência e última unidade provadas |
| | Shipments, Tracking, Returns | RESSALVA | fluxo provado com fixture; sem provider real de rastreio/etiqueta |
| | Notifications | RESSALVA | R-07, R-11 |
| | Support | PRONTO | outbox com reenvio; nota interna nunca ao cliente (`stage26-support`) |
| | Audit | PRONTO | ações sensíveis auditadas; bloqueio auditado 1×/janela |
| INTEGRAÇÕES | Mercado Pago | BLOQUEADO | R-06 |
| | Melhor Envio / transportadoras | BLOQUEADO (opcional) | não configurado; tabela própria cobre |
| | Resend | BLOQUEADO | R-07 |
| | Storage | RESSALVA | local em volume (1 instância); S3/R2 pronto no código, não exercitado |
| | Mercado Livre (leitura) | PRONTO (opcional) | importação por arquivo |
| INFRA | PostgreSQL, migrations | PRONTO | 20/20; drift conhecido documentado |
| | Backups | BLOQUEADO | R-04 (arquivos, criptografia, offsite) |
| | Restore | PRONTO (banco) | provado 28/09 |
| | Jobs | PRONTO | runner com advisory locks; 7 jobs |
| | Cache | PRONTO | sem cache compartilhado de área privada (`Cache-Control: private, no-store`) |
| | Logs | RESSALVA | R-16 |
| | Monitoring | BLOQUEADO | R-23 |
| | CI | PRONTO | R-05 resolvido: run 36508494768 verde (commit `d8a5554`); proteção do `main` pendente (recomendação) |
| | Build / deploy | RESSALVA | Dockerfile + compose; proxy HTTPS não documentado (R-01) |

## PAYMENT DATA FLOW
```
Browser ──(Pix/boleto: nada sensível)──────────────► Infinity (server action: orderId, método)
Browser ──(cartão, QUANDO ativado: SDK/Bricks MP)──► Mercado Pago ──token──► Browser ──cardToken──► Infinity
Infinity ──(valor DO PEDIDO, token, e-mail/nome/CPF do pagador)──► Mercado Pago /v1/payments
Mercado Pago ──(webhook: só id + assinatura)──► Infinity ──(consulta GET /v1/payments/{id})──► status/valor
```
Campos de pagamento que a Infinity **persiste** (`payments`): `gateway`, `method`, `status`, `amount_cents`, `installments`,
`external_id`, `gateway_fee_cents`, `net_cents`, `pix_qr_code`, `pix_qr_base64`, `pix_expires_at`, `boleto_url`,
`boleto_barcode`, `card_brand`, `card_last4`. `payment_transactions.raw` = `safeRaw` (id, status, status_detail, valor,
moeda, método, tipo, parcelas, datas, live_mode). `webhook_inbox` = tipo/ação/id + `x-request-id`.
**Nunca**: PAN, CVV, validade, titular, e-mail/CPF do pagador vindos do MP. Nenhum dado sensível desnecessário
encontrado → nenhum CRITICAL. Hoje o cartão está DESLIGADO na interface; antes de ligar: revisão completa do fluxo
Bricks (tokenização no navegador, CSP para `sdk.mercadopago.com`, sem campos próprios de cartão).

## Launch gates
| Gate | Critério | Estado |
|---|---|---|
| G-SECURITY | Nenhum CRITICAL aberto; R-01 corrigido E configurado (`CLIENT_IP_SOURCE` + origin sem acesso direto); senha do admin trocada | **Aberto** (código de R-01 pronto; configuração de produção pendente) |
| G-PAYMENT | Pix/boleto homologados no sandbox MP com domínio real; webhook recebido e validado; R-03/R-12 corrigidos antes do 1º estorno real | **Aberto** — R-03 e R-12 (MP) resolvidos em 26C.3; falta a homologação real (R-06, readiness `PAYMENT_HOMOLOGATION` BLOCKED); R-37 resolvido no código (fechamento com o CI do PR); incluir R-40 na homologação |
| G-DATA | Sem IDOR, sem segredo exposto, sem PAN/CVV | **Fechado** (evidência no `RISK_REGISTER`) |
| G-OPERATIONS | Pedido operável do início ao fim (pedido → pago → preparar → enviar → entregue → pós-venda/estorno) | **Fechado com fixture**; reabrir com gateway real |
| G-RECOVERY | Backup automático do banco E dos arquivos, criptografado, offsite; restore provado nos dois | **Aberto** (banco provado; arquivos não) |
| G-CI | CI verde de ponta a ponta, E2E autocontido, rodando em todo PR e no `main` | **FECHADO / PASS** — run 36508494768 (commit `d8a5554`, 29/09/2026, 12m34s), todas as etapas verdes. Recomendação separada (não é critério deste gate): proteger o `main` com status check `ci / verify` obrigatório e fixar actions por SHA (R-35) |
| G-OBSERVABILITY | Alertas para: erro 5xx, checkout falhando, webhook recusado/valor divergente, `refund.failed`, `email.failed`, job com erro, `/api/health` | **Aberto** (R-23) |
| G-FISCAL | NF-e emitida para toda venda real (emissão manual no mínimo), Central Fiscal com XML/DANFE, cancelamento/devolução, homologação feita e idempotência provada (STAGE 27, `NEXT_STEPS.md`) | **Aberto** — não existe módulo fiscal (R-39); bloqueia a Fase 1 |
| G-SUPPORT | Cliente consegue pedir ajuda (atendimento + contato) e é avisado | **Parcial**: atendimento pronto; e-mail real e contato da loja faltam |

## Backup / restore plan
- Banco: `scripts/ops/backup.sh` diário (formato custom) + retenção; **adicionar**: criptografia (age/gpg) e envio offsite (bucket separado, credencial só de escrita).
- Arquivos: volumes `uploads` e `private` — backup incremental diário (mesma criptografia/offsite). Hoje ausente (R-04).
- Segredos: fora do backup de dados; guardados no cofre do provedor + cópia offline do dono.
- **Prova de restore (gate)**: backup → banco NOVO → `restore.sh` → `prisma migrate status` = up to date → app sobe (`/api/health`) → contagens de pedidos/itens/pagamentos/estornos/documentos iguais → abrir um documento e um anexo restaurados. Executada para o BANCO em 28/09 (formato produção). Repetir antes da Fase 2 incluindo ARQUIVOS, e trimestralmente.

## Test strategy
1. Vitest (unit + banco `_test`) — portão de todo commit (hoje 865).
2. E2E autocontido no CI (B-03, 26C.2: `pnpm test:e2e` = suítes `main` + `endereco`, banco e fixtures recriados por suíte; `pnpm test:e2e:smoke` para iteração) — portão de merge.
3. Regressão direcionada repetida (≥3×) para bugs intermitentes; nunca aceitar "passou uma vez".
4. Captura persistente de falhas raras (B-04).
5. Failure injection controlada (abaixo) antes da Fase 2.
6. Carga sintética (plano em `PRODUCTION_ROLLOUT_PLAN.md`) antes da Fase 4.

## Failure injection (plano — não executado)
| Falha | Esperado | Como testar |
|---|---|---|
| MP fora/500/resposta inválida | pedido continua `awaiting_payment`; nada pago; mensagem clara | adapter de teste que lança/retorna lixo (padrão dos testes existentes) |
| MP timeout em ESTORNO | estado `unknown`/`processing`, teto preservado | **EXECUTADO (26C.3)**: gateway falso programável (executa e perde a resposta, reset, 500, ilegível, fora do ar 1 min/10 min/1 h, queda do processo) + adapter real com timeout real — `tests/db/stage26c3-refunds.test.ts` |
| Webhook duplicado/atrasado/fora de ordem | um efeito; status do gateway | já coberto (`stage26a-webhook`) |
| Melhor Envio fora | tabela própria + retirada; nunca "grátis" | fixture de logística com erro |
| Resend fora | pedido/estorno intactos; `email.failed` auditado; atendimento reenvia | sender que lança |
| Storage fora | upload recusado com mensagem; nada gravado pela metade | storage de teste que lança |
| DB lento/timeout | 5xx sem vazamento; sem efeito parcial (transações) | `statement_timeout` baixo no `_test` |

## Observability — lacunas
Detectável hoje só por log/auditoria: checkout falhando (`[checkout] pedido`), pagamento (`[pagamento]`), webhook (`webhook mercadopago recusado`, `payment.webhook.amount_mismatch`), estorno (`refund.failed`), e-mail (`email.failed`), jobs (log JSON `status:error`). **Não há alerta** para nenhum deles, nem taxa de erro, nem slow query. Mínimo para G-OBSERVABILITY: coletor de logs + alertas nas chaves acima + monitor externo de `/api/health`.

## Mobile / acessibilidade
- Jornadas críticas com checagem de overflow em 320/390/768/1280/1440 nos E2E (`checkout`, `conta`, `pos-compra`, `stage25`, `stage26`, `atencao`, `busca`); painel no celular (`fluxos-criticos` HUD).
- Teclado, foco, rótulos, diálogos, `role=status`, landmarks, texto para leitor de tela: cobertos por seletores de papel nos E2E. **Não verificado**: contraste automatizado (sem axe), `prefers-reduced-motion` fora dos pontos já tratados.

## Privacidade — dados pessoais mantidos
| Dado | Onde | Classificação |
|---|---|---|
| Nome, e-mail | `customers`, snapshot do pedido | necessário |
| Telefone | `customers`, snapshot | necessário (entrega/contato) |
| CPF/CNPJ | `customers.document`, snapshot | necessário para NF-e/pagamento; opcional no cadastro |
| Endereço | `addresses`, `orders.shipping_address` | necessário |
| Senha | só hash argon2 | necessário |
| Sessões | hash do token | necessário |
| Mensagens/anexos de atendimento e fotos de pós-venda | banco + armazenamento privado | necessário (operação) |
| IP | só em memória para rate limit e na auditoria de login | necessário (segurança); revisar retenção da auditoria |
| Analytics | sessão pseudônima; Sec-GPC respeitado; expurgo periódico | opcional |
Nada classificado como desnecessário encontrado. Faltam: direitos do titular e políticas publicadas (R-08).
