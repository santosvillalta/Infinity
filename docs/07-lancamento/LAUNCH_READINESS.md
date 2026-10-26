# LAUNCH READINESS — Etapa 26B (28/09/2026)

> [Índice da documentação](../README.md) › **Lançamento**

> FEATURE FREEZE em vigor até o lançamento: só bugs, segurança, performance, confiabilidade, testes, documentação,
> configuração de produção e monitoramento. Riscos: `RISK_REGISTER.md` · bugs: `BUG_TRIAGE.md`.

## Veredito atual: **NÃO PRONTO PARA PRODUÇÃO**
**Atualização 10/10/2026 (revisão do sistema inteiro, `main` `a401ea6`):** veredito mantido e ampliado. Além de R-39, R-06,
R-04 e R-01 (abaixo): ~~R-83, R-85, R-86~~ **corrigidos no PR dos bloqueios de produção** (a `pnpm ops:readiness` ganhou
`FISCAL`, `BACKUP_RESTORE` e `ALERTS` e não chega mais a PRONTO sem eles; produção não sobe com segredo fraco ou público;
cobrança direta religada é BLOQUEADA na prontidão em produção — o app em si ainda cobra se a flag for ligada, ver R-86); **R-84** mitigado no mesmo PR (`RUNTIME` na prontidão; Checkout Pro
`homologation` só no servidor de homologação; scripts só em banco `_test`); **R-87/R-88** — acesso
(checkout sem login altera conta; sem teto de tentativas de código); **R-89/R-90** — pagamento (convite a pagar de novo;
pedido sem saída com sessão vencida/desconhecida); **R-52** (produção sem política de IP: o servidor passará a recusar
subir quando o PR #30 entrar); **R-07** (e-mail real), **R-08** (LGPD), **R-23** (alertas) e os contratos **K1/K6** do Checkout Pro.
As contagens desta página (Vitest e bloqueantes) são da auditoria de 28/09 (a linha Jobs já foi atualizada); as atuais estão no CI (run 136, `a401ea6`:
typecheck, lint, Vitest, build e E2E verdes). Antes do lançamento, a bateria final é refeita depois do PR #29 e da IA.

**Atualização 24/10/2026 (`main` após o #106):** veredito mantido, **NÃO PRONTO PARA PRODUÇÃO**. Entraram desde 10/10: 2FA do painel e plano de
emergência (R-02), alertas de segurança por e-mail ao dono (R-23, parcial), backup cifrado fora do PC (R-04; falta a operação), nota fiscal à
mão com declaração registrada pelo comando (R-39 HIGH), LGPD L1 a L4 (R-08) e o roteiro de implantação. Existe um servidor de produção em
**fase 0**, fechado por senha de porta, sem indexação e com o pagamento desligado ([`IMPLANTACAO_SERVIDOR.md`](IMPLANTACAO_SERVIDOR.md)). Continuam
impedindo: R-06 (pagamento nunca homologado), R-07 (e-mail real), R-09 (dados legais), o monitor externo do `/api/health` (G-OBSERVABILITY), a
declaração fiscal, a configuração de produção (`ops:readiness` BLOCKED) e a "Checagem de produção" abaixo. As contagens de teste desta página são
antigas; as atuais estão no CI.

O núcleo transacional está bem construído e testado (Vitest 988/988; CI Linux do GitHub Actions verde de ponta a ponta
desde 26C.2, incluindo E2E autocontido — último: run 36517492741). O que impede: **a declaração da nota fiscal emitida à mão (R-39)** — decisão do dono em 15/10/2026: nota à mão, sob
pedido e sempre para comprador CNPJ; a NF-e automática (STAGE 27) virou pós-lançamento; configuração de produção ausente (domínio, MP, Resend, políticas, dados da empresa —
`ops:readiness` BLOCKED), IP de login forjável (R-01 — mitigado no código em 26C.1, falta configurar o proxy do deploy), backup sem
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
| | Pagamento | BLOQUEADO | R-06 (sem credenciais/homologação); só Checkout Pro; K1/K6 comprovados em 25/10/2026 (#151), a venda online liga pelo `infinity-pagamento producao` (#152); R-89, R-90 |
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
| | Payments | RESSALVA | **Só Checkout Pro** desde 10/10 (PR #9; decisão do dono): a loja cria a sessão (preferência) e o cliente paga na página do Mercado Pago; a cobrança direta fica desligada e é recusada no servidor. Falta a homologação real (R-06: contratos K1–K8 de `CHECKOUT_PRO.md`); produção bloqueada até K1/K6. R-37/R-38 integrados; R-40 (validade do Pix × reserva) |
| | Refunds | PRONTO NA ARQUITETURA / RESSALVA | Checkout Pro: estorno **só no painel do Mercado Pago** (A-10); a loja lê e mostra (R-45). R-03 resolvido (26C.3); falta homologar com o MP real (R-06) |
| | Reservations, InventoryMovements | PRONTO | concorrência e última unidade provadas |
| | Shipments, Tracking, Returns | RESSALVA | fluxo provado com fixture; sem provider real de rastreio/etiqueta. **Antes de ligar etiqueta reversa por provedor real:** R-105 (d) — a etiqueta aberta pela conta respeita a marca do pedido feito sem conta. **Antes de ligar o rastreio real:** R-108. Em produção, o frete de volta é manual: código de postagem pago pela loja, nunca cobrado do cliente (R-103) |
| | Notifications | RESSALVA | R-07, R-11 |
| | Support | PRONTO | outbox com reenvio; nota interna nunca ao cliente (`stage26-support`) |
| | Audit | PRONTO | ações sensíveis auditadas; bloqueio auditado 1×/janela |
| INTEGRAÇÕES | Mercado Pago | BLOQUEADO | R-06 |
| | Melhor Envio / transportadoras | BLOQUEADO (opcional) | não configurado; tabela própria cobre |
| | Resend | BLOQUEADO | R-07 |
| | Storage | RESSALVA | local em volume (1 instância); S3/R2 pronto no código, não exercitado |
| | Mercado Livre (leitura) | PRONTO (opcional) | importação por arquivo |
| INFRA | PostgreSQL, migrations | PRONTO | 37 na `main` (10/10); drift conhecido documentado |
| | Backups | BLOQUEADO | R-04 (arquivos, criptografia, offsite) |
| | Restore | PRONTO (banco) | provado 28/09 |
| | Jobs | RESSALVA | runner com advisory locks; 9 jobs; R-94 (trava pode soltar com o MP lento) |
| | Cache | PRONTO | sem cache compartilhado de área privada (`Cache-Control: private, no-store`) |
| | Logs | RESSALVA | R-16 |
| | Monitoring | BLOQUEADO | R-23 |
| | CI | PRONTO | R-05 resolvido: run 36508494768 verde (commit `d8a5554`); proteção do `main` pendente (recomendação) |
| | Build / deploy | RESSALVA | Dockerfile volta a montar (PR #22); demonstração local no Docker (PR #27); proxy HTTPS não documentado (R-01); cadeia de suprimentos da imagem (R-78, R-79) |

## PAYMENT DATA FLOW (Checkout Pro — a ÚNICA forma de pagamento desde 10/10/2026)
```
Browser ──(clique "Pagar com Mercado Pago": só orderId)──► Infinity (server action; dono do pedido conferido — R-71)
Infinity ──(valor DO PEDIDO, prazo, external_reference exclusiva)──► Mercado Pago /checkout/preferences ──link──► Browser
Browser ──(cartão / Pix digitados NA PÁGINA DO MERCADO PAGO)──► Mercado Pago   (a Infinity nunca vê dado de cartão)
Mercado Pago ──(webhook: só id + assinatura; retorno do navegador; consulta periódica)──► Infinity
Infinity ──(consulta GET por id: valor, moeda, conta, ambiente, referência conferidos)──► liquida o pedido UMA vez
```
Campos que a Infinity **persiste**: sessão (`checkout_sessions`: preferência, referência, prazo, conferência de conta e ambiente) e
observações de cobrança (`checkout_charge_observations`: id, veredito, status, valor, `live_mode`, `is_test`, meio,
parcelas, disputa); `payments` só para a cobrança vinculada. **Nunca**: PAN, CVV, validade, titular. A cobrança DIRETA
(Pix/boleto pela loja, cartão por Bricks) existe no código, mas fica **desligada** (`PAYMENT_DIRECT_CHARGE_ENABLED=false`)
e é recusada no servidor. Religá-la exige revisão completa: R-42, R-75 e o acompanhamento do R-73. Detalhes:
[`CHECKOUT_PRO.md`](../04-pagamentos/CHECKOUT_PRO.md).

## Launch gates
| Gate | Critério | Estado |
|---|---|---|
| G-SECURITY | Nenhum CRITICAL aberto; R-01 corrigido E configurado (`CLIENT_IP_SOURCE` + origin sem acesso direto); senha do admin trocada | **Aberto** (código de R-01 pronto; configuração de produção pendente) |
| G-PAYMENT | Checkout Pro homologado com contas de teste e domínio real (contratos K1–K8 de `CHECKOUT_PRO.md`; roteiro `HOMOLOGACAO_R06.md` §11); webhook recebido e validado; K1/K6 comprovados por mudança de código revisada antes de produção (**feito em 25/10/2026, #151**); R-03/R-12 corrigidos antes do 1º estorno real | **Aberto** — R-03 e R-12 (MP) resolvidos em 26C.3; falta a homologação real (R-06, readiness `PAYMENT_HOMOLOGATION` BLOCKED; passo a passo do dono e compra-teste real com a loja fechada: `GUIA_MERCADO_PAGO_PRODUCAO.md`); R-37 resolvido no código (fechamento com o CI do PR); incluir R-40 na homologação |
| G-DATA | Sem IDOR, sem segredo exposto, sem PAN/CVV | **Fechado** (evidência no `RISK_REGISTER`) |
| G-OPERATIONS | Pedido operável do início ao fim (pedido → pago → preparar → enviar → entregue → pós-venda/estorno) | **Fechado com fixture**; reabrir com gateway real |
| G-RECOVERY | Backup automático do banco E dos arquivos, criptografado, offsite; restore provado nos dois | **Código pronto** (backup fora do PC, R-04: `pnpm ops:backup-offsite` + serviço `backup`, restauração `pnpm ops:backup-restore` provada em banco `_test`; prontidão `BACKUP_RESTORE` + `BACKUP_OFFSITE`). **Falta (operação):** escolher o destino e conferir/declarar a proteção dele (versionamento + bloqueio de objeto), gerar a chave fora da pasta do projeto, 1º teste de restauração com o dono + `ops:backup-proof` |
| G-CI | CI verde de ponta a ponta, E2E autocontido, rodando em todo PR e no `main` | **FECHADO / PASS** — run 36508494768 (commit `d8a5554`, 29/09/2026, 12m34s), todas as etapas verdes. Recomendação separada (não é critério deste gate): proteger o `main` com status check `ci / verify` obrigatório e fixar actions por SHA (R-35) |
| G-OBSERVABILITY | Alertas para: erro 5xx, checkout falhando, webhook recusado/valor divergente, `refund.failed`, `email.failed`, job com erro, `/api/health` | **Aberto** (R-23) — **parcial, CI PENDENTE:** alertas de SEGURANÇA ao dono por e-mail (login errado, aparelho novo, estorno, dinheiro — webhook com valor divergente, pagamento sem estoque… —, papéis, dados da Empresa; [`ALERTAS_SEGURANCA_EMAIL.md`](../05-seguranca/ALERTAS_SEGURANCA_EMAIL.md)). A prontidão de produção **BLOQUEIA** sem e-mail de destino dos alertas (`ALERTS_DESTINATION`). **Faltam:** alerta do estorno feito direto no Mercado Pago (observado), erro 5xx, checkout falhando, `email.failed`, job com erro, taxa de erro e monitor externo de `/api/health` (passo a passo do dono, conta grátis: [`IMPLANTACAO_SERVIDOR.md`](IMPLANTACAO_SERVIDOR.md) §12 item 4 — o VPS de produção já caiu por desligamento do provedor em 23/10/2026) |
| G-FISCAL | Nota fiscal no lançamento: **emitida à mão**, sob pedido do cliente e sempre para comprador CNPJ — decisão do dono (15/10/2026, "NF sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae); declaração na prontidão (`FISCAL_MANUAL_INVOICE_DECLARED_AT` + `_BY`). A NF-e automática (STAGE 27: Central Fiscal, XML/DANFE, cancelamento/devolução, homologação) **saiu do caminho do lançamento** e vira pós-lançamento | **Aberto até a declaração** (R-39, HIGH) — `docs/07-lancamento/NF_EMITIDA_A_MAO.md` |
| G-EMAIL-AUTH | O domínio que envia os e-mails da loja tem **SPF, DKIM e DMARC** configurados e verificados (no Resend e no DNS do domínio), com a política de DMARC pelo menos em `p=quarantine` depois de um período de teste em `p=none`. Sem isso, qualquer pessoa consegue mandar e-mail "da Infinity" (V-3) — e os e-mails da loja ensinam o cliente a confiar nesse remetente (pedido, estorno, código de acesso) | **Aberto** (domínio, hospedagem e Resend ainda não configurados — R-07). Item **manual** até existir uma checagem na prontidão: o dono ou o Arquiteto registra a verificação com data e responsável, no mesmo formato de `BACKUP_RESTORE`. Como conferir: o painel do Resend mostra o domínio como verificado, e `dig TXT <domínio>` (SPF), `dig TXT <seletor>._domainkey.<domínio>` (DKIM) e `dig TXT _dmarc.<domínio>` (DMARC) respondem |
| G-SEO | A loja só aparece no Google na abertura, de propósito, e o que aparece é o certo. **Fechada (hoje):** `SEARCH_INDEXING` ausente/`off` = toda página `noindex, nofollow` e `robots.txt` com `Disallow: /` (além do nginx da fase 0). **Na abertura (fase 3, junto com o passo "abrir ao público" de `IMPLANTACAO_SERVIDOR.md` §10):** `SEARCH_INDEXING=on` no `.env.production`, recriar o `app`, tirar o bloco FASE 0 do nginx, conferir `robots.txt`/`meta robots`/`sitemap.xml` e enviar o sitemap ao Search Console — roteiro e conferências em [`SEO.md`](../03-funcionalidades/SEO.md) §3. **1º deploy:** com a senha da porta, conferir que `robots.txt` (só `Disallow: /`), `sitemap.xml` (vazio) e o `meta robots` da Home (`noindex, nofollow`) saem fechados. Rollback: `SEARCH_INDEXING=off` + recriar o app | **IMPLEMENTADO / CI PENDENTE** (PR do SEO técnico; a trava existe e tem teste; abrir é decisão do dono, na fase 3). **Pendência de documentação:** `IMPLANTACAO_SERVIDOR.md` §5 (frase "não há chave no app") e §10 ainda não citam `SEARCH_INDEXING` — atualizar depois do #107. Textos legais e dados de Empresa pendentes mantêm as páginas institucionais em `noindex` até serem preenchidos |
| G-SUPPORT | Cliente consegue pedir ajuda (atendimento + contato) e é avisado | **Parcial**: atendimento pronto; e-mail real e contato da loja faltam (ao menos WhatsApp ou e-mail configurado: o aviso "nota fiscal sob pedido" manda o visitante sem conta para esses canais — PR #35) |

## Checagem de produção (CDN, monitor e navegadores)
Itens que a revisão do código não pega; conferir **no ar**, com data e responsável, antes de abrir ao público (lições V-60, V-61 e V-62):
- [ ] **Monitor externo do `/api/health`** ativo e avisando o dono (passo a passo em [`IMPLANTACAO_SERVIDOR.md`](IMPLANTACAO_SERVIDOR.md), monitor externo). Em 23/10/2026 o servidor foi desligado duas vezes pelo provedor (cortes às 15:30 e 15:59, volta às 17:47): ficou de 1h48 a 2h17 fora do ar e ninguém foi avisado. Se o desligamento se repetir, avaliar troca de provedor ou plano.
- [ ] **Cloudflare não reescreve HTML:** *Email Address Obfuscation*, *Rocket Loader*, *Auto Minify* (HTML/JS/CSS, onde ainda existir), *Mirage*, *Server-side Excludes*, a injeção automática do *Web Analytics* e do *Zaraz* e qualquer regra ou Worker que reescreva HTML desligados. A reescrita quebra a hidratação do React e some com linhas da tela (a lista de `/admin/orcamentos`, 24/10/2026). Depois de **cada** mudança no CDN, abra uma tela com e-mail visível (orçamentos, pedidos).
- [ ] **Bateria com extensões comuns:** loja (produto, carrinho, checkout, promoção) e painel abertos com AdBlock/uBlock ligado, com gerenciador de senhas e com tradutor automático; nada some nem quebra. Faz parte da bateria final.

## Backup / restore plan
- **Backup fora do PC (R-04, [`R-04_BACKUP_FORA_DO_PC.md`](R-04_BACKUP_FORA_DO_PC.md)):** serviço `backup` do compose, uma vez por dia depois de `BACKUP_HOUR`
  (Brasília): banco numa foto só (`pg_dump --snapshot`, contagens na mesma foto) + anexos/documentos (volume `private`) + imagens locais
  (volume `uploads`, quando não há S3/R2), num pacote cifrado com a chave **pública** do dono (o servidor não abre os backups) e enviado ao
  destino (`s3` S3-compatível com `Content-MD5` e `If-None-Match: *` — o **app** não grava por cima de um nome existente; quem tem a
  credencial grava, sem o cabeçalho —, ou `gdrive` só com o escopo `drive.file`), com retenção 14 diários / 8 semanais / 12 mensais e
  auditoria `backup.offsite.*` (com o `keyId` da chave, o total de linhas e o hash da marca de prova). **Quem protege as cópias contra
  quem invadir o servidor é o provedor, não o app:** no `s3`, bucket só para backup com **versionamento + bloqueio de objeto**
  (retenção ≥ 30 dias, modo *compliance*) e credencial sem apagar versões nem mudar o bucket, conferidos e declarados
  (`BACKUP_PROTECTION_DECLARED_AT` + `_BY`; sem isso, BLOQUEADO); o que o invasor grava vira versão nova e a restauração lista as
  versões e recusa seguir sem `--versao` quando há mais de uma, quando a atual é um marcador de exclusão ou quando não consegue
  listar (credencial de leitura, só no PC do técnico: `GetObject`, `GetObjectVersion`, `ListBucket`, `ListBucketVersions`); a regra
  de ciclo de vida não expira versões não atuais antes de 12 meses. O `gdrive` não tem bloqueio: quem tem o token apaga as cópias do app → a prontidão fica em AVISO (risco aceito
  pelo dono, R-137).
- Banco antes de migration: no servidor, o backup cifrado (`pnpm ops:backup-offsite`) ou o `pg_dump` do roteiro de `IMPLANTACAO_SERVIDOR.md`. O `scripts/ops/backup.sh` (sem cifra) é só de desenvolvimento e recusa produção/homologação (R-149, B-2).
- Segredos: fora do backup de dados; guardados no cofre do provedor + cópia offline do dono. A chave PRIVADA do backup é gerada no
  computador do dono, **fora da pasta do projeto** (`ops:backup-keygen` recusa caminho dentro de um repositório git; `*.chave-backup` e
  `*.ibk` bloqueados no `.gitignore`, `.dockerignore` e `export.sh`), com senha gerada (ou própria de 16+); duas cópias + senha no
  gerenciador de senhas, nunca no servidor, nem na mesma conta do destino.
- **Prova de restore (gate, trimestral), no computador do dono/técnico — nunca no servidor:** `pnpm ops:backup-restore` num banco NOVO
  (de um usuário **comum** do PostgreSQL, dono do banco; superusuário ou membro de superusuário / `pg_execute_server_program` /
  `pg_*_server_files` ou com `CREATEROLE` é recusado) e numa pasta NOVA → mostra data, SHA-256 e `keyId` do pacote e pede **SIM** (Ctrl+C cancela e apaga
  o temporário) → decifra e confere (SHA-256 do dump e de cada arquivo) → `pg_restore --single-transaction` → compara as contagens de
  TODAS as tabelas com as da foto → imprime o **recibo**, com a marca que só existe dentro do manifesto cifrado. No servidor,
  `pnpm ops:backup-proof <recibo>` grava `backup.restore.verified` só se SHA, `keyId`, contagens e a marca baterem com um
  `backup.offsite.succeeded` da própria loja (data e contagens gravadas são as da auditoria, nunca as do recibo); depois
  `BACKUP_RESTORE_PROVEN_AT` (vale 92 dias). Trocar a `BACKUP_PUBLIC_KEY` invalida a prova (outra chave = nova prova). Para ir ao ar,
  ainda: app sobe sobre o banco restaurado (`/api/health`) e abrir um documento e um anexo restaurados. Ensaio:
  `docs/evidence/backup-fora-do-pc/`.

## Test strategy
1. Vitest (unit + banco `_test`) — portão de todo commit (contagem atual no CI).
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
Detectável hoje só por log/auditoria: checkout falhando (`[checkout] pedido`), pagamento (`[pagamento]`), webhook (`webhook mercadopago recusado`, `payment.webhook.amount_mismatch`), estorno (`refund.failed`), e-mail (`email.failed`), jobs (log JSON `status:error`). **Não há alerta** para a maioria deles (só os de dinheiro/segurança acima, quando o PR dos alertas entrar), nem taxa de erro, nem slow query. Mínimo para G-OBSERVABILITY: coletor de logs + alertas nas chaves acima + monitor externo de `/api/health`.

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
