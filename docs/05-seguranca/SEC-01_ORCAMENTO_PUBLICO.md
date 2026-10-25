# SEC-01 — Acesso público a orçamento (estado real)

> [Índice da documentação](../README.md) › **Segurança**

> PR #10 (`claude/sec-01-quote-access`), base `main` 66800c9. Três revisões independentes aplicadas (sobre 77ac277, 0acd5dd
> e 7d191cc). **Status: aguardando nova revisão independente e aprovação visual — não está aprovado nem mergeado.**
> Só está aqui o que foi verificado em teste ou execução; limitações estão ditas como limitações.
> **Onde cada prova roda:** o CI (`verify`) executa migrations, typecheck, lint, Vitest, build e E2E. As provas de
> **queda** (§6), **tempo** (§5) e **composição com o PR #9** (§3) foram executadas **localmente**, em bancos/clusters
> descartáveis, e estão aqui como **resultado relatado**. O CI não as executa.

## 1. Comportamento final

| Etapa | Regra |
|---|---|
| Pedir código (`/orcamento`, número + e-mail) | Resposta **sempre igual** ("se corresponderem, enviaremos um código"). A resposta sai **antes** de procurar o orçamento: a busca, a emissão e o envio rodam em segundo plano (R1). O código só é emitido se o número e o e-mail do orçamento baterem. |
| Código | 6 dígitos (`randomInt`), só o HMAC no banco, validade de 10 min, 5 tentativas. É de uso único e preso ao orçamento (`customer_access_codes.quote_id`). |
| "Só o último vale" | Escopo **(e-mail, finalidade)**: um pedido novo invalida os códigos anteriores dessa finalidade para esse e-mail, de qualquer orçamento. Emitir e consumir passam pela mesma trava de transação (`pg_advisory_xact_lock`), inclusive para pedido, confirmação de e-mail e senha (F2). |
| Validar código | O código vale só para o **destinatário atual** do orçamento (lido na validação; R2). Caminho de banco **uniforme** em todos os casos de falha (inexistente, e-mail errado, sem código, código errado, expirado, consumido, esgotado): mesmas instruções, inclusive o UPDATE de tentativa (0 linhas quando não há código). Todo caminho faz uma **escrita durável** (marca transitória inserida e apagada em `access_code_verify_marks`), então o commit **sempre espera o flush do WAL**. Consumo e tentativas estão em disco **antes** da resposta e do cookie (§6). |
| Permissão no navegador | Cookie `infinity_orcamentos`: httpOnly, SameSite=Lax, `path=/orcamento`, 24 h, até 10 orçamentos. Formato estrito: `uuid.exp.mac`. O `mac` é um HMAC (`AUTH_SECRET`) sobre orçamento + prazo + destinatário da época. O e-mail **não** vai no cookie. Trocar o e-mail do orçamento revoga as permissões já emitidas. Cookie malformado é ignorado e nunca lança (F3). |
| Acesso pela conta | Conta com sessão válida (não revogada nem expirada) e e-mail **comprovado** igual ao e-mail atual do orçamento. |
| Aceitar/recusar | O formulário envia só o id e a escolha. Numa **transação com a linha travada**, o servidor confere a autorização, o estado `sent`, a validade, a troca condicional e a auditoria (`via: code\|account`). Repetir a mesma resposta não muda nada (`changed: false`); a resposta oposta vira conflito. |
| Limites | Pedir: por IP (20/15 min) e por e-mail (3/15 min). Validar: por IP (30/15 min) + 5 tentativas por código. Responder: por IP (30/15 min) para qualquer chamada; por orçamento (10/15 min) **só depois da autorização** (F1). Os limites de pedir e validar são **compartilhados** com a consulta de pedido (mesma caixa de entrada, mesmo IP). |
| IP | Chave de limite `rateLimitIpKey`. Sem política (`CLIENT_IP_SOURCE=none`, o padrão, ausência **deliberada**) → `null`: o limite por IP é pulado, porque uma chave comum trancaria todos os clientes. Ficam os limites por e-mail, por código e por orçamento. **Com política configurada**, só a cauda escrita pelo proxy conta (as `TRUSTED_PROXY_HOPS` últimas entradas do X-Forwarded-For, IPv6 normalizado): lista longa, header gigante ou lixo à esquerda são ignorados e **não** desligam o limite. Sem IP utilizável na posição confiável (acesso direto ao origin, cadeia curta, valor inválido), a requisição vai para o balde próprio `ip-indisponivel:<origem>`, onde tráfego legítimo atrás do proxy nunca cai. |
| CSRF | Validar e responder exigem `Origin` **presente e igual** a `NEXT_PUBLIC_SITE_URL`, além da checagem do Next. O Next aceita POST sem Origin e confia em `X-Forwarded-Host`; a regra própria fecha esses dois casos. |
| Painel e job | A mudança de estado pelo admin é condicional ao estado que o atendente **viu** (`expectedFrom`, campo do formulário); o job de expiração e a conversão em pedido também são condicionais. Uma decisão obsoleta vira conflito, nunca sobrescreve (F4). A reconsideração (recusado/expirado → em análise) continua permitida. |

## 2. Rollback (F5) — imagens elegíveis e acesso fechado

**Imagem elegível** é a que contém **todas** as correções do SEC-01 e passou pelo CI e pela revisão independente que a aprovou. Na prática:
- a imagem aprovada do merge desta PR (ou posterior aprovada);
- até o merge, o SHA final desta PR registrado no corpo do PR depois do CI verde.

Compatibilidade de schema **não** torna uma imagem elegível. Não são elegíveis:

| Imagem | Motivo |
|---|---|
| Qualquer imagem anterior ao SEC-01 (ex.: 66800c9) | Reabre ver/aceitar/recusar por número + e-mail. |
| 57e1153, 77ac277 (SEC-01 inicial) | Sem interruptor; contêm F1–F4 e R1–R3. |
| da32f7e, 0acd5dd | Bypass do limite por IP via X-Forwarded-For abusivo; sinal de tempo na validação. |
| 1cb72fa | Sinal de tempo na validação (e-mail confere: AUC 0,85–0,96 pela action HTTP). |
| 7d191cc | **Regressão de durabilidade:** `synchronous_commit` desligado na validação. Numa queda do banco, um código já **confirmado** voltava a ser utilizável e as tentativas erradas zeravam (provado em §6). |

1. **Rollback de comportamento (o normal):** na imagem elegível em produção, definir `QUOTE_PUBLIC_ACCESS=closed` e reiniciar.
   - Pedir, validar, ver e responder ficam fechados, inclusive pela conta.
   - A página mostra "temporariamente indisponível".
   - Painel, pedidos e o resto continuam.
   - Para reabrir: `QUOTE_PUBLIC_ACCESS=open`.
2. **A imagem elegível atual está quebrada:**
   - subir a **imagem elegível anterior** com `QUOTE_PUBLIC_ACCESS=closed` já definido **antes** de ela receber tráfego;
   - se não houver nenhuma, corrigir para a frente (*roll-forward*), mantendo o acesso fechado.
   - Não há caminho suportado que coloque no ar, com a consulta aberta, uma imagem não elegível.
3. **Schema:** a migration é aditiva e **não precisa ser revertida** para nenhuma imagem funcionar.
   - Migrations do SEC-01: `20261020120000_quote_access_codes` e `20261021120000_access_code_verify_marks` (tabela sempre vazia).
   - O script `scripts/dev/rollback-sec01.sql` existe só para **remover o SEC-01 de vez**, ao substituí-lo por uma correção equivalente que não use `quote_id`.
   - Ordem obrigatória:
     1. `QUOTE_PUBLIC_ACCESS=closed` em todas as instâncias;
     2. deploy da imagem substituta e **drenagem** (nenhuma instância do SEC-01 atendendo);
     3. backup (no servidor: `pnpm ops:backup-offsite`, cifrado — o `pnpm ops:backup` é só de desenvolvimento);
     4. script em transação;
     5. remover a linha em `_prisma_migrations`.
   - O que o script faz:
     - apaga **só** os códigos `quote_access` (temporários, de 10 min) e a tabela de marcas (sempre vazia);
     - remove a coluna e volta os CHECKs;
     - preserva orçamentos, pedidos, códigos das outras finalidades e dados comerciais (verificado).
4. **Deploy:** aplicar a migration **antes** da imagem nova. A imagem do SEC-01 sobre o schema antigo falha em *todos* os códigos de acesso (coluna inexistente), inclusive na consulta de pedido e na confirmação de e-mail (E2).

## 3. Compatibilidade verificada (local, bancos `_test` descartáveis — não roda no CI)

| Cenário | Resultado |
|---|---|
| Instalação do zero: main + SEC-01 (26 migrations) e PR #9 + SEC-01 (36, com a tabela de marcas da revisão 7d191cc) | OK, 0 falhas |
| Revisão 7d191cc: main + SEC-01 → depois as 10–19; rollback seletivo das DUAS migrations do SEC-01; reaplicação | Schema idêntico ao da instalação do zero; após o rollback, idêntico ao do PR #9 sozinho |
| SEC-01 aplicada **antes** das migrations 10–19 do PR #9; depois deploy combinado | O Prisma aplicou as 10 pendentes; schema final **idêntico** ao da instalação do zero |
| Upgrade com códigos antigos (`verify_email`, `password_reset`, `login`) | Preservados; `quote_id` nulo; CHECKs válidos |
| Rollback seletivo no banco combinado | Schema **idêntico** ao do PR #9 sozinho; orçamento e código de outra finalidade preservados; reaplicação idêntica |
| E1: imagem base (66800c9) × schema com SEC-01 | Testes de orçamento e conta da base: 26/26 |
| E2: imagem SEC-01 × schema sem SEC-01 | **Falha** (`quote_id` inexistente), por isso a migration vai antes do deploy |
| E3: imagem combinada (PR #9 + SEC-01) × schema combinado | SEC-01, orçamentos, conta, manutenção, Checkout Pro e R-38: 23 arquivos / 344 testes |
| `schema.prisma` combinado com o PR #9 | Merge sem conflito; modelos e enums idênticos aos do PR #9, mais só o que é do SEC-01: o vínculo `quoteId` em `CustomerAccessCode`/`Quote` e o modelo `AccessCodeVerifyMark` (tabela `access_code_verify_marks`, revisão 7d191cc) |

**Antes do merge:** comparar com a main mais recente. Se #8/#9 tiverem entrado:
1. atualizar esta branch (merge, sem rebase);
2. rever `schema.prisma` e a ordem das migrations;
3. repetir os cenários acima e a suíte completa;
4. exigir CI verde no SHA final.

Se alguma premissa mudar, parar e reportar.

## 4. Limitações e riscos residuais (registrados em `RISK_REGISTER.md`, R-51 a R-59 e R-72; o antigo R-50 é o R-71)

- **Limitadores em memória, por processo:** com várias instâncias, a cota se multiplica. Os limites de pedir e validar são compartilhados entre pedido e orçamento.
- **Permissão bearer:** quem tiver o cookie acessa aquele orçamento por até 24 h. Não há revogação individual; só expira ou cai com a troca de destinatário.
- **Envio de e-mail não durável:** a emissão e o envio rodam em segundo plano, sem fila nem nova tentativa. Se o processo cair ou o e-mail falhar, o cliente pede outro código (os limites permitem). A entrega real depende do provedor configurado (Resend); em dev/E2E, o e-mail vai para `storage/dev-outbox`.
- **Diferença de tempo na validação (resíduo medido, não eliminado):** na configuração final **durável**, pela action HTTP em localhost, com 600 amostras por caso (duas rodadas de 300), sobra +0,53 ms para "código ativo com código errado × e-mail errado" (AUC 0,54, IC [+0,15, +0,81]). "E-mail confere sem código" e "número existe" não se distinguem (IC cruza 0). A exploração prática é estimada, não provada impossível. Detalhes e limites em §5.
- **Sem política de IP (`none`):** não há limite por IP nos fluxos de orçamento; o custo de banco de validações em massa fica limitado só pelos limites por e-mail e por código. Com política configurada, entrada abusiva não desliga o limite (R3b). O login do **painel** (`resolveClientIp`) ainda trata header recusado como "sem IP" (R-57, preexistente, fora do escopo).
- **Pedidos (fora do escopo; antigo R-50 deste trilho, hoje R-71 — corrigido pelo PR #21 com permissão assinada, já na `main`):** o cookie `infinity_orders` guarda UUIDs **sem assinatura**; quem conhece o UUID de um pedido fabrica o cookie e abre `/pedido/[id]`.
- **Itens do orçamento:** ~~edição concorrente com a conversão não serializada~~ — fechado: as edições do painel travam a linha do orçamento (#13) e, desde a revisão de 10/10, a conversão em pedido também (R-56).

## 5. Medição de tempo da validação (local — não roda no CI; revisões sobre 0acd5dd e 7d191cc)

**Método:**
- Build de produção e banco `_test`, com o servidor em `CLIENT_IP_SOURCE=x-forwarded-for` (o harness faz o papel do proxy). As quotas são as reais: cada requisição sai de um IP distinto, como um atacante distribuído, e nenhum limite foi desligado.
- POST real da Server Action `verifyQuoteCodeAction` em `/orcamento` com `Origin` válido.
- 7 casos, amostra fresca por requisição (orçamento e código criados no banco para cada uma), ordem embaralhada, 300 amostras por caso após 20 de aquecimento.
- Estatística: mediana, Mann-Whitney (z e AUC) e IC de 95% por bootstrap.
- Script: `scripts/dev/sec01-timing/` (recusa banco que não seja `_test`). Medido numa máquina só, com banco local (`fsync=on`, `synchronous_commit=on`, os padrões).

**Configuração final (durável), duas rodadas independentes somadas = 600 amostras por caso.** Δ mediana em relação a B ("existente/e-mail errado"):

| Comparação | 1cb72fa | 7d191cc (sem flush — **rejeitado**) | **Final durável (600/caso)** |
|---|---|---|---|
| C "e-mail confere, sem código ativo" | +1,68 ms, AUC 0,85 | +0,14 ms, AUC 0,52 | −0,15 ms, AUC 0,48, IC [−0,50, +0,14] |
| D "e-mail confere, código ativo e errado" | +3,66 ms, AUC 0,96 | +0,37 ms, AUC 0,57 | **+0,53 ms, AUC 0,54, IC [+0,15, +0,81], z = 2,6** |
| A "número inexistente" | −0,83 ms, AUC 0,28 | −0,30 ms, AUC 0,44 | −0,25 ms, AUC 0,48, IC [−0,61, +0,17] |
| E/F/G × D (expirado, consumido, esgotado) | −1,9 ms | ≈ 0 a −0,34 ms | −0,17 / −0,53 / −0,45 ms |

As duas rodadas isoladas deram, para D × B: +0,58 ms (AUC 0,55, IC [+0,07, +1,01]) e +0,45 ms (AUC 0,54, IC [−0,08, +1,06]). Com a escrita durável, a latência absoluta subiu para cerca de 13–15 ms (um fsync por validação).

**Diferença estatística × exploração prática:**
- **Estatística:** sobra um resíduo **detectável** no caso D (só com centenas de amostras; z = 2,6 em 600 por caso). C e A não são distinguíveis nesta medição (IC cruza 0). F × D e G × D também diferem um pouco, mas isso só distingue estados do código para quem **já** sabe que o e-mail confere; não revela nada novo.
- **Prática (estimativa de ordem de grandeza, não prova de impossibilidade):**
  - Com AUC 0,54 por amostra (modelo gaussiano, d′ ≈ 0,15), decidir "o e-mail confere?" com 75% de acerto exige cerca de 80 amostras por e-mail adivinhado; com 90%, cerca de 280.
  - Para colher amostras de D, o atacante precisa fazer o sistema **emitir um código ao dono verdadeiro**: são 5 tentativas por código e 3 códigos por e-mail a cada 15 min.
  - Isso dá cerca de 16 a 56 e-mails de código no e-mail da vítima e de 1,3 a 4,7 h **por palpite**, numa rede tão estável quanto o localhost.
  - Pela internet, a variação é de milissegundos, maior que o resíduo de 0,5 ms.
- **Limites desta conclusão:**
  - uma máquina, banco local, sem carga concorrente;
  - limites por processo (com várias instâncias, a cota por e-mail se multiplica, R-51);
  - um atacante com estatística melhor ou rede mais estável pode precisar de menos amostras.
- **O resíduo não foi eliminado.** Se a infraestrutura de produção mostrar oráculo prático, a próxima medida é padronizar o tempo de resposta.

## 6. Durabilidade da validação (revisões 7d191cc e 21068f1)

**Garantia:** quando a validação devolve "ok" (e a action grava o cookie), o **consumo** do código já está no WAL **em disco**; as **tentativas** erradas também. Depois de uma **queda do servidor PostgreSQL e recuperação pelo WAL**, um código confirmado continua consumido e as tentativas não voltam.

**Como:** todo caminho de validação grava (marca transitória em `access_code_verify_marks`, inserida e apagada na mesma transação), então o commit sempre espera o flush. Nada foi afrouxado: sem `synchronous_commit off` e sem mudança de `fsync`, WAL ou configuração do banco.

**Escopo da garantia:** ela vale nas condições efetivas abaixo. Não cobre:
- **Restore de backup:** voltar para um backup anterior devolve o estado do backup. Um código consumido depois do backup volta não consumido, mas expira em ≤ 10 min, e um código de 10 min dificilmente sobrevive ao tempo de um restore. Mesmo assim, a garantia **não** se estende a restore.
- **Failover para réplica:** com replicação **assíncrona**, um commit confirmado no primário pode não ter chegado à réplica promovida. Nesse caso o consumo e as tentativas se perdem como em qualquer outra escrita do sistema (pedidos, pagamentos). Só replicação **síncrona** (`synchronous_standby_names` + `synchronous_commit` ≥ `remote_write`/`on`) estende a garantia ao failover.
- **Queda do sistema operacional ou do disco:** depende de `fsync=on` e de o disco/controladora respeitar o flush. Não foi simulada (a prova derruba o processo do PostgreSQL, não a máquina).

**Prova executável (local, não roda no CI):** `scripts/dev/sec01-durability/run.sh`.
- Cria um cluster **descartável**: `initdb` em diretório temporário, porta e socket próprios, banco `sec01_crash_test`, tudo apagado no fim. Nunca toca o banco de desenvolvimento, o da suíte nem o de produção.
- **Configuração efetiva conferida pelo script antes de testar** (`pg_settings`): `fsync=on`, `synchronous_commit=on`, `full_page_writes=on` (os padrões) e `wal_writer_delay=10s`. Este último impede a escrita do WAL em segundo plano: um commit que não espera o flush se perde de forma determinística, sem mudar nada para quem espera.
- Queda com `pg_ctl stop -m immediate` logo depois que a validação responde. O script exige que o servidor esteja de fato parado e que o log mostre recuperação pelo WAL, e confere no banco com **asserções**:
  - **consumo:** `consumed_at` preenchido;
  - **tentativas:** `attempts = 3` e o código ainda ativo.
- **Modos:**
  - `--mode verify` aprova a correção (só a saída 0 aprova);
  - `--mode reproduce` reproduz o bug numa revisão antiga.
- **Código de saída, sempre sobre a garantia:** 0 = mantida, 1 = violada, 2 = erro do harness (sem veredito). Reproduzir o bug sai com 1 e **nunca** aparece como verde.
- `--rev <commit>` testa outra revisão: o harness cria um worktree **descartável** daquela revisão e o remove no fim, sem alterar nenhum checkout. O harness em si é sempre o atual.

**Resultados (locais, execução de 08/10/2026):**

| Execução | Consumo após a queda | Tentativas após a queda | Saída |
|---|---|---|---|
| `--mode reproduce --rev 7d191cc` | `consumed_at` **NULO** (o código confirmado voltou a ser utilizável) | `attempts=0` (esperado 3) | **1**: bug reproduzido; não é teste verde |
| `--mode verify --rev 7d191cc` | NULO | 0 | **1**: REPROVA |
| `--mode verify --rev 21068f1` | preenchido | 3 | **0**: passa |
| Erros do harness (revisão inexistente, modo ausente, porta ocupada, código não emitido) | — | — | **2**: sem veredito |

**Conferência no ambiente real (antes de produção; sem alterar nada, só leitura):**
1. No banco de produção:
   ```sql
   SELECT name, setting FROM pg_settings
   WHERE name IN ('fsync','synchronous_commit','full_page_writes','synchronous_standby_names','wal_level');
   ```
   - Esperado: `fsync=on`, `full_page_writes=on` e `synchronous_commit` = `on` (ou `remote_write`/`remote_apply`).
   - `off` ou `local` com réplica de failover, ou `fsync=off`, quebram a garantia.
2. Se o banco for gerenciado (RDS, Cloud SQL etc.), conferir na documentação do provedor se o failover é síncrono e qual janela de perda (RPO) ele declara.
3. Registrar o resultado no checklist de lançamento.
4. Não mudar a configuração do PostgreSQL para "passar": se algo divergir, a decisão é do dono.
