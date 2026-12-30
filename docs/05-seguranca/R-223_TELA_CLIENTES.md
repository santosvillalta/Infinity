# R-223 — Tela "Clientes" do painel, PR A (visão geral e lista), só da Administração

> Arquiteto 53, 22/12/2026, sobre `main` `8e217b88` (= produção). Desenho aprovado pelo dono (v2, 21/12):
> `coordenacao\portfolio\2026-12-21-tela-clientes\processo\`. Número R-223 reservado pela Coordenação 14.
> **No ar desde 22/12/2026** (`dbb926e2`, #256). Escrito **antes** do código (CLAUDE.md, item 3). Ficha do cliente = PR B; etiquetas, anotações e planilha = PR C.

## 1. O que muda
- **Permissão nova `customers.overview`**, só do papel `admin`. Migration de DADOS `20261222130000_customers_overview_permission`
  (nenhuma tabela ou coluna), no molde da `20261108140000_coupons_permission`. A antiga `customers.read` continua como está (o
  Atendimento segue lendo o nome e o e-mail do cliente dentro do pedido e da conversa); ela **deixa** de abrir `/admin/clientes`.
- **Rota `/admin/clientes`** passa a exigir `customers.overview` no middleware (`config/admin-menu.ts`) e no serviço
  (`requirePermission` em `src/modules/customers/customers-admin.service.ts`). O item do menu "Lista de clientes" (grupo Clientes) aparece só
  para quem tem a permissão.
- **Tela só de leitura:** números do topo, dois gráficos (contas novas por mês, estados que mais compram), lista com busca, filtros,
  ordenação e páginas **feitos no banco** (SQL parametrizado; nada é filtrado na memória). Nenhuma escrita além do registro no histórico.

## 2. Regras de dado (de onde vem cada número)
| Item | Fonte |
|---|---|
| Quem aparece | `customers` com `deleted_at IS NULL`; conta (`is_guest = false`) sempre; visitante (`is_guest = true`) só se fez pedido (ex.: quem só recebeu orçamento não entra). |
| Dinheiro (total pago, gasto médio, estados) | **só** a view `v_sale_lines_profit` do Financeiro, canal `site`, `order_ref = orders.id`: pedido pago/preparando/enviado/entregue, itens − desconto + frete − estorno confirmado. Nenhuma conta nova. Teste: a soma por cliente + a dos excluídos = o faturamento do canal site no Financeiro. |
| Pedidos pagos | `COUNT(DISTINCT order_ref)` na mesma view. Cancelado, estornado e não pago não contam. |
| Já entrou / último acesso | `customer_sessions` (existe linha = entrou; maior `last_seen_at`). Limite conhecido no PLANO: se um dia houver limpeza de sessões, conta a menos. |
| Falta confirmar | conta (`is_guest = false`) com `email_verified_at IS NULL`. Quem comprou sem conta e começou o cadastro sem confirmar segue "Sem conta" (o cadastro só vale confirmado — R-99/R-104). |
| Sumido | última compra paga há 90 dias ou mais. |
| Empresa | `document_type = 'cnpj'` ou `company_name` preenchido. |
| Estado / cidade | endereço padrão da conta; sem ele, o do último pedido pago. |
| Veio por parceiro / usou cupom | algum pedido com `partner_id` / `coupon_code`. |
| Carrinho parado | carrinho da conta, com item e não vencido (`expires_at` no futuro). |
| Atendimento aberto | `support_cases.status <> 'resolved'`. |
| Contas novas | `created_at` (= primeiro contato; limite do PLANO: quem comprou sem conta e depois criou conta conta na data da compra). |

## 3. Dado pessoal e trilha
- Documento (CPF/CNPJ) **nunca** sai inteiro do serviço: a lista não o mostra; o campo devolvido já vem mascarado (`maskDocument`). Sem IP,
  sem cartão, sem senha, sem endereço completo (só cidade/UF).
- **Abrir a lista grava `AuditLog`** (`customers.list.viewed`, ator = usuário, com a página e os NOMES dos filtros usados; **sem o texto
  buscado**, que pode ser um e-mail). O registro é gravado ANTES da leitura; se falhar, o serviço lança erro e a lista não aparece.
- A busca (nome, empresa, e-mail, telefone) é busca de tela da equipe: `ILIKE` com `%`, `_` e `\` escapados (curinga digitado vira
  texto). Nunca é usada para identificar uma pessoa (skill `infinity-secure-change`).

## 4. Cenários de falha e como ficam
| Cenário | Comportamento |
|---|---|
| Atendimento, Estoque ou Financeiro abre `/admin/clientes` | middleware recusa (rota exige `customers.overview`); a página mostra "Sem permissão"; o serviço lança `ForbiddenError` e não grava nada. |
| Conta excluída/anonimizada | não aparece em lista, número nem gráfico (`deleted_at IS NULL` em todas as consultas). |
| Pedido cancelado, estornado ou não pago | não soma (vem da view, que só tem pedido pago e desconta estorno confirmado). |
| Duas páginas com o mesmo valor de ordenação | ordem estável: desempate por `id`; nenhum cliente repete nem some entre páginas. |
| Histórico fora (falha ao gravar o `AuditLog`) | erro; a lista não é lida nem mostrada. |
| Parâmetro de URL forjado (ordenação, filtro, página) | lista fechada (Zod); valor desconhecido vira o padrão; página limitada. SQL só com parâmetros. |
| Clique duplo / duas abas | só leitura: cada abertura gera um registro no histórico (aceito). |
| Base grande | medido com 50 mil clientes de teste: ~5 s caíram para ~1 s lendo numa transação só leitura com `SET LOCAL jit = off` (o custo era a compilação JIT do Postgres, não falta de índice); nenhum índice novo (`docs/evidence/r223-clientes/explain.log`). |

## 5. Plano de rollback
1. **No servidor, o banco vai antes do código:** o `infinity-atualizar` **recusa** voltar para um commit que não conhece uma migration do banco.
   Cópia do banco → parar `app`, `worker` e `backup`.
2. Rode `docs/rollback/20261222130000_customers_overview_permission.down.sql` (apaga a permissão, as ligações e a linha da migration).
   Ensaiado num banco `_test` descartável (log em `docs/evidence/r223-clientes/`). Para voltar ao `8e217b88`, rode **em seguida** o
   `20261222120000_product_videos.down.sql` (cuidado: apaga o cadastro dos vídeos de produto; `VIDEO_NO_PRODUTO.md` §5).
3. `infinity-atualizar <SHA anterior>`. O código antigo não conhece `customers.overview` e a tela antiga não existia (o item do menu estava
   escondido).
4. Nenhum dado de cliente muda em nenhum dos dois sentidos; os registros `customers.list.viewed` do histórico **ficam** (trilha).

Banco com a permissão e código antigo não expõe nada (permissão sem uso), mas o `infinity-atualizar` não deixa chegar a esse estado: siga a
ordem acima.

## 6. Testes escritos antes do código (`tests/db/r223-clientes-lista.test.ts`)
Atendimento sem acesso (servidor e rota); conta excluída não aparece; estornado e cancelado não somam (e a soma bate com o Financeiro);
ordenação estável entre páginas; documento sempre mascarado; falha do histórico → sem lista. Mais: o texto buscado não vai ao histórico,
curinga na busca, filtro e ordenação forjados.

## 7. Resíduos aceitos
- "Já entrou" depende de `customer_sessions` (ver §2).
- "Contas novas" usa `created_at` (ver §2).
- Cada abertura (inclusive troca de página) gera um registro no histórico.
- **Clientes ativos × Financeiro (r256, B-1):** o total da tela é o dos clientes ativos. A venda paga de quem pediu exclusão continua no Financeiro e fica fora daqui; a tela diz isso e o teste prova a diferença exata.
- **Compra sem login com o e-mail de uma conta entra nessa conta (r256, B-2; `upsertCustomer`, R-104, já existia):** a pessoa pode aparecer como "Comprou" ou "Recorrente" sem ter comprado. "Comprou" é **indício, não prova** de quem comprou. **Regra para o PR B:** nenhuma ação por cliente (contato, cupom, perfil) trata esse pedido como prova; a ficha marca os pedidos com `placed_without_account`.
- **Texto buscado no endereço (`?q=`, formulário GET; r256, B-3): ACEITO com condição.** O histórico do painel não o grava e o `Referrer-Policy` impede que vá a outro site; sobram o histórico do navegador e o log de acesso. POST tiraria o "voltar" e o link da busca. **Condição, conferida EM PARTE em 22/12/2026 (Arq 35, só leitura da configuração, nenhuma linha de log aberta):** o log de acesso do Nginx fica na VPS por **14 dias mais o dia atual** (`logrotate`: `daily`, `rotate 14`), no formato padrão `combined`, que **grava a query string** (portanto o texto depois de `?q=`) junto com o IP e o navegador. O `error.log` guarda por **mais tempo** (o arquivo mais antigo é de 13/11, porque dia sem erro não gera arquivo) e pode trazer a linha do pedido quando uma página falha (não verificado: ninguém abriu o log). **Ainda ABERTO:** confirmar que esses logs não vão a terceiros e conferir o que o Cloudflare guarda. **Encaminhado para o PR B:** não gravar no Nginx o texto depois do `?` nas páginas `/admin`, nem na linha do pedido, nem no **referer** (os pedidos seguintes levam nele o endereço completo), e tratar o `error.log` (r258, D-3).
- **Visitante (comprou sem conta):** nome e telefone mostrados são os que QUEM COMPROU digitou com aquele e-mail (R-104), que pode não ser o dono do e-mail; a etiqueta "Sem conta" avisa. É o mesmo dado que o pedido já mostra à Administração.

## 8. Provas (`docs/evidence/r223-clientes/`)
- `after.log`: os 10 testes de banco passando (o estorno usa `refundOrder` de verdade, confirmado no razão como o Financeiro o enxerga).
- `rollback.log`: ensaio do `.down.sql` num banco `_test` com seed e clientes de exemplo. Só a permissão sai e volta; a impressão digital dos clientes não muda; rodar a migration duas vezes não tem efeito.
- `explain.log`: tempo numa base de 50 mil clientes, antes e depois do `jit = off`.
- E2E `tests/e2e/clientes-lista.spec.ts` (6/6): o Atendimento não vê o item do menu nem a lista; a Administração vê números, gráficos e lista, filtra e ordena pelo endereço; fotos de computador e celular, claro e escuro, com a fixture `scripts/e2e/prepare-customers.ts` (só `_test`, dados `@exemplo.test`).

## 9. PR B: ficha do cliente (escrito antes do código, 30/12/2026)
Pedido do dono (30/12): entrar no perfil de cada cliente e ver o que comprou. Desenho v2 aprovado em 21/12; só a Administração.

### 9.1 O que muda
- **Rota `/admin/clientes/[id]`**: só leitura, mesma permissão da lista (`customers.overview`), aberta pelo nome na lista (no celular, o cartão
  inteiro). Sem tabela, coluna, índice ou migration. O único registro novo é no histórico do painel.
- **Blocos do desenho:** totais; pedidos com itens e link; produtos que mais comprou; contato; interesse; relacionamento; como chegou; conta;
  linha do tempo; "Copiar e-mail" e "Abrir WhatsApp"; "Voltar para a lista". Etiquetas, anotações, aceite e planilha ficam para o PR C.
- **Lista:** o nome vira link; a etiqueta "Ainda não comprou" fica numa linha só.

### 9.2 Regras
- **Quem tem ficha:** a mesma regra de quem aparece na lista (não excluído; visitante só com pedido). Fora disso: "não encontrado".
- **Dinheiro:** só `v_sale_lines_profit` (canal site), os mesmos números da lista. "Unidades" = `base_units` dos pedidos pagos.
- **Documento** sempre mascarado (`maskDocument`). Sem IP, cartão, senha, código ou token. O endereço mostrado é o padrão da conta ou, sem
  ele, o de entrega do último pedido pago — **para quem tem conta, só pedido feito com a conta aberta** (r310, ver abaixo). Rua e número,
  como no desenho: é o mesmo dado que o pedido já mostra à Administração.
- **Sem login não é prova:** pedido com `placed_without_account` sai marcado "feito sem entrar na conta". **Orçamento do formulário do
  site** é ligado à conta **só pelo e-mail digitado** (mesmo quando tem `customer_id`: `createRequestedQuote`; o PLANO supunha outra coisa),
  então sai marcado "pelo e-mail digitado"; o sem vínculo entra por **igualdade exata** do e-mail. O lançado pela equipe não leva a marca.
  Nenhuma ação por cliente trata isso como prova.
- **Revisão r310 (30/12):** "Pedidos estornados" = marcado "Estornado" (total) ou com estorno confirmado que o Financeiro desconta (parcial),
  feito na loja ou no painel do Mercado Pago. Endereço de quem **tem conta**: só o salvo ou o de pedido feito com a conta aberta (senão,
  "sem endereço"); de quem não tem conta: o do pedido, marcado "pelo e-mail digitado" (telefone e documento também). Atendimento aberto
  pela equipe aparece como "A loja abriu". WhatsApp só com DDD + número que dê para entender. A soma separa os pedidos do cliente antes.
- **Trilha:** `customers.profile.viewed` (ator e id do cliente, sem nome ou e-mail) é gravado **antes** de ler; se falhar, a ficha não abre.
- **Endereço da página:** só o id. O "Voltar para a lista" guarda os filtros na aba do navegador (`sessionStorage`), nunca na URL da ficha.
- **Limites:** até 30 pedidos (com o total escrito), 40 linhas na linha do tempo, 5 produtos, 10 parceiros e cupons.

### 9.3 Cenários de falha
| Cenário | Comportamento |
|---|---|
| Atendimento, Estoque ou Financeiro | middleware recusa; o serviço lança `ForbiddenError` antes de gravar ou ler |
| Id de cliente excluído, inexistente ou mal formado | "não encontrado"; nada de outra pessoa |
| Histórico fora | erro; a ficha não é lida |
| Excluído enquanto a lista estava aberta | o clique dá "não encontrado" |
| Pedido cancelado, estornado ou não pago | aparece na lista de pedidos com a situação; não soma |
| Cliente sem compra, sem conta, sem telefone ou sem endereço | blocos com vazio escrito; sem "Abrir WhatsApp" quando não há telefone válido |
| Clique duplo, duas abas | só leitura; cada abertura gera um registro |
| Sem JavaScript | a ficha abre; "Voltar" vai para a lista sem filtros; o e-mail continua escrito para copiar à mão |

### 9.4 Volta
Reverter o PR. Nada muda no banco; os registros `customers.profile.viewed` ficam no histórico.

### 9.5 Fora deste PR
A condição do §7 sobre o log do Nginx (não gravar o texto depois do `?` nas páginas `/admin`) é configuração do servidor
(`scripts/deploy`) e **não** é feita aqui; fica registrada para quem cuida do servidor. A ficha em si não leva dado pessoal no endereço.

### 9.6 Testes e provas do PR B
- `tests/db/r223b-clientes-ficha.test.ts` (11), escrito antes do código: só a Administração; excluído, visitante sem pedido e id forjado não
  têm ficha; estornado e cancelado não somam (mesmo número da lista); documento mascarado e sem resumo de sessão; histórico antes de ler e
  sem dado pessoal; falha do histórico = sem ficha; "sem entrar na conta" e "pelo e-mail digitado" marcados; e-mail parecido não entra; limites.
  Antes: `docs/evidence/r223b-ficha/before.log`; depois: `after.log` (junto com os 11 testes da lista).
- `tests/e2e/clientes-ficha.spec.ts`: Atendimento sem acesso; nome e cartão abrem; "Voltar" devolve filtros e posição; vazios; fotos.
- Dados de exemplo da ficha: `scripts/e2e/customer-profile-data.ts`, criados e apagados pelo próprio spec (só banco `_test`).
- Acertos da r310: `tests/db/r223b-ficha-r310.test.ts` e `src/lib/__tests__/phone.test.ts` (falham antes: `r310-before.log`; passam depois:
  `r310-after.log`). A igualdade entre a soma da ficha e a da lista é conferida cliente por cliente.
- Fora deste PR (tarefa própria): o tempo da LISTA e a cidade dela, que ainda pode vir de um pedido feito sem entrar na conta.

