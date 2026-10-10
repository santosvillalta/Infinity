import re
RR = "docs/06-riscos-e-bugs/RISK_REGISTER.md"
s = open(RR, encoding="utf-8").read()
def rep(old, new, count=1):
    global s
    assert s.count(old) == count, (old[:80], s.count(old))
    s = s.replace(old, new)
def row(rid):
    return next(l for l in s.split("\n") if l.startswith(f"| {rid} |"))
def append_last_cell(rid, extra):
    r = row(rid); assert r.endswith(" |"); rep(r, r[:-2] + extra + " |")

SRC = "revisão do sistema inteiro (10/10, `main` `a401ea6`)"
new_rows = [
"| R-83 | HIGH | **A prontidão (`pnpm ops:readiness`, o \"portão de go-live\") pode responder PRONTO sem fiscal, backup e alertas**: são 36 checagens e nenhuma cobre G-FISCAL (R-39), G-RECOVERY (R-04) nem G-OBSERVABILITY (R-23); o próprio `tests/db/ops.test.ts` chega a READY | " + SRC + ", prontidão A1; `src/modules/ops/readiness.ts` | o veredito documentado (`LAUNCH_READINESS.md`) é NÃO PRONTO; a homologação do MP (R-06) bloqueia enquanto `MP_HOMOLOGATED_AT` não for declarado | checagem `FISCAL` sempre BLOQUEADA até o Stage 27 existir; backup com restore provado e alertas como gates declarados por data (modelo do `MP_HOMOLOGATED_AT`) |",
"| R-84 | MEDIUM | **A identidade do runtime não é conferida**: a prontidão e as guardas de produção dependem de `NODE_ENV`/`APP_ENV` do processo. Com `APP_ENV=staging-demo` (como na demonstração) ou `NODE_ENV=development` (valor do `.env.example`) num servidor de produção, a prontidão sai PRONTO (com avisos) e o worker roda como \"não produção\". O Checkout Pro **aceita `MP_EXPECTED_ENVIRONMENT=homologation` em runtime de produção** (só a prontidão bloqueia): com token real, venda real sem K1/K6 provados (parente do R-81). Scripts de demonstração/E2E que mexem em preço e estoque e criam equipe com senhas públicas (`scripts/e2e/prepare-db.ts`, `scripts/e2e/seed-attention.ts`, `scripts/dev/publish-demo.ts`, `scripts/dev/import-spreadsheet-demo.ts`, `scripts/dev/seed-cart.ts`) só são barrados por `assertNotProduction`, sem exigir banco `_test` | " + SRC + ", prontidão A2 (sondas P1/P2); `readiness.ts:127`, `src/lib/runtime-guard.ts`, `checkout-sessions.service.ts:64,86,178` | a prontidão bloqueia `production` sem K1/K6; demonstração isolada (`_test`, `staging-demo`) | checagem `RUNTIME` BLOQUEADA salvo `NODE_ENV=production` e `APP_ENV` vazio; `checkoutProSetup` recusa `homologation` quando `isProductionRuntime()`; `.env.production.example` com `NODE_ENV=production`; scripts exigem banco `_test` |",
"| R-85 | MEDIUM | **O app sobe em produção com segredo público ou fraco**: `config/env.ts` só confere se `AUTH_SECRET` e `APP_ENCRYPTION_KEY` existem; aceita o `AUTH_SECRET` de exemplo do repositório (`.env.example`) e `APP_ENCRYPTION_KEY=\"x\"` → sessão do Auth.js e permissões assinadas de pedido e orçamento (R-71, R-77) forjáveis | " + SRC + ", prontidão A3 (sonda P5); `config/env.ts:103-112` | a prontidão bloqueia segredos curtos, mas o app sobe | na subida (mesmo gancho do R-52), recusar segredo com menos de 32 caracteres ou conhecido e chave que não decodifique para 32 bytes; `AUTH_SECRET=\"\"` no exemplo |",
"| R-86 | MEDIUM | **Religar a cobrança direta é só AVISO na prontidão**: com `PAYMENT_DIRECT_CHARGE_ENABLED=true`, Checkout Pro desligado e MP configurado, sai PRONTO (com avisos) → volta o R-42 e um caminho de pagamento que o dono decidiu não ter | " + SRC + ", prontidão A4 (sonda P3); `readiness.ts:152` | cobrança direta desligada por padrão; religar exige antes a trava do frete do R-73 (acompanhamento) | BLOQUEADO em runtime de produção |",
"| R-87 | MEDIUM | **Checkout SEM login com o e-mail de uma conta confirmada altera a conta**: sobrescreve nome e telefone (sem auditoria `customer.profile_updated`), salva o endereço de quem comprou como padrão, o pedido aparece em \"Minha conta\" da dona do e-mail com destinatário, endereço e observação de quem comprou, e ela passa no controle de \"Pagar\" (a mercadoria iria para o endereço do outro); o próximo checkout dela vem com o nome e o telefone do outro. Variante acidental: e-mail digitado errado expõe o endereço de quem errou. Mesma classe do R-72 | " + SRC + ", acesso A1 (teste-sonda); `src/modules/checkout/checkout.service.ts:151-157,254-256` | nenhuma | **Decisão do dono (10/10, ~20:10 UTC):** checkout sem login nunca altera `customers`/`addresses` de cliente existente (dados só no pedido); na conta, o pedido aparece **marcado \"feito sem entrar na conta\", sem endereço, observação nem botão Pagar** (quem comprou paga pelo link do pedido). Rito completo (checkout e dados pessoais) |",
"| R-88 | MEDIUM | **Sem teto acumulado de tentativas de código por e-mail**: cada login com senha certa em conta não confirmada emite código novo; os limites são só por código (5 tentativas) e por IP (sem política, nenhum — R-52). Em 15 min: 31 códigos e 150 palpites. Em dias, alguém assume uma conta: ≈35% em 30 dias num e-mail sem cadastro; ≈8%/mês num e-mail de quem comprou como visitante (passa a ver histórico, endereços e documentos fiscais). Vale também para redefinição de senha e consulta de pedido | " + SRC + ", acesso A2 (teste-sonda); `src/modules/customers/customer-auth.service.ts:117-134,195-199,222-228` | limite por código; limite por IP confiável (com política) | **Decisão do dono (10/10, ~20:10 UTC): teto de 10 tentativas erradas por e-mail e finalidade em 24 h** (soma durável), depois nenhum código vale até a janela acabar (mensagem + WhatsApp); não emitir código novo a cada login quando há um recente; teto diário de e-mails de código por endereço. Rito completo (acesso) |",
"| R-89 | MEDIUM | **A página do pedido convida a pagar de novo com uma cobrança já em andamento**: `deliverableUrl` só olha estado e prazo da sessão; com Pix pendente, cartão `in_process` ou cobrança aprovada retida (`held_method`, ex.: saldo do MP — K8), a página ainda mostra \"Continuar no Mercado Pago… é o mesmo pagamento, não gera outro\". Se o cliente pagar de novo e as duas aprovarem → exceção `order_already_paid` e cobrança em dobro; estorno só no painel do MP (A-10). Se o MP deixa cobrar de novo a mesma preferência é DEPENDÊNCIA DE HOMOLOGAÇÃO (CP-05) | " + SRC + ", pagamento 1 (reproduzido localmente); `checkout-sessions.service.ts:185-187,453-460`; `src/components/store/checkout-pro-box.tsx:34-36`; o E2E `tests/e2e/checkout-pro.spec.ts:71-75` afirma o comportamento | exceção visível de segunda aprovação; nenhum estorno automático | **antes da homologação real:** não entregar o link enquanto houver cobrança ligada `pending`/`in_analysis`/`approved` ou retida; texto \"se já pagou, não pague de novo\" + \"Verificar agora\"; inverter o E2E. Muda texto da tela: aprovação visual do dono |",
"| R-90 | MEDIUM (operação) | **Pedido sem saída quando a sessão do Checkout Pro vence ou fica desconhecida**: (a) `term_elapsed` (cliente demorou mais de 30 min): não há link novo (K2) nem registro de pagamento manual — o único caminho para `paid` é `settleApprovedPayment`, e a expedição exige pedido pago; o `CHECKOUT_PRO.md` e o rótulo do painel (`config/checkout-pro.ts`, `term_elapsed`) mandavam \"combinar o pagamento manualmente… registrando no pedido\", o que não existe; (b) `unknown` sem preferência: o cancelamento é recusado e o banco proíbe `unknown → failed`, sem ação humana → o pedido nunca pode ser cancelado (com o R-46, todo pedido que clicar em Pagar com o MP recusando a preferência fica parado) | " + SRC + ", pagamento 3 | a reserva de estoque expira (R-37/R-40); pendência visível no painel e na prontidão (`CHECKOUT_PRO_PENDING`) | **Decisão do dono (10/10, ~20:10 UTC): por ora, cancelar e refazer** — `term_elapsed`: cancelar o pedido e o cliente refaz; `unknown`: o cliente refaz e o pedido antigo fica parado e visível. Procedimento corrigido no `CHECKOUT_PRO.md` §9; o rótulo do painel muda no PR deste risco (texto). Ação humana com prova (conferir pagamento pelo número no MP) só depois da homologação, com revisão financeira |",
"| R-91 | LOW | Corrida entre cancelar o pedido e abrir o Checkout Pro: `payments.service.ts:777` lê as sessões fora da trava e a transação (796-801) reconfere só `payments` → uma sessão aberta no meio fica com link pagável em pedido cancelado (não entra em `checkoutSessionAttentionCounts`); se pago, `paid_on_cancelled_order` | " + SRC + ", pagamento 2 (bug confirmado) | exceção visível | sob o `FOR UPDATE` do pedido, reler as sessões e recusar `creating`/`unknown` ou sessão nova (como `UNCONFIRMED_CREATION` da cobrança direta) |",
"| R-92 | LOW | Notificação do MP consumida sem efeito: (a) cobrança ligada e gateway do Checkout Pro indisponível (token ausente ou rotacionado) → `checkout-charges.service.ts:313` devolve `not_configured` e `payments.service.ts:578` grava `processedAt` e responde 200 (o MP não reenvia); (b) merchant order com falha parcial de consulta marcada como processada (`payments.service.ts:652`). Contradiz `CHECKOUT_PRO.md` §7 | " + SRC + ", pagamento 4 ((a) bug confirmado; (b) por leitura) | a consulta periódica recupera (até 85 dias) | `not_configured` em recurso conhecido, ou merchant order com erros, → 500 sem `processedAt` |",
"| R-93 | LOW (latente) | Kit em pedido de ORÇAMENTO: a conversão (`checkout.service.ts:385-393`) reserva o próprio kit, sem expandir os componentes como o `placeOrder` (`:264-277`) → kit sem encomenda falha com erro bruto do banco (23514); kit sob encomenda baixa o kit e nunca os componentes. Hoje não ocorre: kits sem composição cadastrada (B5–B7) | " + SRC + ", pagamento 5 (bug confirmado) | kits sem composição não são vendáveis | usar a mesma expansão de componentes do checkout |",
"| R-94 | LOW | Worker em laço único com trava de 10 min: `src/jobs/runner.ts:43-55` segura `pg_try_advisory_xact_lock` numa transação interativa de 10 min enquanto o job usa o `db` global. Com o MP lento (timeout de 20 s), o job `checkout-pro` pode passar disso → a transação expira, a trava solta com o job rodando e um segundo worker (deploy sobreposto) roda o mesmo job; enquanto isso, expiração de reservas, conciliação de estornos e consultas esperam | " + SRC + ", pagamento 6 e prontidão A8 (por leitura) | claims e intervalo por item; dinheiro protegido pela checagem de atualidade | limite de tempo por rodada (ou worker separado para o Checkout Pro); teste com job lento |",
"| R-95 | LOW | Enumeração por tempo de resposta: consulta de pedido (8,7 ms × 1,9 ms), \"esqueci a senha\" (7,5 × 1,5) e cadastro (18,4 × 27,9) — só o caso positivo grava antes de responder; revela se um e-mail é cliente e se o pedido N é daquele e-mail. O orçamento (SEC-01, R1) já foi corrigido assim; o `PROJECT_CONTEXT.md` afirmava neutralidade | " + SRC + ", acesso A3 (medido no serviço); `customer-auth.service.ts:166-176,249,334` | respostas com o mesmo conteúdo; limites por e-mail e IP | responder antes e emitir em segundo plano, como `requestQuoteListCode` |",
"| R-96 | LOW | \"Sair\" não apaga as permissões de pedido (`src/lib/customer-session.ts:27-31`, `entrar/actions.ts:69-72`), e o checkout logado também emite a permissão portadora (`checkout/actions.ts:115`) → num computador compartilhado, `/pedido/<uuid>` do histórico ainda mostra nome, endereço e pagamento, e libera pagar/verificar, por até 90 dias; a sessão de consulta de orçamentos (24 h) também fica | " + SRC + ", acesso A4 | permissão assinada e com prazo (R-71) | o logout apaga `infinity_orders` e revoga a sessão de consulta; o checkout logado não emite a permissão |",
"| R-97 | LOW (latente, só com S3/R2) | CSP fixada no build: `next.config.ts:14` lê `S3_PUBLIC_URL` no `next build`, e o `Dockerfile:33-37` só repassa `NEXT_PUBLIC_SITE_URL` → com S3/R2, as fotos dos produtos são bloqueadas pelo navegador | " + SRC + ", prontidão A5 (conferido no `routes-manifest.json`) | armazenamento local hoje | `ARG S3_PUBLIC_URL` no build da imagem, ou CSP em runtime |",
"| R-98 | LOW | Ordem de subida no `docker-compose.prod.yml` (`:24-43`): `app` e `worker` não esperam o `migrate` terminar | " + SRC + ", prontidão A7 | o `migrate` costuma terminar antes; a prontidão acusa migrations pendentes | `depends_on: migrate: condition: service_completed_successfully` |",
]
r82 = row("R-82")
rep(r82 + "\n", r82 + "\n\n## Adicionados em 10/10/2026 (revisão do sistema inteiro, `main` `a401ea6`)\nTrês revisores independentes (pagamento ponta a ponta; acesso e dados pessoais; prontidão e produção), com testes-sonda temporários fora do repositório. Vereditos: pagamento APROVADO COM RISCO RESIDUAL DOCUMENTADO (condição: este registro); acesso e prontidão BLOCKER DE PRODUÇÃO (a `main` pode ficar; o lançamento espera R-83 a R-88).\n\n| ID | Sev. | Risco | Evidência | Mitigação atual | Próxima ação |\n|---|---|---|---|---|---|\n" + "\n".join(new_rows) + "\n")

# ID table
blk = next(l for l in s.split("\n") if l.startswith("| bloco 71–90 |"))
rep(blk, blk.replace("; **próximo livre: R-83** |", "; R-83 – R-90 (revisão do sistema de 10/10). **Faixa esgotada** |"))
rep("| bloco 91–100 | próximo trilho | livre |",
    "| bloco 91–110 | riscos da `main` (continuação da 71–90) | R-91 – R-98 (revisão do sistema de 10/10); **próximo livre: R-99** |\n| bloco 111–120 | próximo trilho | livre |")

# summary
rep("| HIGH | 7 (R-01 mitigado no código; aguarda configuração de produção) | R-01 … R-09",
    "| HIGH | 8 (R-01 mitigado no código; aguarda configuração de produção) | R-83 (prontidão sem fiscal, backup e alertas — revisão do sistema de 10/10); R-01 … R-09")
mrow = next(l for l in s.split("\n") if l.startswith("| MEDIUM | 26 |"))
rep(mrow, mrow.replace("| MEDIUM | 26 |", "| MEDIUM | 33 |").replace("R-81 (demonstração local) ", "R-81 (demonstração local), R-84 – R-90 (revisão do sistema) "))
lrow = next(l for l in s.split("\n") if l.startswith("| LOW | 26 |"))
assert lrow.endswith("R-74 – R-80, R-82 |")
rep(lrow, lrow.replace("| LOW | 26 |", "| LOW | 34 |").replace("R-74 – R-80, R-82 |", "R-74 – R-80, R-82; R-91 – R-98 (revisão do sistema) |"))
rep("(original, trilho do orçamento R-51 – R-59 e 71–90)", "(original, trilho do orçamento R-51 – R-59, 71–90 e 91–110)")

# status fixes on existing rows
r06 = row("R-06")
rep(r06, r06.replace("MP e segredo do webhook BLOCKED; cartão desativado na UI (\"ainda não está disponível\")",
                     "MP e segredo do webhook BLOCKED; a loja só cobra pelo Checkout Pro (página do MP), que não vende online até K1/K6 (`CHECKOUT_PRO.md`)")
            .replace("Homologar Pix/boleto no sandbox MP com domínio HTTPS real",
                     "Homologar o Checkout Pro (contas de teste, CP-01…; K1/K6 e evidência de K2–K8) com domínio HTTPS real — `HOMOLOGACAO_R06.md`"))
append_last_cell("R-04", "; na topologia de referência o backup nem roda: a imagem `tools` não tem `pg_dump` e o `db` do `docker-compose.prod.yml` não expõe porta nem tem serviço/agendamento de backup (" + SRC + ", prontidão A6)")
r16 = row("R-16")
rep(r16, r16.replace("`src/lib/admin-action.ts:19`, `orcamento/actions.ts:22`, `p/[slug]/actions.ts:37`",
                     "`src/lib/admin-action.ts:19`, `p/[slug]/actions.ts:36` (o `orcamento/actions.ts` já loga só o nome do erro — " + SRC + ")"))
append_last_cell("R-26", "; em 10/10 (37 migrations) o diff tinha 170 comandos (68 `DROP DEFAULT`, 35 pares de FK, 13 índices, `DROP COLUMN search_vector`), não reclassificados contra a lista do `banco.md`; o `banco.md` mandava corrigir deriva com `db:migrate:dev`, que derrubaria `search_vector` e os índices trigram — corrigido para \"migration SQL à mão\" (" + SRC + ", prontidão A9)")
r37 = row("R-37")
rep(r37, r37.replace("| R-37 | HIGH → **RESOLVIDO NO CÓDIGO (29/09/2026); fechamento definitivo = CI Linux real verde no PR da branch `claude/hardening-payment-creation`** |",
                     "| R-37 | HIGH → **RESOLVIDO NO CÓDIGO e integrado à `main`** (PR #4, `3f41054`, CI pós-merge verde run 36648354392); pendente só o que depende de R-06 |")
             .replace("| Registrar o run do CI do PR; homologar", "| Homologar"))
append_last_cell("R-40", "; **latente** desde o Checkout Pro: vale só para a cobrança direta (desligada); o Checkout Pro já envia `date_of_expiration` (`mercadopago-checkout-pro.ts`) — " + SRC)
append_last_cell("R-46", "; consequência (R-90): sessão `unknown` sem preferência impede cancelar o pedido")
append_last_cell("R-54", "; **sem efeito hoje**: desde o SEC-01B `requestQuoteAccessCode`, `verifyQuoteAccessCode` e `addQuoteGrant` não têm chamador em `src/` (só testes); a aceitação do cookie antigo (`grantMatches` em `quoteAccessVia`, ramo `legacy` em `orcamento/page.tsx`) é superfície morta que pode sair (" + SRC + ", acesso A5)")
append_last_cell("R-55", "; a action medida não existe mais desde o SEC-01B; o caminho atual (`verifyQuoteListCode`) não foi medido (" + SRC + ")")
append_last_cell("R-78", "; o CI também não roda o verificador de links (`scripts/dev/check-doc-links.py`), a checagem de deriva, os scripts de rollback nem `pnpm audit` (" + SRC + ", prontidão A9)")
open(RR, "w", encoding="utf-8").write(s)

# CHECKOUT_PRO.md §9
p = "docs/04-pagamentos/CHECKOUT_PRO.md"
c = open(p, encoding="utf-8").read()
old1 = ("     nada aparecer, conferir no painel do Mercado Pago pela referência `INFS-…`; NÃO gerar outro link (não existe botão para\n"
        "     isso); combinar com o cliente o pagamento manual fora da loja, registrando no pedido. Substituição automática só depois de\n"
        "     K2 + política aprovada para pagamentos tardios e cobranças adicionais.\n")
new1 = ("     nada aparecer, conferir no painel do Mercado Pago pela referência `INFS-…`; NÃO gerar outro link (não existe botão para\n"
        "     isso). **Não existe registro de pagamento manual no pedido** (o único caminho para \"pago\" é a cobrança aprovada e\n"
        "     consultada por id; a expedição exige pedido pago). Procedimento real (decisão do dono, 10/10; R-90): *prazo vencido* →\n"
        "     cancelar o pedido e o cliente refaz; *criação não confirmada* (`unknown` sem preferência) → hoje o pedido NÃO pode ser\n"
        "     cancelado: o cliente refaz o pedido e o antigo fica parado e visível. Ação humana com prova e substituição automática\n"
        "     só depois da homologação (K2) e de política aprovada para pagamentos tardios e cobranças adicionais.\n")
assert c.count(old1) == 1; c = c.replace(old1, new1)
old2 = "  4. *Segunda aprovação:* exceção \"Cobrança no Mercado Pago sem vínculo\" já existente — estornar pelo painel do pedido.\n"
new2 = ("  4. *Segunda aprovação:* exceção \"Cobrança no Mercado Pago sem vínculo\" já existente — estornar **no painel do Mercado Pago**\n"
        "     (A-10: o servidor recusa estorno de Checkout Pro); a conciliação reflete o estorno no pedido.\n")
assert c.count(old2) == 1; c = c.replace(old2, new2)
open(p, "w", encoding="utf-8").write(c)

# banco.md
p = "docs/02-arquitetura/banco.md"
b = open(p, encoding="utf-8").read()
old = "Qualquer diferença FORA desta lista é deriva: gere uma nova migration com `pnpm db:migrate:dev --name <mudança>` — nunca edite migrations já aplicadas."
new = ("Qualquer diferença FORA desta lista é deriva: corrija com uma migration nova **escrita à mão em SQL** (como todas desde a `init`) — "
       "nunca edite migrations já aplicadas e **nunca gere a correção com `pnpm db:migrate:dev`/`prisma migrate dev`**: o diff do Prisma não "
       "conhece o que só existe no SQL (`search_vector`, trigram, triggers, índices parciais) e geraria uma migration que os DERRUBA. "
       "Em 10/10/2026 (37 migrations) o diff tinha 170 comandos (68 `DROP DEFAULT`, 35 pares de FK, 13 índices, `DROP COLUMN search_vector`), "
       "ainda não reclassificados contra a lista acima (contada em 28/09, com 20 migrations) — R-26.")
assert b.count(old) == 1; b = b.replace(old, new)
open(p, "w", encoding="utf-8").write(b)
print("ok")
