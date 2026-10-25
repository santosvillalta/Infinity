# R-08, PR-L4 — guarda e limpeza automática, registro dos pedidos, teto do backup (desenho ANTES do código)

> [Índice da documentação](../README.md) › **Segurança** · parte 5 da LGPD. Desenho geral e decisões do dono:
> [`R-08_LGPD_DIREITOS_DO_TITULAR.md`](R-08_LGPD_DIREITOS_DO_TITULAR.md) (§4.7, §6 linha PR-L4, §8 D-3/D-5/D-6/D-11/D-12; o PR-L2 está no §14).
> 23/10/2026 · Arquiteto · base `main` `c8bef9a`. Escrito **antes** do código (regra do `CLAUDE.md`: apaga dado pessoal, cria migration e
> tela do painel). Alto risco: `infinity-reviewer` + `infinity-financial-review` (toca pedido e o "pago") + `infinity-security-review`.

## 0. Resumo para o dono

- **Limpeza automática** (nasce em **ensaio**: só conta, até o técnico ligar `PRIVACY_RETENTION=on` — §10): uma vez a cada 6 horas o sistema procura o que já passou do prazo que você decidiu (D-3, D-5, D-6, D-12) e
  apaga ou deixa sem os dados da pessoa. Ele **nunca** mexe em pedido com pagamento ou estorno em dúvida, nem antes de 5 anos no que
  o fisco exige. Cada rodada faz no máximo um lote (o resto fica para a próxima) e anota na auditoria **quanto** fez, sem nome nem e-mail.
- **Ensaio:** `pnpm ops:privacy-retention --ensaio` mostra quanto **seria** limpo, sem mudar nada. Para limpar de verdade, o técnico liga
  `PRIVACY_RETENTION=on` e pode começar num lote pequeno (`--lote 5`) antes de deixar o automático trabalhar.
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
- **Arquivo dentro da transação, depois da reconferência** (categorias 2 a 5; A-B2 da revisão, §10): com o item travado e a condição conferida
  de novo, o arquivo é apagado; só "apagado" ou "não existe" (`ENOENT`) deixam a linha sair. Erro no armazenamento → tudo desfeito, o item
  fica para a próxima rodada, inteiro. Queda depois de apagar o arquivo e antes do commit → a próxima rodada acha o arquivo ausente e termina.
- **Idempotente:** a seleção exclui o que já foi limpo (nome "Cliente removido", e-mail anonimizado, marcador no texto, IP nulo).
- **Teto por rodada** (100 itens por categoria; 5 000 linhas nas categorias 6 a 8; **90 s** — o worker é sequencial e os jobs de dinheiro esperam, §10): um lote grande vira várias rodadas;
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
em `detail` (só com `--pedido LGPD-<n>`; com texto livre, a recusa fica só na auditoria); exportação → `in_progress` com a data do arquivo: o dono marca "atendido" depois de enviar). Com `--pedido` em texto livre
(como hoje), o comando, quando **anonimiza** ou **exporta**, cria uma linha nova no registro (canal `terminal`), **sem** guardar o texto livre (ele já vai para a auditoria, R-138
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
- `scripts/ops/backup.sh` (dump local, só desenvolvimento — recusa produção/homologação desde o R-149/B-2) recusa `RETENTION_DAYS` acima de 365.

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

**Riscos residuais — registrados como R-139 (número reservado pela coordenação para o #102):**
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
7. A limpeza de um pedido de 5 anos ou de um comprador sem conta também limpa a foto de um pedido de OUTRO cadastro cuja foto tenha o e-mail
   do titular (só acontece com orçamento convertido para outro cadastro com e-mail diferente, já sem dinheiro na guarda) — o mesmo critério
   de titular do L2 (o e-mail).
8. A rodada tem teto de 90 s e cada item 30 s (§10), bem abaixo dos 10 min da trava do worker (`runWithLock`); um item que travasse
   além disso seria derrubado pelo próprio banco (cada item em transação própria e travado; nada parcial).

## 8. Como usar (para o dono e para o técnico)

- **Pedido chegou pelo e-mail:** Painel → Clientes → **Pedidos de privacidade** → "Registrar pedido" (e-mail, o quê, data). O número
  `LGPD-<n>` aparece na lista com o prazo. Responda só para o e-mail cadastrado (R-08 §5).
- **Para atender no servidor:** `pnpm ops:privacy-export --email "<e-mail>" --operador "<nome>" --saida "<pasta>" --pedido LGPD-<n>` (fica
  "em andamento"; marque "atendido" na tela depois de enviar) ou `pnpm ops:privacy-anonymize … --pedido LGPD-<n>` (fica "atendido"). Número
  de outro e-mail, fechado ou inexistente: o comando recusa sem mudar nada.
- **Limpeza automática:** o worker roda a cada 6 h, mas em **ensaio** (só conta) até a chave `PRIVACY_RETENTION=on`. Antes de ligar (ou num
  banco antigo de demonstração), rode `pnpm ops:privacy-retention --ensaio` e confira as contagens; ligada a chave, o primeiro teste de verdade é
  `pnpm ops:privacy-retention --lote 5` (pede a palavra LIMPAR). O worker precisa enxergar a pasta dos arquivos privados (o compose monta; sem
  ela, a rodada recusa — §11).
- **IP do login de cliente (D-12):** publique o parágrafo "Registro de acesso: guardamos o IP…" (texto pronto, "Para acrescentar depois") e
  **só depois** ponha `CUSTOMER_LOGIN_IP_LOG=on` no `.env.production` e reinicie.
- **Backup:** a prontidão "Backups guardados no máximo 12 meses" tem de ficar pronta (no S3, declare o ciclo de vida:
  `BACKUP_LIFECYCLE_DECLARED_AT=AAAA-MM-DD` e `BACKUP_LIFECYCLE_DECLARED_BY="<nome>"`). Então a frase "Cópias de segurança: no máximo 12 meses"
  pode entrar na política.

## 9. Autorrevisão de segurança (Opus, cabeça de atacante, antes de entregar) e provas

Roteiros percorridos (`infinity-security-review` §4): abuso de ferramenta da equipe (registrar e mudar pedido sem permissão ou sem o código;
número de pedido trocado no comando), vazamento de dado pessoal (registro, auditoria, terminal, log do job, evidência), apagar dados
(relógio adiantado, lote enorme, rodada dupla, queda no meio, armazenamento preso, ensaio que muda), dinheiro (pedido de 5 anos com estorno
desconhecido, comprador sem conta com cobrança desconhecida ou com pedido pago e entregue), corrida (worker × comando; anonimização do L2 ×
guarda, com a mesma trava do e-mail).

**Achado e corrigido na autorrevisão:**
- **A-1** o **ensaio** do comprador sem conta rodava dentro da transação de verdade, com `resolveSubject(…, lock = true)`: travava pedidos,
  orçamentos e cadastro (um "Pagar" esperaria por um ensaio). Agora o ensaio só lê, sem trava (teste "ensaio do comprador sem conta").
- **A-2** a trava do worker vive numa transação de até 10 minutos (`runWithLock`): uma rodada mais longa perderia a trava ainda andando e
  outra cópia poderia começar. Teto de **8 minutos** por rodada: depois dele nenhum item novo começa, e o resto fica contado para a próxima.
- **A-3** "vence em N dias" contava horas (um pedido registrado de manhã aparecia com 16 dias). Agora conta dias do calendário de Brasília.

**Prova de mutação** (`docs/evidence/lgpd-l4/mutacao.log`, 1ª entrega): 15 proteções desligadas uma a uma (as camadas redundantes juntas). Na 1ª rodada
**4 escaparam** — testes fracos: (1) o teste da permissão do painel usava um id de usuário que não existe e caía pela chave estrangeira, não
pela permissão; (2) o comprador sem conta "com pedido pago" tinha o pedido só pago (o L2 já barrava "pago e não entregue"), o que escondia a
trava fiscal — virou pago **e entregue há 190 dias**; (3) a folga de 7 dias não tinha caso na fronteira — entrou um orçamento vencido há
12 meses + 3 dias; (4) as duas camadas de dinheiro do pedido fiscal (antes e sob a trava) eram desligadas uma de cada vez, e uma cobria a
outra — a mutação agora desliga as duas. Repetidas, **as 15 são pegas**.

**Provas:** `before.log` (os testes novos falhando na `main`), `after.log` (os testes novos e as suítes que o PR toca), `rollback.log` (o
`.down.sql` recusa com registro ou IPs guardados, `0` não libera, com as duas flags apaga, a migration volta sobre o banco com dados),
`mutacao.log`. Falhas só do Windows, conhecidas (skill `infinity-windows-dev` §3): dois testes de `tests/db/ops.test.ts` (regex × CRLF;
`export.sh` sem `zip`).

**Conferido e correto:** a tela e as duas ações checam `privacy.manage` no **servidor** (página, serviço e mapa do middleware); as duas ações
chamam `requireStepUp` com a chave escrita (teste estático do #69); o e-mail digitado só vai no POST e no estado do formulário; o registro
não tem o e-mail real (teste varre a tabela) nem texto da equipe; `--pedido LGPD-<n>` compara o HMAC do e-mail (igualdade exata, V-55); a
limpeza nunca usa `ILIKE`/`contains` sobre e-mail; a auditoria da rodada só tem contagens e as datas de corte; o comprador sem conta passa
pela MESMA trava de e-mail do `ops:privacy-anonymize` (os dois nunca anonimizam o mesmo titular ao mesmo tempo).

## 10. Revisão do #102 (Revisor 2, `fd737f9`): desenho das correções ANTES do código

Veredito: CORREÇÃO OBRIGATÓRIA, nenhuma ALTA, 5 MÉDIAS. Testes antes: `tests/db/privacy-l4-review.test.ts` (log `docs/evidence/lgpd-l4/before-revisao1.log`).

| # | Achado | Correção |
|---|---|---|
| **M-1** | O corte fiscal contava só a data do **pedido**: pago, faturado ou estornado no ano seguinte, saía ~12 meses antes | Data de referência = a **mais tardia** do pedido: `placed_at`, `paid_at`, `shipped_at`, `delivered_at`, `cancelled_at`, pagamentos (criação e atualização), estornos (criação, conclusão, efeitos), documentos (`issued_at`, criação), devoluções, envios e pós-venda. A MESMA regra no comprador sem conta. Lado seguro: na dúvida, a data mais tardia. **Qual data vale é pergunta para o contador** (`NEXT_STEPS.md`, lista do contador); até a resposta, fica a mais tardia |
| **M-2** | A trava do job (`22_021`) era a da varredura de alertas | `PRIVACY_RETENTION_LOCK = 22_022` e teste de **unicidade** de todas as chaves numéricas de trava em `src/` |
| **M-3** | O job apagava de verdade assim que o worker subia | Chave `PRIVACY_RETENTION` = `off` \| `ensaio` \| `on`, **padrão `ensaio`** (conta e audita, não muda nada). O serviço recusa limpar de verdade sem `on` (defesa em profundidade); o comando de verdade também. Prontidão `PRIVACY_RETENTION`: aviso em produção enquanto não for `on` |
| **M-4** | O painel marcava "Atendido" uma exclusão que nenhum comando fez | Exclusão: "Atendido" só pelo `ops:privacy-anonymize` (registro `anonymizedAt`/`alreadyAnonymizedAt`); cópia/acesso: só depois do arquivo (`exportedAt`). O aviso de impacto diz "este botão não apaga nem exporta" |
| **M-5** | Listagem do backup falhando (`oldestBackupAt: null`) dava "pronto" | A observação vira auditoria própria (`backup.retention.observed`, gravada depois do `backup.offsite.succeeded`, que volta a ser o 1º registro — B-15). Modo `app`: sem observação, observação nula ou `backup.retention.failed` depois dela → **BLOQUEADO** (aviso fora de produção); modo `provider`: sem observação → **AVISO**. "Não observado" nunca é "pronto" |

**Baixas no mesmo push:** A-B2 o arquivo sai **dentro** da transação, depois da reconferência sob a trava (erro no armazenamento desfaz tudo e adia o item; queda depois de apagar e antes do commit: a próxima rodada acha "não existe"); A-B4 a lista de fora é exportada sempre que houver lápide sem exportar (num `finally`); A-B5 erro de um item é contado (`errors`) e a rodada segue; A-B6 banco restaurado com marca aberta → a rodada recusa; A-B8 teto de **90 s** por rodada e 30 s por item (o worker é sequencial: a limpeza não segura os jobs de dinheiro); A-B10 meses calendário sem estouro (31/08 − 6 = 28/02); B-B1 o balde `ip-indisponivel:<origem>` do limite vira nulo no registro de IP; B-B2 testes do IP nos três jeitos de entrar e uma trava estática: toda chamada de `createSession`/`signInWithVerifiedEmail` passa o IP (o 3º parâmetro `{ ip }` é **obrigatório**: na junção com o #101, o caminho do código do Google não compila sem o IP); B-B3/B-B4 "Atrasado" e "vence em" pelo calendário e recebimento no futuro recusado pela data de Brasília; B-B5 comando sobre pedido já fechado não muda nada e diz isso (atualização condicional); B-B7 `.env.example` com o teto do Drive e a declaração do ciclo de vida.
**Ficam (R-139):** orçamento convertido nunca limpo (A-B1), dados residuais do A-B9, máscara com domínio próprio (B-B10), troca da chave do HMAC (B-B11), paginação (B-B12), idempotência do registro em duas abas (B-B13), `ON DELETE CASCADE` dos IPs (B-B14), retenção por idade (B-B8), `backup.sh` +1 dia (B-B9).

**Autorrevisão desta rodada (Opus, antes do push):**
- **Achado ao testar e corrigido:** a prontidão lia a chave do **processo** quando o ambiente passado não a tinha (parâmetro padrão do JavaScript
  vale para `undefined`): `CUSTOMER_LOGIN_IP` e `PRIVACY_RETENTION` podiam dizer "pronto" olhando outro ambiente. Agora o ambiente passado decide.
- **Achado na leitura e corrigido:** no comprador sem conta, os arquivos eram apagados se o trabalho da transação tinha terminado — mesmo que o
  **commit** falhasse depois. Agora só com o commit confirmado.
- **Prova de mutação** (`docs/evidence/lgpd-l4/mutacao-revisao1.log`): 14 correções desligadas uma a uma; na 1ª rodada a do M-1 escapou porque a
  **mutação** era fraca (desligava só a 1ª linha do `GREATEST`); refeita desligando a data mais tardia inteira, é pega. Todas as 14 são pegas.
- **Capturas** refeitas com os estados que faltavam (V-40): recusa do "Atendido" sem o comando, código obrigatório e errado, sem permissão, sem
  2FA, lista vazia, "Vence hoje" e "Recusado" (`coordenacao/capturas/lgpd-l4`, LEIA-ME).
- **Junção com o #101:** o 3º parâmetro de `signInWithVerifiedEmail` é `{ ip }` **obrigatório**; o #101 usa `o: { codeProven? }`. Na junção:
  `o: { codeProven?: boolean; ip: string | null }`, `createSession(tx, id, { ip: o.ip, method: via })` (o método continua `"google"` no caminho do
  código — um valor novo bate no `CHECK`), `{ ip: ctx.ip }` no retorno do Google e `{ codeProven: true, ip: ctx.ip }` em `signInWithGoogleCode`; na
  prontidão, as duas listas de checagens juntas. O teste estático de `privacy-l4-review.test.ts` recusa qualquer chamada sem o IP.

## 11. Conferência do delta do #102 (Revisor 2, `a517427`): desenho das correções ANTES do código

As 5 MÉDIAS do §10 ficaram fechadas. Testes antes: `tests/db/privacy-l4-review2.test.ts` (log `docs/evidence/lgpd-l4/before-revisao2.log`).

| # | Achado | Correção |
|---|---|---|
| **ALTA-1** | O `worker` (e o `migrate`) do compose não montam a pasta dos arquivos privados: com `on`, "não existe" (`ENOENT`) contava como "apagado" — a linha saía e a foto ficava no disco e no backup | (1) `docker-compose.prod.yml`: `worker` e `migrate` com `PRIVATE_UPLOAD_DIR: /data/private` e o volume `private:/data/private`; `docker-compose.demo.yml`: o `worker` com `demo-private:/data/private` (teste lê os dois arquivos). (2) A rodada de verdade **recusa** (auditoria `privacy.retention.refused`, motivo `pasta`) quando a pasta privada não existe **ou** quando nenhum dos arquivos que o banco conhece (amostra de até 50 de fotos, anexos e documentos) está nela — o mesmo critério do L2 para a pasta errada. O ensaio não depende da pasta |
| **MÉDIA-B** | A data de referência fiscal usava `updated_at` de envios, pagamentos, estornos, devoluções e pós-venda — o rastreio e a conciliação reescrevem: guarda sem prazo; e o envio parado (pago, nunca entregue) ficava preso para sempre pela pré-condição "pago e não entregue" | Só datas de **evento**: pedido (`placed/paid/shipped/delivered/cancelled_at`), criação do pagamento, `payment_transactions.occurred_at`, estorno (criação, conclusão, efeitos), documentos (`issued_at`, criação), devolução (criação, recebimento, resolução, cancelamento), envio (criação, postagem, entrega) e `shipment_tracking_events.occurred_at`, pós-venda (criação, resolução). Vencida a guarda fiscal, as pré-condições de **entrega** do L2 (pago e não entregue; entregue há menos de 7 dias) não seguram mais o pedido — as de **dinheiro** (cobrança/estorno em dúvida, disputa, exceção) continuam (`anonymizationBlockers(…, { fiscalExpired: true })`). Função `fiscalReferenceOf(pedido)` para conferir a data usada |
| **MÉDIA-A** | O Manual e o R-04 mandam expirar versões NÃO atuais do S3 com ≥ 365 dias; a declaração do D-11 pede que atuais E antigas saiam em até 12 meses — impossível de cumprir os dois | **Proposta (decisão do dono com o técnico):** versões atuais expiram em **335 dias**; versões não atuais, **30 dias** depois de virarem antigas (= o bloqueio de objeto): nenhuma cópia passa de 12 meses. **Troca:** a cópia original sobrescrita por um invasor fica **30 dias** (não mais 12 meses) para ser recuperada — os alertas e a prontidão diária precisam pegar o ataque nesse prazo. Manual, R-04 e o texto da declaração na prontidão dizem os mesmos números; a credencial do servidor ganha `ListBucket` (BAIXA-1: sem listar, a prontidão nunca vê o backup mais velho) |
| **BAIXA-3** | O teste do M-1 montava pedidos com datas de "agora" (pagamento, envio, rastreio): a partir de 01/01/2027 ele falharia sozinho | Os pedidos dos testes recebem TODAS as datas de evento fixas; teste novo: `fiscalReferenceOf` devolve exatamente a data escolhida |
| **BAIXA-4** | O "Mudar a situação" usava o aviso compacto, que esconde "não apaga nem exporta" | Aviso completo |

**Baixas no mesmo push:** BAIXA-5 (textos: R-139 com 14 mutações, §8 com o ensaio e a chave, comentário do `config/env.ts`). **Ficam (R-139):** BAIXA-2 (NF emitida à mão e NF de devolução fora de `order_documents`: pergunta ao contador; `provider_refund_observations`, `payment_exceptions`, `checkout_charge_observations` fora da data de referência), BAIXA-6 (arquivo apagado antes de uma transação que desfaz depois; fila presa por itens sempre adiados), o `ops:privacy-anonymize` rodado num contêiner sem a pasta (o compose do `migrate` passa a montar).
**Junção com o #101:** depois do #101, `signInWithVerifiedEmail` volta a ter 2 parâmetros e a função interna `verifiedSignIn(i, via, codeProven, ip)` recebe o IP; `finishGoogleSignIn` e `signInWithGoogleCode` passam `ctx.ip` — sem reexportar `codeProven` (comentário 6362591151 no #101).

**Autorrevisão desta rodada (Opus, antes do push):**
- **Achado ao testar:** o guarda da pasta (ALTA-1) recusa também quando a loja inteira só conhece arquivos que já sumiram (uma loja com um
  único anexo, cujo arquivo uma queda anterior apagou). É o lado seguro, mas travaria a limpeza para sempre: o comando ganhou
  `--confirmo-ausentes` (só na limpeza de verdade, depois de o técnico conferir a pasta); o worker nunca o usa.
- **Achado na leitura e corrigido:** o comprador sem conta também ficava preso por envio extraviado de pedido já fora da guarda fiscal — a
  mesma regra (`fiscalExpired`) vale para ele (só depois de `guestStillDue` provar que todo pedido com dinheiro dele saiu da guarda).
- **Prova de mutação** (`docs/evidence/lgpd-l4/mutacao-revisao2.log`): 9 correções desligadas uma a uma (pasta inexistente, pasta errada, o
  guarda inteiro, o volume do compose, `updated_at` do envio e do pagamento, o envio parado, `fiscalExpired` soltando o dinheiro, o aviso
  compacto): todas pegas.
- **Conferido:** as pré-condições de dinheiro continuam valendo com `fiscalExpired` (teste do estorno desconhecido; mutação 8). ~~"nenhum
  teste depende do ano real"~~ — **era falso** (§12, item 1): dois testes ainda tinham a data real do documento do pedido.

## 12. Conferência do delta do #102 (Revisor 2, `cd142b2`): desenho das correções ANTES do código

A ALTA-1 e a MÉDIA-B do §11 ficaram fechadas. Testes antes: `tests/db/privacy-l4-review3.test.ts` e as asserções novas de
`fiscalReferenceOf` em `privacy-retention.test.ts` e `privacy-l4-review.test.ts` (log `docs/evidence/lgpd-l4/before-revisao3.log`).

| # | Achado | Correção |
|---|---|---|
| **1** | Bomba-relógio de data: o documento do pedido era criado com `created_at` = agora, e a referência fiscal o considera — o teste de 09/01/2032 falharia sozinho a partir de 01/01/2027 e o de 09/01/2033 a partir de 2028. O §11 dizia o contrário | `createdAt` fixo nos dois `orderDocument.create`; cada teste de corte fiscal confere **antes** a referência exata (`fiscalReferenceOf`) dos pedidos que monta (inclusive o comprador sem conta) — uma data real que entre na referência derruba o teste HOJE, não daqui a um ano |
| **2** | A recusa da pasta privada parava a rodada **inteira** (também IP do painel, IP do login e e-mail na auditoria, que não usam arquivo) e a Prontidão continuava "pronta": a promessa de prazo da política parava sem aviso | A rodada fica **parcial** (`status: "partial"`, `skipped`): só as categorias com arquivo (comprador sem conta, orçamentos, conversas, pós-venda, pedidos fora da guarda fiscal) ficam de fora; as em massa seguem. A recusa vai para a auditoria (`privacy.retention.refused`, motivo `pasta`) e a rodada registra `pasta: true`. O **ensaio também confere** a pasta (só avisa). Linha nova da Prontidão `PRIVACY_RETENTION_RUN`: a última rodada (worker ou comando) recusada ou sem a pasta → **ATENÇÃO**; em produção com `on`, **BLOQUEADO** (vale também para a recusa por relógio ou restauração; a recusa por "chave desligada" do comando não conta). O comando avisa e sai com erro na rodada parcial. A amostra da pasta pega também os arquivos mais **novos** de cada tabela e as etiquetas de devolução |
| **3** | O texto da regra do S3 (335 + 30) prometia que "os alertas e a prontidão diária" pegariam a sobrescrita — não existe esse detector | Manual, R-04, R-139 (12): "**hoje nada avisa** se a cópia for sobrescrita"; o detector foi para o `NEXT_STEPS.md`. Baixas no mesmo push: **330**/30 (folga para o atraso da expiração no provedor) e bloqueio de objeto de **exatamente** 30 dias (em *compliance* não encurta depois) — também no texto da declaração na prontidão |
| **Baixa E2E** | `{ name: "Pedidos", exact: true }` falha quando o item tem contador (o nome vira "Pedidos 3 pendente(s)") | O E2E acha o item pelo endereço (`a[href="/admin/pedidos"]`), confere que é um só e que mostra "Pedidos" |

**Ficam (NEXT_STEPS/R-139):** o detector de sobrescrita no S3; a conferência da pasta que passa com 1 arquivo achado e só roda no início; a
exclusão de conta do PR-L3 (`deleteSubjectFiles`) sem a guarda da pasta (junção); testes próprios de `payment_transactions` e rastreio novos
segurando o pedido.

**Autorrevisão desta rodada (Opus, antes do push):**
- **Lado seguro mantido:** sem a pasta, nada que apague arquivo roda (as 5 categorias com arquivo ficam inteiras de fora, inclusive o
  comprador sem conta, cujas fotos saem depois do commit); só rodam as 3 em massa, que mexem em linhas sem arquivo. O `--confirmo-ausentes`
  continua só no comando, e o worker nunca o passa.
- **A Prontidão lê a auditoria, não o disco:** é a pasta do **worker** que importa (o painel pode enxergar a pasta e o worker não). A
  primeira rodada depois de montar a pasta limpa o aviso. Uma recusa de "pasta" sem a rodada registrada depois (queda no meio) também
  conta como problema.
- **Prova de mutação** (`docs/evidence/lgpd-l4/mutacao-revisao3.log`): 12 correções desligadas uma a uma (recusa inteira de volta, pasta
  ignorada, sem auditoria, sem a marca `pasta`, ensaio sem conferir, a Prontidão ignorando a pasta, ignorando recusas, só avisando em
  produção, contando a chave desligada, sem a linha no `runReadiness`, e a data real do documento nos dois testes): **12/12 pegas**.
- **Suíte inteira no PC (Windows), com o CI rodando na mesma máquina:** além das 2 falhas já conhecidas do `ops.test.ts` (CRLF; `export.sh`
  sem `zip`), estouraram tempo `stage25-concurrency`, `r99-signup-login-enumeration` e `placeholder-brand-offer` (passam isolados com prazo
  maior) e falharam `backup-review`/`backup-review2` (restauração e recibo, em `proof.service.ts`, que esta rodada não toca). O CI em Linux
  confere.
- **E2E não rodado no PC:** o seletor novo do HUD vai ser conferido pelo `verify-e2e` do CI.
- **Capturas:** `10-prontidao-lgpd-*` refeitas e `10b-prontidao-ultima-rodada-*` (novas): a linha nova em ATENÇÃO, num servidor de teste com
  uma rodada fictícia de ensaio sem a pasta.

## 13. Junção com a `main` (`c09d504`: #101 Google + #103 PR-L3) — aprovação 6367868881

Conflitos resolvidos (6 arquivos, 0 marcas): `schema.prisma` (os 4 modelos e as 4 relações do `Customer`), `runner.ts` (os dois jobs, cada um
com a sua trava: `privacy-deletions` 22_031, `privacy-retention` 22_022), `readiness.ts` (`privacyRetentionRunCheck` **e**
`googleSignInPolicyCheck`), `ops.test.ts` (a lista de jobs), `customer-auth.service.ts` e `customer-oauth.service.ts` (abaixo). Testes antes:
`tests/db/privacy-l4-join.test.ts` (log `docs/evidence/lgpd-l4/before-juncao.log`).

| Ponto | Decisão |
|---|---|
| IP do login pelo Google (D-12) × código do #101 | `signInWithVerifiedEmail(i, via, { ip })` mantém o IP como 3º parâmetro (obrigatório no tipo) e chama a função interna `verifiedSignIn(i, via, codeProven, { ip })`; `signInWithGoogleCode` passa `ctx.ip`. `codeProven` continua **interno** (ninguém de fora pula o código — o teste do #101 que tenta passar `{ codeProven: true }` continua pedindo o código). A auditoria do login guarda `comCodigo` (#101) e a sessão grava o IP (L4). Teste: o IP chega ao registro nos dois caminhos |
| `auditEmailRef` | as finalidades dos dois lados: `privacy_request` (L4) e `email_change` (L3) |
| Registro dos pedidos × Minha conta (L3) | Exclusão pedida → pedido "Exclusão" **em andamento**, canal "Minha conta", ligado à exclusão (`detail.exclusao`), na MESMA transação que a cria. Cancelada (conta, link ou "não fui eu") → "Cancelado", na mesma transação. Executada pelo job → "Atendido" com `anonymizedAt` (ou `alreadyAnonymizedAt` quando o dono já tinha anonimizado); recusada → "Recusado" com os motivos do sistema. Cópia baixada → "Cópia" atendida com `exportedAt`, gravada ANTES do arquivo. Troca de e-mail concluída → "Correção" atendida (máscara do e-mail novo). Tudo pela atualização CONDICIONAL de sempre (pedido fechado não muda) e sem o e-mail real |
| Fechar o pedido depois da anonimização | Fora da transação da anonimização (é do L2): se falhar, o pedido fica "em andamento" e o painel mostra o prazo — nunca "Atendido" sem a exclusão feita |

**Baixas da aprovação no mesmo push:** (1) a Prontidão avisa rodada velha (> 24 h sem registro: o job roda a cada 6 h, então é o worker
parado); (2) no ensaio sem a pasta, o texto diz o que "ficaria de fora" na limpeza de verdade; (3) `deleteSubjectFiles` (L2, usado pela
exclusão do L3, pela limpeza do comprador sem conta e pela reexportação das lápides) não conta "não existe" como apagado sem a pasta privada
neste processo — tudo fica pendente na lápide (a prontidão `PRIVACY_TOMBSTONES` avisa e `ops:privacy-tombstones --exportar` tenta de novo).

**Autorrevisão da junção (Opus, antes do push):**
- **Nada do #101/#103 foi afrouxado:** `codeProven` continua interno; o teste estático agora exige o IP da REQUISIÇÃO (`{ ip: ctx.ip }`) em
  toda chamada de `signInWithVerifiedEmail` e da função interna (antes aceitava qualquer coisa com "ip", inclusive `null`).
- **Ligação ao registro sem dado pessoal:** só máscara + HMAC; `detail` só com dado do sistema (ids, datas, formato, motivos do sistema).
- **Prova de mutação** (`docs/evidence/lgpd-l4/mutacao-juncao.log`): 12 ligações desligadas uma a uma (o pedido na exclusão, no
  cancelamento, na execução, na recusa, no "não fui eu", na troca de e-mail e na cópia; o IP do Google pelo retorno e pelo código; o aviso
  de rodada velha; o texto do ensaio; a guarda do `deleteSubjectFiles`): **12/12 pegas**.
- **Suítes** (`after-juncao.log`): 48 arquivos (privacidade L1–L4, conta L3, login de cliente, Google, Prontidão) — 774 passam; as 2
  falhas são as conhecidas do Windows no `ops.test.ts`.
- **Capturas:** `10-prontidao-lgpd-*` e `10b-prontidao-ultima-rodada-*` refeitas (o texto do ensaio sem a pasta mudou: "ficariam de fora").

## 14. Revisão da junção (Revisor 2, `fb7f810`, comentário 6370585259): desenho das correções ANTES do código

O resto da junção ficou aprovado (IP do Google sem reabrir `codeProven`, as duas linhas da Prontidão, travas, schema). Testes antes:
`tests/db/privacy-l4-join2.test.ts` (log `docs/evidence/lgpd-l4/before-juncao2.log`).

| # | Achado | Correção |
|---|---|---|
| **MÉDIA-1** | O painel mudava à mão ("Cancelado"/"Recusado") um pedido da Minha conta; a exclusão REAL seguia e o registro ficava mentindo para sempre (o `closeRegistry` não fecha linha já fechada) | `changeRequestStatusFromPanel` RECUSA linhas do canal `account` (mensagem: o sistema atualiza; a pessoa cancela pela conta ou pelo link); a tela não mostra o "Mudar a situação" nelas (mostra "Feito pela Minha conta: o sistema atualiza a situação sozinho"). Teste: duas exclusões da mesma conta — cada linha fecha com o desfecho da SUA exclusão |
| **MÉDIA-2** | O registro era gravado DENTRO das transações do cancelamento (`cancelWhere`) e do "não fui eu" (`revertEmailChange`): uma falha dele desfazia o cancelamento, a volta do e-mail, a senha apagada e as sessões derrubadas | O registro só DEPOIS do commit (`closeCancelledInRegistry`, falha só avisa no log) — como o job já fazia. Teste: com o registro fora do ar (gatilho que dá erro no Postgres), o cancelamento pela conta e pelo link e o "não fui eu" acontecem; o pedido fica "em andamento" e volta à fila da equipe quando passa do prazo |

**Baixas no mesmo push:** (1) o "não fui eu" que desfaz a troca marca a "Correção" como "Cancelado" e troca a máscara e o HMAC para o e-mail de
VOLTA (o registro não guarda mais o e-mail de quem trocou); o teste usa e-mails com iniciais diferentes; (2) Prontidão: as recusas "chave" saem
na consulta (não escondem mais a rodada velha), rodada velha em produção com `on` = BLOQUEADO, chave `on` com a última rodada sendo ensaio =
ATENÇÃO; (3) o número único do registro (sequência atrasada) não vira mais "já pendente"/"indisponível" — é erro de verdade, e nada fica
pendente; (4) a fila "Em aberto" da equipe (lista e contadores) não inclui os pedidos da Minha conta que o sistema resolve — eles ficam na aba
"Minha conta (automático)" e voltam para "Em aberto" se passarem do prazo. **Fica:** a guarda do `deleteSubjectFiles` só confere que a pasta
existe (volume montado vazio passa; a amostra da limpeza avisa na Prontidão).

**Autorrevisão desta rodada (Opus, antes do push):** prova de mutação (`mutacao-juncao2.log`) — 11 correções desligadas uma a uma: **11/11
pegas** (uma escapou na 1ª rodada — o teste das recusas "chave" só olhava o BLOQUEADO; reforçado para exigir o motivo "worker parado").
Suítes (`after-juncao2.log`): 49 arquivos, 786 passam; as 2 falhas são as conhecidas do Windows. Capturas da tela refeitas (abas novas) e a
foto nova `11-minha-conta-automatico-*`; no celular a faixa de abas rola para o lado (o mesmo padrão das outras telas do painel).

## 15. Ajuste da aprovação (`0117d5e`, comentário 6371761655): o que a coordenação pediu antes do "sim" visual

Testes antes: `tests/db/privacy-l4-join3.test.ts` (log `docs/evidence/lgpd-l4/before-juncao3.log`).
- **Texto da recusa no painel:** não sugere mais `pnpm ops:privacy-anonymize … --pedido` para um pedido da Minha conta — com a exclusão
  CANCELADA, isso levaria a equipe a anonimizar quem desistiu. Diz o que fazer: nada (o sistema fecha sozinho a cada hora); se passar do
  prazo e continuar em andamento, o técnico confere a exclusão, sem anonimizar nada antes de saber se a pessoa cancelou.
- **Reconciliador no job `privacy-deletions`** (`reconcileAccountRegistry`, a cada hora): cada linha da Minha conta ainda aberta e ligada a
  uma exclusão já resolvida fecha com o desfecho DELA — cancelada → "Cancelado"; concluída → "Atendido" (`alreadyAnonymizedAt`) **só** se a
  conta está de fato excluída; bloqueada → "Recusado" com os motivos. Pendente, sem ligação ou com ligação inválida: não toca. Idempotente
  (a atualização condicional de sempre). É o que fecha o que um registro que falhou depois do commit (§14, MÉDIA-2) deixou para trás.
- **Provas:** mutação (`mutacao-juncao3.log`) 4/4 pegas; suítes (`after-juncao3.log`). A tela não mudou (a mensagem só aparece se alguém
  forçar o envio; o formulário já não existe nessas linhas) — nenhuma captura refeita.
