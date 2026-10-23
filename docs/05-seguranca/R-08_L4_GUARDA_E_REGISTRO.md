# R-08, PR-L4 — guarda e limpeza automática, registro dos pedidos, teto do backup (desenho ANTES do código)

> [Índice da documentação](../README.md) › **Segurança** · parte 5 da LGPD. Desenho geral e decisões do dono:
> [`R-08_LGPD_DIREITOS_DO_TITULAR.md`](R-08_LGPD_DIREITOS_DO_TITULAR.md) (§4.7, §6 linha PR-L4, §8 D-3/D-5/D-6/D-11/D-12; o PR-L2 está no §14).
> 23/10/2026 · Arquiteto · base `main` `c8bef9a`. Escrito **antes** do código (regra do `CLAUDE.md`: apaga dado pessoal, cria migration e
> tela do painel). Alto risco: `infinity-reviewer` + `infinity-financial-review` (toca pedido e o "pago") + `infinity-security-review`.

## 0. Resumo para o dono

- **Limpeza automática:** uma vez a cada 6 horas o sistema procura o que já passou do prazo que você decidiu (D-3, D-5, D-6, D-12) e
  apaga ou deixa sem os dados da pessoa. Ele **nunca** mexe em pedido com pagamento ou estorno em dúvida, nem antes de 5 anos no que
  o fisco exige. Cada rodada faz no máximo um lote (o resto fica para a próxima) e anota na auditoria **quanto** fez, sem nome nem e-mail.
- **Ensaio:** `pnpm ops:privacy-retention --ensaio` mostra quanto **seria** limpo, sem mudar nada. Dá para rodar de verdade num lote
  pequeno (`--lote 5`) antes de deixar o automático trabalhar.
- **Registro dos pedidos de privacidade (tela nova no painel, "Pedidos de privacidade"):** quem pediu (o e-mail **mascarado**, `a***@…`),
  o quê, quando, o prazo (15 dias) e a situação. Só o Administrador vê e mexe, e cada registro ou mudança pede o código do celular de
  novo (o mesmo padrão do 2FA). Os comandos de exportar e de anonimizar passam a anotar sozinhos nesse registro.
- **Backup no máximo 12 meses (D-11):** a prontidão **bloqueia** a abertura se a configuração deixar um backup passar de 12 meses.
- **E-mail na auditoria:** daqui para a frente, o registro "e-mail enviado" guarda só o e-mail **mascarado** (G-16, o antigo "PR-L0b").
- **IP do login do cliente (D-12):** o código fica pronto, mas **desligado**: a política publicada diz "avisaremos antes de começar". Você
  publica o parágrafo novo e **só depois** o técnico liga a chave `CUSTOMER_LOGIN_IP_LOG=on` (a prontidão lembra).

## 1. O que entra

| # | Item | Onde | Decisão |
|---|---|---|---|
| 1 | Job `privacy-retention` (a cada 6 h, trava própria) + comando `pnpm ops:privacy-retention` (ensaio, lote) | `src/modules/privacy/privacy-retention.service.ts`, `src/jobs/runner.ts`, `scripts/ops/privacy-retention*.ts` | §4.7, D-3, D-5, D-6, D-12 |
| 2 | `privacy_requests` + tela `/admin/privacidade` + os comandos L1/L2 gravando nele | `privacy-requests.service.ts`, `src/app/(admin)/admin/privacidade/`, `privacy-export-cli.ts`, `privacy-anonymize-cli.ts` | G-12, D-8 |
| 3 | Teto de 12 meses do backup na prontidão (`BACKUP_RETENTION_MAX`) e no `backup.sh` | `src/modules/backup/config.ts`, `backup.service.ts`, `readiness.ts`, `scripts/ops/backup.sh` | D-11, G-18 |
| 4 | PR-L0b: `after.to` mascarado em `email.sent.*` (pedido e lembrete) daqui para a frente | `notifications.service.ts` | G-16 |
| 5 | IP + hora do login de cliente (`customer_login_events`), desligado por padrão | `customer-auth.service.ts`, `config/env.ts`, `readiness.ts` | D-12, G-17 |

Migration **`20261028220000_privacy_retention`** (tabelas `privacy_requests` e `customer_login_events`, permissão `privacy.manage`) e
rollback `docs/rollback/20261028220000_privacy_retention.down.sql`, ensaiado num `_test` com dados.

## 2. A limpeza: o que, quando, como (o §4.7 concretizado)

Todos os prazos levam **+7 dias de folga** (`RETENTION_MARGIN_DAYS`): nada sai no dia exato. O prazo é medido pela data **no próprio dado**
(criação, vencimento, encerramento), então um banco restaurado de um backup (até 12 meses, D-11) volta a ser limpo na rodada seguinte — a
limpeza por prazo **não precisa de lápide**. Só a categoria 1, que usa a anonimização inteira do PR-L2, cria lápide (e a lista de fora é
exportada no fim da rodada, como no comando do L2).

| # | Categoria | Quando sai | O que acontece | Nunca toca |
|---|---|---|---|---|
| 1 | **Comprador sem conta** (`customers.is_guest`) | 6 meses (D-6) sem nenhuma atividade (cadastro, pedido, orçamento, conversa, pós-venda) **e** sem pedido com dinheiro — ou com todo pedido com dinheiro já fora da guarda fiscal (cat. 5) | a **mesma** anonimização do PR-L2 (`resolveSubject` → `anonymizationBlockers` → `applyAnonymization`, sob as mesmas travas), auditoria `privacy.anonymized` com `via: "guarda"`; lápide e lista de fora. Os pedidos dele (sem dinheiro, ou já fora da guarda fiscal) também perdem a foto do cliente, o endereço e as notas, como na categoria 5 | quem tem conta; quem tem qualquer pré-condição do §14.3 (cobrança, estorno, disputa, pós-venda aberto…): fica para a próxima rodada |
| 2 | **Orçamento que não fechou** | 12 meses depois de vencer (D-6): status fora de `accepted`/`converted`, sem pedido, e `greatest(valid_until, updated_at, created_at)` mais velho que o prazo | os mesmos campos que o L2 limpa num orçamento sem pedido (nome, telefone, documento, empresa, CEP, mensagem) + e-mail → anonimizado aleatório; fotos (arquivo **antes**, linha depois); códigos de acesso do orçamento apagados | orçamento aprovado, convertido ou com pedido; a conta do titular |
| 3 | **Conversa encerrada** | 2 anos depois de encerrada (D-6): `support_cases.status = 'resolved'` e `coalesce(resolved_at, last_message_at)` mais velho que o prazo | mensagens **do cliente** → "[removido a pedido do titular]" pela exceção estreita do trigger do L2 (flag `infinity.privacy_anonymize`); anexos do cliente (arquivo antes, linha depois) | mensagens da equipe (o trigger não deixa, e o L2 também as mantém); conversa aberta |
| 4 | **Pós-venda encerrado** | 2 anos depois de encerrado (D-6): status fora de `ACTIVE_AFTER_SALES` e `updated_at` mais velho que o prazo | `details` (texto do cliente) → o marcador; fotos (arquivo antes, linha depois) | `internal_note` (equipe, defesa), o motivo estruturado, a devolução, o estorno e a etiqueta (guarda fiscal, cat. 5) |
| 5 | **Pedido fora da guarda fiscal** | fim do 5º ano depois do ano da venda (D-3: venda em 2026 → sai em 01/01/2032) | foto do cliente → "Cliente removido", e-mail anonimizado, telefone e documento nulos; endereço → destinatário "Cliente removido", rua "[removido]", número, complemento, bairro e CEP limpos (cidade e UF ficam: estatística); `notes_customer`/`notes_internal` → nulos; documentos do pedido e etiqueta reversa (arquivo antes, linha/chave depois) | pedido com **qualquer** pré-condição de dinheiro do §14.3 (`anonymizationBlockers` só com aquele pedido): cobrança desconhecida, estorno em andamento, disputa, exceção aberta, pago e não entregue |
| 6 | **IP do login do painel** | 6 meses + 30 dias (D-5) | `admin_sessions.ip` e `audit_logs.ip` das ações `auth.%` → nulo | o resto da auditoria (prova de dinheiro, R-38/R-04) |
| 7 | **IP do login de cliente** | 6 meses (D-12) | linhas de `customer_login_events` apagadas | — |
| 8 | **E-mail completo antigo na auditoria** (G-16) | já | `after.to` das `email.sent.*` que ainda têm o e-mail inteiro → a máscara (`a***@dominio`) | o que é lido como prova (`refund.*`, `order.placed`, `email.sent.quote_notice`, `quote.requested`): nenhum desses tem `to` |
| — | Estatística | 13 meses | já existe (`purge-analytics`) | — |

**Fora de propósito (de propósito):** o resto da auditoria (prova de dinheiro e do backup — o prazo dos "registros de segurança" continua
"ponto para o dono decidir" no texto da política); carrinhos (sem decisão); os pedidos do Mercado Livre (`channel_orders`, outro canal); o
próprio `privacy_requests` (é a prova de que a loja atendeu, art. 37: sem prazo decidido, fica).

### 2.1 Como a rodada é segura

- **Uma trava só:** o job entra no `runner` com `lockKey` próprio (`pg_try_advisory_xact_lock`), e o comando usa a **mesma** trava
  (`runWithLock`): o worker e o técnico nunca rodam juntos; a segunda cópia pula.
- **Uma transação por item**, em ordem de id, com o item **travado** (`FOR UPDATE`) e a condição **conferida de novo** dentro dela. Uma
  queda no meio deixa feito o que já foi feito e o resto para a próxima rodada: nada parcial dentro de um item.
- **Arquivos antes da linha** (categorias 2 a 5): o arquivo é apagado **primeiro**; só com "apagado" ou "não existe" (`ENOENT`) a linha
  sai na transação. Erro no armazenamento → o item fica para a próxima rodada, inteiro. Queda depois de apagar o arquivo e antes do
  commit → a próxima rodada acha o arquivo ausente e termina. Nenhum arquivo fica sem dono.
- **Idempotente:** a seleção exclui o que já foi limpo (nome "Cliente removido", e-mail anonimizado, marcador no texto, IP nulo).
- **Teto por rodada** (`RETENTION_BATCH`: 100 itens por categoria; 5 000 linhas nas categorias 6 a 8): um lote grande vira várias rodadas;
  a auditoria diz quantos **restam**.
- **Relógio:** a rodada compara a hora do app com a do banco (`now()`); diferença acima de 5 minutos → **recusa** (auditoria
  `privacy.retention.refused`, motivo "relógio") e não muda nada. Com a folga de 7 dias, um relógio adiantado em até 7 dias não apaga
  antes do prazo. Os dois relógios (app e banco) adiantados juntos em mais de 7 dias continuam sendo risco (§7).
- **Registro:** `privacy.retention.run` com as contagens de cada categoria, o que restou, os itens adiados (pré-condição ou arquivo preso) e
  se foi ensaio. Nunca nome, e-mail, número de documento nem texto.

## 3. Registro dos pedidos (`privacy_requests`) e a tela

**Tabela:** `id`, `number` (mostrado como `LGPD-<n>`), `kind` (`confirmation`, `access`, `export`, `correction`, `anonymize`, `other`),
`channel` (`email`, `panel`, `terminal`, `account` — o L3 usa `account`), `subject_ref` (HMAC do e-mail, `auditEmailRef("privacy_request", …)`),
`subject_mask` (`a***@dominio`), `customer_id`, `received_at`, `due_at` (recebido + 15 dias, R-08 §1), `status` (`open`, `in_progress`,
`done`, `refused`, `cancelled`), `done_at`, `detail` (JSON escrito **só pelo sistema**: contagens, motivos com número do pedido), quem
registrou (`created_by_user_id` ou o operador do terminal), `created_at`, `updated_at`.

**Sem o e-mail real:** o registro sobrevive à anonimização (é a prova do atendimento). Guardar o e-mail desfaria a anonimização; por isso
só a máscara e o HMAC (comparação **exata** do e-mail normalizado pelo HMAC, nunca `ILIKE`/`contains` — V-55). **Sem texto livre da equipe:**
nada que alguém digite (e que pudesse ter nome ou CPF) entra no registro.

**Tela `/admin/privacidade`** (grupo Atendimento): lista com número, o quê, canal, quem pediu (mascarado), recebido, prazo ("vence em N dias"
ou "atrasado"), situação; filtro "em aberto / todos"; formulário "Registrar pedido" (e-mail do titular, o quê, data de recebimento) e, por
linha, "mudar a situação". Permissão nova **`privacy.manage`** (só o papel `admin`: D-8, o dono atende); a página checa no servidor; as duas
ações pedem o **código do celular** de novo (`requireStepUp`, chaves `privacy.request_create` e `privacy.request_status` com `stepUp`) e
entram no painel de impacto (`ADMIN_ACTIONS`/`ACTION_IMPACT`). O e-mail digitado vai por `POST` (estado do formulário), nunca na URL.

**Os comandos gravam nele:** `ops:privacy-export` e `ops:privacy-anonymize` aceitam `--pedido LGPD-<n>`: o comando confere, **antes de
qualquer coisa**, que o pedido existe, está aberto e é **do mesmo e-mail** (HMAC igual); senão recusa sem mudar nada (um número trocado
nunca exporta nem anonimiza a pessoa errada). No fim, atualiza a situação (`anonymize` → `done`; recusa → continua aberto, com os motivos
em `detail`; exportação → `in_progress` com a data do arquivo: o dono marca "atendido" depois de enviar). Com `--pedido` em texto livre
(como hoje), o comando cria uma linha nova no registro (canal `terminal`), **sem** guardar o texto livre (ele já vai para a auditoria, R-138
item 4). A anonimização automática (categoria 1) **não** cria pedido (não houve pedido do titular).

## 4. Teto de 12 meses do backup (D-11, G-18)

Nova verificação `BACKUP_RETENTION_MAX` na prontidão (BLOQUEIA em produção; aviso fora dela):
- **modo `app`** (o comando apaga): a política configurada não pode guardar mais de 12 meses — `BACKUP_KEEP_DAILY` ≤ 365,
  `BACKUP_KEEP_WEEKLY` ≤ 52, `BACKUP_KEEP_MONTHLY` ≤ 12; no **Google Drive** o apagado vai para a lixeira (~30 dias, M-7 do R-04), então
  `BACKUP_KEEP_MONTHLY` ≤ 11 e `BACKUP_KEEP_WEEKLY` ≤ 48 e `BACKUP_KEEP_DAILY` ≤ 335;
- **modo `provider`** (o bucket apaga): exige a declaração `BACKUP_LIFECYCLE_DECLARED_AT/BY` (data e quem conferiu no painel do provedor que
  o ciclo de vida expira as versões atuais **e as antigas** em até 12 meses e que o bloqueio de objeto não passa disso), no mesmo formato da
  `BACKUP_PROTECTION_DECLARED_AT/BY` do R-04;
- **prova observada (os dois modos):** cada backup bem-sucedido lista o destino (quando consegue) e grava na auditoria a data do backup
  **mais velho** que ainda está lá (`oldestBackupAt`); a prontidão **bloqueia** se ele tiver mais de 12 meses. É o que o sistema viu, não o
  que alguém declarou (lição V-42). No S3 a listagem vê só as versões atuais: as antigas dependem da declaração (§7).
- `scripts/ops/backup.sh` (dump local, no servidor) recusa `RETENTION_DAYS` acima de 365.

A frase "Cópias de segurança: no máximo 12 meses." só entra na política depois que a prontidão mostrar `BACKUP_RETENTION_MAX` pronto
(a tabela "Para acrescentar depois" do texto pronto passa a dizer isso).

## 5. PR-L0b e IP do login de cliente

- **G-16:** `sendOrderEmail` e `sendPaymentReminderEmail` gravam `after.to` **mascarado**. Nada lê `after.to` como prova (conferido:
  `grep` em `src` e `scripts` — só a anonimização do L2 o reescreve). A idempotência do aviso olha só a **ação**, não o destinatário.
- **D-12:** `customer_login_events` (cliente, IP, como entrou — senha, código de confirmação, Google —, hora). O IP vem **só** da origem
  confiável (`resolveClientIp`; sem política de IP, fica nulo). Grava no mesmo ponto em que a sessão nasce (`createSession`), na mesma
  transação. **Sob sigilo:** nenhuma tela mostra; sai pelo banco, com ordem judicial. Apagado em 6 meses (categoria 7). **Desligado por
  padrão** (`CUSTOMER_LOGIN_IP_LOG`, mesma leitura de `CUSTOMER_GOOGLE_SIGNIN`): a política publicada promete avisar antes de começar.
  A prontidão `CUSTOMER_LOGIN_IP` dá **aviso** em produção enquanto estiver desligado (decisão D-12 = "sim"). O parágrafo novo da política
  ganha a condição "publicar **antes** de ligar a chave".
- Na anonimização (L2), as linhas de `customer_login_events` do titular **ficam** até os 6 meses: é obrigação legal (Marco Civil art. 15),
  sem e-mail nem nome, presas ao cadastro já anonimizado.

## 6. Cenários de falha (cada um com teste em `tests/db/privacy-retention*.test.ts` e `tests/db/privacy-requests.test.ts`)

- **Prazo:** um dia antes do prazo + folga não sai; depois sai (cada categoria). Pedido de 2026 em 31/12/2031 fica; em 08/01/2032 sai.
- **Dinheiro:** comprador sem conta com cobrança desconhecida, estorno em andamento, disputa ou pós-venda aberto → **não** sai (adiado);
  pedido de 5 anos com estorno desconhecido → não sai; comprador com pedido pago dentro do prazo fiscal → não sai.
- **Atividade recente:** comprador sem conta com orçamento novo do mesmo e-mail → não sai.
- **Queda no meio:** a rodada cai depois de N itens → os N ficam feitos e o resto sai na próxima; arquivo apagado e queda antes do commit →
  a próxima rodada termina sem erro.
- **Armazenamento fora do ar:** erro ≠ `ENOENT` → item adiado, linha intacta, contado como adiado.
- **Duas execuções:** o worker e o comando ao mesmo tempo → a segunda pula (trava).
- **Lote grande:** 250 orçamentos vencidos → 100 por rodada, a auditoria diz "restam 150".
- **Relógio:** app e banco com mais de 5 min de diferença → recusa sem mudar nada.
- **Ensaio:** `--ensaio` não muda nenhuma linha (contagem igual antes e depois) e não apaga arquivo.
- **Registro:** `--pedido LGPD-<n>` de outro e-mail, fechado ou inexistente → recusa antes de qualquer mudança; sem `privacy.manage` → a página
  e as ações recusam; sem o código de novo → recusa; e-mail no registro só mascarado (teste varre a tabela pelo e-mail real); o pedido do
  titular anonimizado continua no registro sem o e-mail real.
- **Backup:** cada combinação do §4 (modo, destino, valores, declaração, backup mais velho observado).
- **G-16:** o `after.to` gravado é a máscara; a rodada mascara o antigo e não toca `email.sent.quote_notice`.
- **D-12:** desligado → nada gravado; ligado → IP confiável e hora; IP não confiável → nulo; apagado em 6 meses.

## 7. Impacto, rollback e o que fica

**Dados:** nada muda até o job rodar. A loja não abriu: em produção não há dado com mais de 6 meses, então a 1ª limpeza real acontece
~6 meses depois da abertura (comprador sem conta). Em banco de demonstração/desenvolvimento antigo, o job **vai** limpar o que passou do prazo
(por isso o `--ensaio` primeiro).

**Rollback do código:** reverter o commit tira o job (nada mais é limpo; o que foi limpo **não volta** — é o que a lei pede), a tela e a
prontidão do backup. Não reabre acesso: as categorias 1 a 5 só **tiram** dados. Reverter a máscara do G-16 volta a gravar o e-mail inteiro.

**Rollback da migration:** `docs/rollback/20261028220000_privacy_retention.down.sql` apaga `privacy_requests`, `customer_login_events` e a
permissão. **Recusa** se houver pedido no registro, salvo `-v registro_salvo=1` (depois de guardar uma cópia do registro fora do servidor —
o próprio script diz o comando `\copy`; só máscara e HMAC, sem e-mail), no padrão do `.down.sql` do L2. Ensaiado num `_test` com dados (`docs/evidence/lgpd-l4/rollback.log`).

**Riscos residuais (pedir número à coordenação; não abrir R-xx sem reserva):**
1. App **e** banco com o relógio adiantado juntos em mais de 7 dias apagam antes do prazo (irreversível). Mitigação: folga de 7 dias,
   comparação dos dois relógios, NTP do servidor (dever de casa de produção).
2. Mensagens **da equipe** nas conversas ficam depois dos 2 anos (o trigger só deixa trocar as do cliente; o L2 faz o mesmo). Se citarem
   dado do cliente, ficam.
3. No S3 com versionamento, a prova observada só vê as versões atuais; as antigas dependem da declaração do ciclo de vida.
4. A declaração `BACKUP_LIFECYCLE_DECLARED_AT/BY` é variável de ambiente (como a `BACKUP_PROTECTION_*` do R-04): quem tem o deploy declara
   sem prova; a prova observada pega o backup velho visível.
5. `privacy_requests` não tem prazo de guarda (é a prova do atendimento); a máscara do e-mail fica nele.
6. Comprador sem conta que tem orçamento ou conversa do mesmo e-mail com dono diferente (troca de e-mail pela equipe) segue a regra do L2:
   o titular é o e-mail.
