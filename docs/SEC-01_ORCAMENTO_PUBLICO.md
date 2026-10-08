# SEC-01 — Acesso público a orçamento (estado real)

> PR #10 (`claude/sec-01-quote-access`), base `main` 66800c9. Revisão independente aplicada sobre 77ac277.
> Só está aqui o que foi verificado em teste ou execução; limitações estão ditas como limitações.

## 1. Comportamento final

| Etapa | Regra |
|---|---|
| Pedir código (`/orcamento`, número + e-mail) | Resposta **sempre igual** ("se corresponderem, enviaremos um código"). A resposta sai **antes** de procurar o orçamento: a busca, a emissão e o envio rodam em segundo plano (R1). O código só é emitido se o número e o e-mail do orçamento baterem. |
| Código | 6 dígitos (`randomInt`), só o HMAC no banco, validade de 10 min, 5 tentativas. É de uso único e preso ao orçamento (`customer_access_codes.quote_id`). |
| "Só o último vale" | Escopo **(e-mail, finalidade)**: um pedido novo invalida os códigos anteriores dessa finalidade para esse e-mail, de qualquer orçamento. Emitir e consumir passam pela mesma trava de transação (`pg_advisory_xact_lock`), inclusive para pedido, confirmação de e-mail e senha (F2). |
| Validar código | O código vale só para o **destinatário atual** do orçamento, conferido com a linha travada (`FOR SHARE`, R2). Número inexistente percorre o mesmo caminho que e-mail errado (R1). |
| Permissão no navegador | Cookie `infinity_orcamentos`: httpOnly, SameSite=Lax, `path=/orcamento`, 24 h, até 10 orçamentos. Formato estrito: `uuid.exp.mac`. O `mac` é um HMAC (`AUTH_SECRET`) sobre orçamento + prazo + destinatário da época. O e-mail **não** vai no cookie. Trocar o e-mail do orçamento revoga as permissões já emitidas. Cookie malformado é ignorado e nunca lança (F3). |
| Acesso pela conta | Conta com sessão válida (não revogada nem expirada) e e-mail **comprovado** igual ao e-mail atual do orçamento. |
| Aceitar/recusar | O formulário envia só o id e a escolha. Numa **transação com a linha travada**, o servidor confere a autorização, o estado `sent`, a validade, a troca condicional e a auditoria (`via: code\|account`). Repetir a mesma resposta não muda nada (`changed: false`); a resposta oposta vira conflito. |
| Limites | Pedir: por IP (20/15 min) e por e-mail (3/15 min). Validar: por IP (30/15 min) + 5 tentativas por código. Responder: por IP (30/15 min) para qualquer chamada; por orçamento (10/15 min) **só depois da autorização** (F1). Os limites de pedir e validar são **compartilhados** com a consulta de pedido (mesma caixa de entrada, mesmo IP). |
| IP | Só de origem confiável (`CLIENT_IP_SOURCE`/`TRUSTED_PROXY_HOPS`, `resolveClientIp`, IPv6 normalizado). Sem política (`none`, o padrão) o IP é `null`: os limites por IP são **pulados**, porque uma chave comum trancaria todos os clientes. Valem os limites por e-mail, por código e por orçamento (R3). |
| CSRF | Validar e responder exigem `Origin` **presente e igual** a `NEXT_PUBLIC_SITE_URL`, além da checagem do Next. O Next aceita POST sem Origin e confia em `X-Forwarded-Host`; a regra própria fecha esses dois casos. |
| Painel e job | A mudança de estado pelo admin é condicional ao estado que o atendente **viu** (`expectedFrom`, campo do formulário); o job de expiração e a conversão em pedido também são condicionais. Uma decisão obsoleta vira conflito, nunca sobrescreve (F4). A reconsideração (recusado/expirado → em análise) continua permitida. |

## 2. Rollback (F5)

**Nunca volte para uma imagem anterior ao SEC-01.** Ela reabre ver/aceitar/recusar por número + e-mail.

1. **Rollback seguro (preferido, sem banco):** definir `QUOTE_PUBLIC_ACCESS=closed` e reiniciar.
   - Pedir, validar, ver e responder ficam fechados, inclusive pela conta.
   - A página mostra "temporariamente indisponível".
   - O painel e todo o resto continuam.
   - Para reabrir: `QUOTE_PUBLIC_ACCESS=open`.
2. **Voltar para um commit anterior do próprio SEC-01:** permitido, porque o schema é o mesmo.
3. **Schema:** a migration é aditiva e **não precisa ser revertida** para nenhuma imagem funcionar.
   - Uma imagem anterior ao SEC-01 roda sobre o schema novo (E1, abaixo), mas não deve ser usada (passo 0).
   - `scripts/dev/rollback-sec01.sql` existe só para **remover o SEC-01 de vez**, ao substituí-lo por uma correção equivalente que não use `quote_id`.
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

## 4. Limitações e riscos residuais (registrados em `RISK_REGISTER.md`, R-50 a R-56)

- **Limitadores em memória, por processo:** com várias instâncias, a cota se multiplica. Os limites de pedir e validar são compartilhados entre pedido e orçamento.
- **Permissão bearer:** quem tiver o cookie acessa aquele orçamento por até 24 h. Não há revogação individual; só expira ou cai com a troca de destinatário.
- **Envio de e-mail não durável:** a emissão e o envio rodam em segundo plano, sem fila nem nova tentativa. Se o processo cair ou o e-mail falhar, o cliente pede outro código (os limites permitem). A entrega real depende do provedor configurado (Resend); em dev/E2E, o e-mail vai para `storage/dev-outbox`.
- **Diferença de tempo na validação:** sobra uma diferença de cerca de 0,3 ms entre os caminhos, medida dentro do processo (mediana de 3,83 ms × 4,15 ms). Na rede, a variação é muito maior.
- **Sem política de IP:** sem `CLIENT_IP_SOURCE` não há limite por IP nos fluxos de orçamento, e o custo de banco de validações em massa não é limitado por IP.
- **Pedidos (fora do escopo, R-50):** o cookie `infinity_orders` guarda UUIDs **sem assinatura**; quem conhece o UUID de um pedido fabrica o cookie e abre `/pedido/[id]`.
- **Itens do orçamento:** editar itens/termos no painel confere o estado num snapshot (a mesma `assertEditable` de antes). Uma edição concorrente com a conversão não é serializada.
