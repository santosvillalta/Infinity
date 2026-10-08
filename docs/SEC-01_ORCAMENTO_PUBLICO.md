# SEC-01 — Acesso público a orçamento (estado real)

> PR #10 (`claude/sec-01-quote-access`), base `main` 66800c9. Duas revisões independentes aplicadas (sobre 77ac277 e sobre
> 0acd5dd). **Status: aguardando nova revisão independente e aprovação visual — não está aprovado nem mergeado.**
> Só está aqui o que foi verificado em teste ou execução; limitações estão ditas como limitações.

## 1. Comportamento final

| Etapa | Regra |
|---|---|
| Pedir código (`/orcamento`, número + e-mail) | Resposta **sempre igual** ("se corresponderem, enviaremos um código"). A resposta sai **antes** de procurar o orçamento: a busca, a emissão e o envio rodam em segundo plano (R1). O código só é emitido se o número e o e-mail do orçamento baterem. |
| Código | 6 dígitos (`randomInt`), só o HMAC no banco, validade de 10 min, 5 tentativas. É de uso único e preso ao orçamento (`customer_access_codes.quote_id`). |
| "Só o último vale" | Escopo **(e-mail, finalidade)**: um pedido novo invalida os códigos anteriores dessa finalidade para esse e-mail, de qualquer orçamento. Emitir e consumir passam pela mesma trava de transação (`pg_advisory_xact_lock`), inclusive para pedido, confirmação de e-mail e senha (F2). |
| Validar código | O código vale só para o **destinatário atual** do orçamento (lido na validação; R2). Caminho de banco **uniforme** em todos os casos de falha (inexistente, e-mail errado, sem código, código errado, expirado, consumido, esgotado): mesmas instruções, inclusive o UPDATE de tentativa (0 linhas quando não há código), e commit **sem esperar o flush do WAL** (§5). |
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
   - O script `scripts/dev/rollback-sec01.sql` existe só para **remover o SEC-01 de vez**, ao substituí-lo por uma correção equivalente que não use `quote_id`.
   - Ordem obrigatória:
     1. `QUOTE_PUBLIC_ACCESS=closed` em todas as instâncias;
     2. deploy da imagem substituta e **drenagem** (nenhuma instância do SEC-01 atendendo);
     3. backup (`pnpm ops:backup`);
     4. script em transação;
     5. remover a linha em `_prisma_migrations`.
   - O que o script faz:
     - apaga **só** os códigos `quote_access` (temporários, de 10 min);
     - remove a coluna e volta os CHECKs;
     - preserva orçamentos, pedidos, códigos das outras finalidades e dados comerciais (verificado).
4. **Deploy:** aplicar a migration **antes** da imagem nova. A imagem do SEC-01 sobre o schema antigo falha em *todos* os códigos de acesso (coluna inexistente), inclusive na consulta de pedido e na confirmação de e-mail (E2).

## 3. Compatibilidade verificada (bancos `_test` descartáveis)

| Cenário | Resultado |
|---|---|
| Instalação do zero: main + SEC-01 (25 migrations) e PR #9 + SEC-01 (35) | OK, 0 falhas |
| SEC-01 aplicada **antes** das migrations 10–19 do PR #9; depois deploy combinado | O Prisma aplicou as 10 pendentes; schema final **idêntico** ao da instalação do zero |
| Upgrade com códigos antigos (`verify_email`, `password_reset`, `login`) | Preservados; `quote_id` nulo; CHECKs válidos |
| Rollback seletivo no banco combinado | Schema **idêntico** ao do PR #9 sozinho; orçamento e código de outra finalidade preservados; reaplicação idêntica |
| E1: imagem base (66800c9) × schema com SEC-01 | Testes de orçamento e conta da base: 26/26 |
| E2: imagem SEC-01 × schema sem SEC-01 | **Falha** (`quote_id` inexistente), por isso a migration vai antes do deploy |
| E3: imagem combinada (PR #9 + SEC-01) × schema combinado | SEC-01, orçamentos, conta, manutenção, Checkout Pro e R-38: 23 arquivos / 344 testes |
| `schema.prisma` combinado com o PR #9 | Merge sem conflito; modelos e enums idênticos ao PR #9 + só o vínculo `quoteId` |

**Antes do merge:** comparar com a main mais recente. Se #8/#9 tiverem entrado:
1. atualizar esta branch (merge, sem rebase);
2. rever `schema.prisma` e a ordem das migrations;
3. repetir os cenários acima e a suíte completa;
4. exigir CI verde no SHA final.

Se alguma premissa mudar, parar e reportar.

## 4. Limitações e riscos residuais (registrados em `RISK_REGISTER.md`, R-50 a R-57)

- **Limitadores em memória, por processo:** com várias instâncias, a cota se multiplica. Os limites de pedir e validar são compartilhados entre pedido e orçamento.
- **Permissão bearer:** quem tiver o cookie acessa aquele orçamento por até 24 h. Não há revogação individual; só expira ou cai com a troca de destinatário.
- **Envio de e-mail não durável:** a emissão e o envio rodam em segundo plano, sem fila nem nova tentativa. Se o processo cair ou o e-mail falhar, o cliente pede outro código (os limites permitem). A entrega real depende do provedor configurado (Resend); em dev/E2E, o e-mail vai para `storage/dev-outbox`.
- **Diferença de tempo na validação (resíduo medido, não eliminado):** pela action HTTP em localhost, com 300 amostras por caso, sobram cerca de +0,37 ms para "código ativo com código errado × e-mail errado" (AUC 0,57) e −0,30 ms para "número inexistente × existente" (AUC 0,44). Detalhes e limites em §5.
- **Sem política de IP (`none`):** não há limite por IP nos fluxos de orçamento; o custo de banco de validações em massa fica limitado só pelos limites por e-mail e por código. Com política configurada, entrada abusiva não desliga o limite (R3b). O login do **painel** (`resolveClientIp`) ainda trata header recusado como "sem IP" (R-57, preexistente, fora do escopo).
- **Pedidos (fora do escopo, R-50):** o cookie `infinity_orders` guarda UUIDs **sem assinatura**; quem conhece o UUID de um pedido fabrica o cookie e abre `/pedido/[id]`.
- **Itens do orçamento:** editar itens/termos no painel confere o estado num snapshot (a mesma `assertEditable` de antes). Uma edição concorrente com a conversão não é serializada.

## 5. Medição de tempo da validação (revisão sobre 0acd5dd, item 2)

**Método:**
- Build de produção e banco `_test`, com o servidor em `CLIENT_IP_SOURCE=x-forwarded-for` (o harness faz o papel do proxy). As quotas são as reais: cada requisição sai de um IP distinto, como um atacante distribuído, e nenhum limite foi desligado.
- POST real da Server Action `verifyQuoteCodeAction` em `/orcamento` com `Origin` válido.
- 7 casos, amostra fresca por requisição (orçamento e código criados no banco para cada uma), ordem embaralhada, 300 amostras por caso após 20 de aquecimento.
- Estatística: mediana, Mann-Whitney (z e AUC) e IC de 95% por bootstrap.
- Script: `scripts/dev/sec01-timing/` (recusa banco que não seja `_test`).

**Resultados (Δ mediana em relação a B, "existente/e-mail errado"):**

| Comparação | 1cb72fa (antes) | Caminho uniforme + `FOR SHARE` | Final (leitura sem trava + commit sem esperar flush) |
|---|---|---|---|
| C "e-mail confere, sem código ativo" | +1,68 ms, AUC 0,85 | +0,12 ms, AUC 0,51 | +0,14 ms, AUC 0,52 (IC cruza 0) |
| D "e-mail confere, código ativo e errado" | +3,66 ms, AUC 0,96 | +0,06 ms, AUC 0,53 | **+0,37 ms, AUC 0,57** (IC [+0,11, +0,56]) |
| A "número inexistente" | −0,83 ms, AUC 0,28 | −0,91 ms, AUC 0,31 | **−0,30 ms, AUC 0,44** (IC [−0,57, −0,09]) |
| E/F/G (expirado, consumido, esgotado × D) | −1,9 ms | ≈ 0 | −0,34 / −0,13 / −0,17 ms |

**Conclusão e limites:**
- O sinal forte ("o e-mail confere?", AUC 0,85–0,96 **por amostra**) foi eliminado.
- Sobra um resíduo **estatisticamente detectável com centenas de amostras em localhost**. Ele **não** foi provado explorável na prática:
  - o caso D exige que o atacante já tenha feito o sistema emitir um código para o e-mail adivinhado (o que manda um e-mail ao dono verdadeiro);
  - cada código aceita no máximo 5 tentativas, e são 3 códigos por e-mail a cada 15 min, ou seja, ≤ 15 amostras por e-mail adivinhado a cada 15 min;
  - pela internet, a variação de rede (milissegundos) é muito maior que 0,3 ms.
- A medição foi feita numa máquina só, com banco local. Outra infraestrutura (disco, rede, carga) muda os números.
- "Número existe" tem pouco valor (os números são sequenciais) e o resíduo é pequeno, mas **não** foi eliminado.
- **Troca consciente:** a transação de validação não espera o flush do WAL. Numa queda do banco, a última tentativa ou o último consumo de um código de 10 min pode se perder, o que no máximo devolve uma tentativa. Isso nunca libera acesso sem o código certo.
