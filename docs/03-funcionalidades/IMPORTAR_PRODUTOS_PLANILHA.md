# Importar produtos por planilha (preço, custo, estoque)

> [Índice da documentação](../README.md) › **Funcionalidades**

> **Situação: FASE 2 — implementada no PR da planilha de produtos (falta CI, revisão independente, "sim" visual do dono e merge).**
> A Fase 1 (esta proposta) foi escrita ANTES da implementação (regra "Segurança e dinheiro vêm antes de prazo", `CLAUDE.md`;
> checklist `infinity-secure-change` §1). Mexe em **produto, preço, custo e estoque**: alto risco.
> Decisões D1–D8 (§12): a coordenação aprovou TODAS as recomendações em 24/10/2026, de madrugada, por delegação do dono; o dono
> confirma às 9h — se mudar alguma, o PR é ajustado antes do merge. Autor: Arquiteto 8 (24/10/2026). Base: `main` `47a76cf`.
> O que mudou da proposta para o código está na §14.

**Pedido do dono (palavras dele):** "importar uma planilha para a loja já contendo preços, custos etc.; ter um modelo que eu
aperte para baixar a planilha, eu preencho, mando para o site e ele já preenche automaticamente os novos produtos ou alterações".

**Em uma frase:** no painel, um botão **"Baixar planilha"** entrega a lista atual de produtos (com preço e custo) pronta para
editar; o dono edita no Excel, envia de volta, vê uma **prévia** linha a linha ("novo", "muda", "erro", e o "antes → depois" de
preço e custo), confirma com o código do celular, e o sistema aplica tudo de uma vez — ou nada. Dá para **desfazer** depois.

---

## 1. O que já existe e será reaproveitado (nada de regra duplicada)

| Peça | Onde | Como entra aqui |
|---|---|---|
| Esqueleto da importação (Etapa 18): prévia → confirmação → aplicação transacional → relatório → desfazer, RBAC e auditoria | `src/modules/imports/imports.service.ts`, `/admin/importacao` | **mesmo modelo** e mesmas tabelas `imports` / `import_rows`; o `ImportKind` **`products_csv` já existe** no schema (sem migration) |
| Criar/editar produto, oferta (opção de venda), texto provisório proibido em produto na loja | `src/modules/products/products.service.ts` (`createProduct`, `updateProduct`, `addOffer`, `visiblePlaceholders`), `products.schema.ts` (`skuSchema`, `productInputSchema`) | as mesmas validações (zod) e a mesma regra de texto provisório; produto novo nasce **rascunho** (já é assim em `createProduct`) |
| Preço por (canal, opção), histórico pelo trigger com motivo | `src/modules/pricing/pricing.service.ts` (`setChannelPrice`, `validatePriceRules`) | só canal **site**, motivo **`import`** (o enum `PriceChangeReason` já tem); o `price_history` grava antes/depois sozinho |
| Custo versionado por data (R-129) | `src/modules/costs/costs.service.ts` (`setProductCost`) | custo novo = **nova vigência** (o passado nunca muda), `source = spreadsheet`, `product_costs.import_id` (coluna **já existe**) |
| Estoque só por movimento imutável | `src/modules/inventory/inventory.service.ts` (`recordInventoryCount`, `reverseMovement`) | se o dono quiser estoque na planilha (D4), vira **contagem** (`inventory_count`, a diferença) com `inventory_movements.import_id` (coluna **já existe**); nunca sobrescreve saldo |
| Reautenticação (código do celular) nas ações de dinheiro | `src/modules/auth/step-up.ts`, `config/admin-actions.ts` | ação nova `catalog_import.apply` com `stepUp: true` (como `price.set`) |
| Painel de impacto das ações | `config/admin-actions.ts`, `docs/03-funcionalidades/PAINEL_IMPACTO_ACOES.md` | entradas novas para exportar, aplicar e desfazer |

**Para reaproveitar sem duplicar:** os serviços acima abrem a própria transação. A Fase 2 extrai de cada um o miolo
"recebe a transação" (`…InTx(tx, user, input)`) — o painel e a importação passam a chamar **o mesmo** miolo. Nenhuma regra de
preço, custo, produto ou estoque é reescrita dentro do módulo de importação.

**Sem migration.** `ImportKind.products_csv`, `CostSource.spreadsheet`, `PriceChangeReason.import`, `product_costs.import_id` e
`inventory_movements.import_id` já existem. O que foi criado/alterado fica em `imports.summary` (o comentário do schema já prevê
`created.products[]`, `created.costs[]`, `created.movements[]`) e o "antes" de cada linha em `import_rows.payload`.

---

## 2. Formato do arquivo: **CSV** (recomendado) × XLSX

| | CSV (recomendado) | XLSX |
|---|---|---|
| Dependência nova | **nenhuma** (leitor próprio, pequeno e testado em `src/lib/csv.ts`) | sim (`exceljs` ou `xlsx`/SheetJS) — pacote grande, histórico de falhas de segurança (SheetJS no npm parou em versão com CVE), e o XLSX é um ZIP: exige defesa contra "bomba de ZIP" |
| Abre no Excel com 2 cliques | sim, se gerado em **UTF-8 com BOM** e separador **`;`** (padrão do Excel em português) | sim |
| Risco ao ler | baixo (texto) | maior (ZIP + XML) |
| Formatação, várias abas, listas suspensas | não | sim |

**Recomendação: CSV.** Cobre o pedido sem dependência nova. XLSX só se o dono fizer questão (D1) — aí a Fase 2 pede o OK da
dependência separadamente, com a versão exata e a revisão de segurança dela.

Cuidados do CSV (o leitor trata todos, cada um com teste):
- **Codificação:** o Excel em português salva "CSV (separado por vírgulas)" em **Windows-1252**, não UTF-8. O leitor tenta UTF-8
  estrito; se falhar, lê como Windows-1252 (acentos de "Lâmpada" não podem virar "LÃ¢mpada"). BOM aceito.
- **Separador:** `;` (Excel BR) ou `,`, detectado pelo cabeçalho; aspas e quebra de linha dentro de aspas (RFC 4180). O leitor
  atual `parseSalesCsv` **não** trata quebra de linha entre aspas — não é reaproveitado para isto (ver §13).
- **Dinheiro:** aceita `49,90`, `49.90`, `1.234,56`, `R$ 1.234,56`. **Recusa o ambíguo** `1.234` (mil e duzentos? um real e 23?)
  — o `fromDecimal` de hoje lê `1.234` como **R$ 1,23** (ver §13), então a importação usa um leitor estrito próprio.
- **Excel estraga números longos** (CSV não tem "tipo de coluna": o arquivo baixado NÃO consegue forçar texto; `="…"` foi descartado
  porque conflita com a proteção contra fórmula). O que a loja faz na volta (revisão do #115, M2):
  - **GTIN** que o Excel salvou como `7,89123E+12`: se **bate** com o código de barras atual do produto (mesmo tamanho, diferença
    menor que o último dígito mostrado), a loja **não mexe** nele e avisa; se não bate, ou é produto novo, é **ERRO** ("os últimos
    dígitos se perderam; formate a coluna como Texto e digite de novo, ou deixe vazio").
  - **SKU só com números** que perdeu os zeros (`00123` → `123`) e bate com um produto existente: **ERRO** explicando — nunca vira
    produto novo por engano.
  - A tela de envio diz isso em uma frase e ensina a formatar a coluna como Texto antes de digitar.

---

## 3. Colunas do modelo

**Uma linha por opção de venda.** Os produtos da Infinity são vendidos em pacotes ("100 unidades", "500 unidades",
"1.000 unidades") e o **preço é por opção**, mas o **custo é por peça** (unidade base). Por isso a chave da linha é
**SKU + quantidade por pacote**. As colunas do produto (nome, categoria, peso…) se repetem nas linhas do mesmo SKU; se vierem
**diferentes** entre essas linhas, é **erro** (o sistema nunca escolhe uma por conta própria).

**Célula vazia = não mexer.** Apagar um valor pela planilha não é possível na 1ª versão (evita apagar em massa sem querer);
para apagar, usa-se a tela do produto.

| Coluna | Obrigatória | Exemplo | Regra | Grava em |
|---|---|---|---|---|
| `sku` | sim | `PX-P3-SMD2121` | `skuSchema` (maiúsculas, números, hífen). **Chave**: SKU existente = alteração; SKU novo = produto novo. SKU nunca muda | `products.sku` |
| `nome` | sim no produto novo | `Lâmpada SMD 2121 para painel P3` | 3–200 caracteres; sem texto provisório (`[CONFIRMAR_…]`) se o produto está na loja | `products.name` |
| `categoria` | não | `Lâmpadas SMD` | nome de categoria **existente** (D5) | `products.category_id` |
| `marca` | não | `Kinglight` | nome de marca **existente** (D5) | `products.brand_id` |
| `qtd_por_pacote` | sim (vem `1` se vazio) | `100` | inteiro ≥ 1; opção inexistente para o SKU = **opção nova** (rótulo automático "100 unidades") | `product_offers.pack_qty` |
| `preco_site` | não | `89,90` | preço do **pacote inteiro** no site; **> 0** (zero/negativo = erro); ver S-6 e S-7 | `channel_prices.regular_price_cents` (canal site) |
| `custo_por_peca` | não | `0,35` | custo de **uma peça** (não do pacote); **> 0**; nova vigência a partir de agora; kit = erro (custo de kit é a soma das peças) | `product_costs` |
| `estoque_contado` | não (D4) | `12000` | **contagem real** em peças; vira movimento de contagem com a diferença; ver S-9 | `inventory_movements` |
| `peso_g` | não | `250` | gramas, inteiro > 0 | `products.weight_grams` |
| `altura_cm`, `largura_cm`, `comprimento_cm` | não | `3,5` | centímetros (aceita 1 casa decimal); o sistema guarda em milímetros | `products.*_mm` |
| `gtin` | não | `7891234567895` | 8–14 dígitos, sem notação científica | `products.gtin` |
| `resumo` | não | `Lâmpada de reposição…` | texto simples, até 5.000; sem HTML | `products.short_description` |
| `garantia` | não | `90 dias` | texto simples | `products.warranty_text` |
| `prazo_dias` | não | `3` | dias para despachar, inteiro > 0 | `products.lead_time_days` |
| `estoque_minimo` | não | `500` | inteiro ≥ 0 (alerta de estoque baixo) | `products.stock_min` |
| `forma_de_venda` | não | `direta` | `direta`, `orcamento` ou `ambas` | `products.sale_mode` |

**Só informação (vem no download, é ignorada na volta):** `situacao` (na loja / rascunho / fora da loja / arquivado),
`estoque_atual`, `preco_promocional_vigente`, `margem_estimada`. Servem para o dono decidir; mexer nelas não muda nada (a prévia
avisa "coluna só de leitura, ignorada").

**Fora da 1ª versão (continuam na tela do produto):** publicar/tirar da loja (D3), descrição longa e especificações (HTML), fotos,
SEO, promoções, preço promocional, atacado e faixas por quantidade, composição de kit, preço do Mercado Livre (é só referência e
nunca é copiado — R12), apagar produto.

**Permissões no download:** sem `costs.read`, as colunas de custo e margem **não saem** no arquivo (regra 2 do painel, como em
`getProduct`).

---

## 4. Fluxo

```
[Baixar planilha]  →  dono edita no Excel  →  [Enviar planilha]
       │                                            │
       │                                  PRÉVIA (nada muda na loja)
       │                         linha a linha: NOVO · MUDA · IGUAL · ERRO · AVISO
       │                         "antes → depois" de preço, custo e estoque
       │                                            │
       │                    [Aplicar]  + código do celular (+ confirmação extra
       │                     se houver mudança grande de preço/custo — S-7)
       │                                            │
       │                     APLICA TUDO numa transação (ou nada)
       │                                            │
       │                      RELATÓRIO  →  [Desfazer esta importação]
```

1. **Baixar planilha** (`/admin/produtos/planilha`): duas opções — "com os produtos atuais" (para editar) e "modelo em branco"
   (só cabeçalho + 1 linha de exemplo marcada `EXEMPLO-APAGUE`, que a prévia recusa se voltar). Arquivo
   `produtos-infinity-AAAA-MM-DD.csv`. Auditoria `catalog.exported` (quem, quando, com ou sem custo).
2. **Enviar planilha:** o arquivo é lido no servidor, **não é guardado** (só as linhas, em `import_rows.payload`).
3. **Prévia:** nada muda em produto, preço, custo ou estoque. Grava só `imports` + `import_rows` (como a Etapa 18). Cada linha
   recebe um estado:
   - **NOVO** (produto ou opção que não existe) · **MUDA** (com a lista de campos e o "antes → depois") · **IGUAL** (nada a fazer)
     · **ERRO** (bloqueia a linha e o SKU inteiro: nunca meio produto) · **AVISO** (aplica, mas pede atenção: ex. preço abaixo do
     custo).
   - Resumo no topo: "3 produtos novos (entram como rascunho), 12 preços mudam, 4 custos mudam, 2 erros".
   - Filtro "só o que muda" e "só erros"; no celular, cada linha vira um cartão (nada depende de passar o mouse).
4. **Aplicar:** botão só aparece se a prévia tiver algo a aplicar. Pede o **código do celular** (reautenticação, S-2). Se houver
   mudança grande (S-7), pede também marcar "Conferi as N mudanças grandes".
5. **Aplicação:** UMA transação (S-10). Antes de gravar cada linha, confere se o "antes" da prévia ainda é o valor atual
   (S-11); se alguém mudou no meio, **a importação inteira para** e pede nova prévia.
6. **Relatório:** o que foi criado/alterado, com link para cada produto; linhas com erro listadas para corrigir e reenviar.
7. **Desfazer:** §7.

---

## 5. Regras de segurança e validação

| # | Regra | Por quê |
|---|---|---|
| S-1 | **Permissão por coluna.** Prévia e aplicação exigem `products.write`; linha que muda custo exige também `costs.write`; que muda estoque, `inventory.write`. Sem a permissão, a linha vira ERRO ("você não pode alterar custo") — nunca é aplicada pela metade. Download do custo exige `costs.read` | o papel "estoque" tem `products.write` mas não `costs.write` (`config/roles.ts`) |
| S-2 | **Código do celular na aplicação** (`requireStepUp`, chave nova `catalog_import.apply` com `stepUp: true`), e também no **desfazer** | mesma regra de `price.set`; sessão roubada não muda o catálogo inteiro |
| S-3 | **Auditoria** em exportar, prévia, aplicar e desfazer (`catalog.exported`, `import.previewed`, `import.applied`, `import.rolled_back`) **e** a auditoria normal de cada mudança (`product.created`, `price.updated`, `product.cost.set`, `inventory.count.recorded`) — dentro da mesma transação, com o id da importação | rastrear quem mudou o quê, por qual planilha |
| S-4 | **Limites:** arquivo até **1 MB** (o limite padrão do corpo de server action do Next; a tela atual da Etapa 18 promete 5 MB e não entrega — §13), até **2.000 linhas**, até **40 colunas**, célula até 5.000 caracteres; recusa antes de ler o resto. Só `.csv` / `text/csv` | evita travar o servidor; o catálogo real tem dezenas de itens |
| S-5 | **Injeção de fórmula no download** (CSV/Excel): toda célula de texto que começa com `=`, `+`, `-`, `@`, tab ou retorno de carro sai com um apóstrofo na frente (`'=…`) e entre aspas. Na volta, o apóstrofo inicial é removido. Nome/resumo que **comece** com esses caracteres é ERRO na prévia | um nome de produto `=HYPERLINK(...)` viraria fórmula ao abrir no Excel (OWASP "CSV Injection") |
| S-6 | **Preço zero ou negativo bloqueado** (ERRO). Custo zero ou negativo também (sem custo = célula vazia; "custo zero" esconderia prejuízo — R-129) | preço errado vira venda com prejuízo na hora |
| S-7 | **Mudança grande pede confirmação extra:** preço ou custo que muda **mais de 30%** (para cima ou para baixo; valor em D2), **preço abaixo do custo** (preço do pacote < custo por peça × peças do pacote) ou **margem abaixo do mínimo configurado** (`getMinMarginPercent`) aparecem em destaque na prévia e exigem marcar "Conferi as N mudanças grandes" antes de aplicar | o erro mais provável é digitar o custo do pacote no lugar do custo da peça, ou esquecer uma vírgula |
| S-8 | **Produto novo entra como RASCUNHO** e nunca aparece na loja pela planilha (publicar continua na tela, com o checklist de publicação: foto, preço, medidas…). Produto já na loja continua na loja | nada sai para o cliente sem passar pelo checklist |
| S-9 | **Estoque só por movimento auditado** (se D4 = sim): `estoque_contado` gera um movimento de **contagem** com a diferença, pelo mesmo `recordInventoryCount` (trava o produto, recusa contagem menor que o reservado por pedidos em aberto). Kit com estoque pelas peças = ERRO ("conte as peças"). Saldo nunca é sobrescrito | `inventory_movements` é imutável e é a fonte da verdade (Etapa 8) |
| S-10 | **Tudo ou nada:** a aplicação roda numa transação só; qualquer falha desfaz tudo e a importação fica "validada" para tentar de novo. SKU com qualquer ERRO é pulado inteiro (todas as linhas dele) — o resto aplica | nunca meio catálogo, nunca meio produto |
| S-11 | **Prévia velha não aplica:** a aplicação trava a linha da importação (`SELECT … FOR UPDATE`) e confere o status **dentro** da transação (clique duplo/duas abas aplicam uma vez só); trava os produtos tocados em ordem de id (mesma ordem de lock do estoque); compara o "antes" gravado na prévia com o valor atual — se diferente, para tudo e pede nova prévia. Prévia com mais de 24 h expira | outra pessoa (ou um pedido) pode ter mudado o preço/estoque entre a prévia e o "Aplicar" |
| S-12 | **Texto simples apenas:** sem HTML nas colunas (resumo e garantia são texto); a tela mostra tudo escapado pelo React; texto provisório (`[CONFIRMAR_…]`) recusado em produto na loja (`visiblePlaceholders`) | evita injeção de HTML/script e texto provisório na loja |
| S-13 | **Categoria e marca só existentes** (se D5 = só existentes): nome que não existe é ERRO com a sugestão "crie em Categorias/Marcas" | erro de digitação não cria categoria duplicada na navegação da loja |
| S-14 | **Dados de teste apenas** nos testes e capturas; a importação nunca roda contra dados comerciais reais durante o desenvolvimento | regra do `CLAUDE.md` |
| S-15 | Planilha **não tem dado pessoal** (só catálogo). O arquivo baixado tem **custo** (dado comercial sigiloso): resposta `Cache-Control: no-store`, nome sem dado sensível, auditoria do download | custo é segredo do negócio |

---

## 6. Cenários de falha (comportamento esperado; cada um vira teste)

| Cenário | O que acontece |
|---|---|
| **Clique duplo / duas abas** em "Aplicar" | a 2ª espera a trava da importação, vê `applied` e responde "já aplicada" — nada duplica |
| **Resposta perdida** (a rede cai depois de clicar) | o dono recarrega: a página da importação mostra "aplicada" ou "validada" (é o banco que diz). Reenviar "Aplicar" numa aplicada é recusado sem efeito |
| **Mesmo arquivo enviado duas vezes** | são duas prévias; aplicar a 2ª depois da 1ª não muda nada (todas as linhas viram IGUAL) — idempotente por valor |
| **Alguém muda o preço no painel entre a prévia e o "Aplicar"** | S-11: para tudo, "o preço de X mudou desde a prévia; gere a prévia de novo" |
| **Pedido reserva estoque entre a prévia e o "Aplicar"** | a contagem é recalculada sob a trava do produto; se a contagem ficar menor que o reservado, a linha é recusada (regra do `recordInventoryCount`) e tudo para |
| **Cliente no meio da compra quando o preço muda** | igual a mudar no painel: o preço do pedido é resolvido no servidor na hora de fechar; pedido já feito guarda o preço pago (snapshot) |
| **Banco cai no meio da aplicação** | a transação não confirma: nada mudou; a importação continua "validada" |
| **Arquivo errado** (outro CSV, coluna faltando, Excel salvou em outra codificação, GTIN em `E+12`) | prévia com ERRO claro por linha/coluna; nada aplicável |
| **Planilha com 50.000 linhas ou 20 MB** | recusada antes de ler (S-4) |
| **Acesso de outra pessoa** (papel sem permissão, ou sessão roubada) | sem permissão: recusado na prévia (S-1). Sessão roubada: não aplica sem o código do celular (S-2) |
| **Custo do pacote digitado como custo da peça** | S-7: "preço abaixo do custo" em destaque + confirmação extra |
| **Mesmo SKU com nomes diferentes em duas linhas** | ERRO no SKU inteiro |
| **Kit** na planilha | preço e dados do produto OK; custo e estoque = ERRO (são derivados das peças) |

---

## 7. Desfazer uma importação (dentro do produto)

"Desfazer" **compensa**, não apaga histórico (igual ao resto da loja):

| O que a importação fez | O que o desfazer faz |
|---|---|
| criou produto (rascunho) | **arquiva**, se ainda for rascunho. Se já saiu do rascunho (publicado, arquivado…), **nada** desse produto é desfeito — nem preço, nem custo, nem estoque — e ele aparece em "não desfeito" (conferido ANTES de mexer; revisão do #115, M1) |
| criou opção de venda | desativa (opção com pedido nunca é apagada). Se a opção está **ativa** num produto fora do rascunho (o dono ativou ou publicou), fica como está, com o preço, e aparece em "não desfeito" |
| mudou preço | volta o preço anterior (motivo `import`; o histórico guarda as duas mudanças) |
| mudou custo | cria **nova vigência** com o custo anterior, a partir de agora. Vendas feitas entre a aplicação e o desfazer **mantêm** o custo gravado nelas (é o custo que valia) |
| contou estoque | movimento inverso (`reverseMovement`) com referência ao original — **menos** se houve outra contagem/ajuste do produto depois da prévia (a prateleira foi contada de novo), ou se o inverso deixaria o estoque negativo ou abaixo do reservado |
| mudou campos do produto | volta os valores anteriores (guardados na prévia) |

Se um valor foi **mudado de novo depois** da importação (por outra pessoa ou outra planilha), o desfazer **não passa por cima**:
a linha fica como "não desfeita — mudou depois" no relatório e o dono decide na tela. Tudo numa transação, com código do celular
e auditoria `import.rolled_back`.

---

## 8. Análise de impacto

- **Cliente:** só vê mudanças em produtos **já na loja** (preço e dados); produto novo nunca aparece (rascunho). Preço novo vale
  na hora para quem ainda não fechou o pedido; pedidos feitos não mudam.
- **Dinheiro:** preço e custo erram em massa se a planilha estiver errada — mitigado por prévia, S-6, S-7, código do celular e
  desfazer. Lucro/margem do Financeiro usam o custo vigente na data (R-129); importar custo **não** muda vendas antigas.
- **Estoque:** só se D4 = sim, e só por movimento de contagem; reservas de pedidos em aberto são respeitadas.
- **Mercado Livre:** nada é enviado (a integração é só leitura); preço do ML não é tocado.
- **Banco:** sem migration; tabelas novas: nenhuma. Escritas nas mesmas tabelas que o painel já escreve.
- **Telas:** nova página `/admin/produtos/planilha` (baixar, enviar, prévia, relatório) — mudança visual, precisa do "sim" do
  dono (desktop + celular). A tela de vendas do ML (`/admin/importacao`) não muda.
- **Código tocado:** `src/modules/imports/` (serviço novo `catalog-import.service.ts`), `src/lib/csv.ts` (novo), miolos `…InTx`
  em `products`, `pricing`, `costs`, `inventory` (refatoração sem mudar comportamento — os testes atuais têm de continuar verdes),
  `config/admin-actions.ts`, rota de download e página do painel.

---

## 9. Plano de rollback (código / produção)

1. **Desligar sem deploy:** chave `catalog_import.enabled` na tabela `settings` (ausente = ligada; `false` recusa prévia e
   aplicação; o desfazer continua funcionando — §14 item 6).
2. **Reverter o código:** `git revert` do merge. Sem migration, não há script de banco a desfazer. Os registros em `imports` /
   `import_rows` com `kind = products_csv` ficam (inofensivos, histórico).
3. **Dados aplicados por engano:** "Desfazer esta importação" (§7). Se o código já tiver sido revertido, o relatório de cada
   importação (`imports.summary` + `import_rows.payload` com o "antes") permite refazer à mão, e o `price_history` / `product_costs`
   / `inventory_movements` / `audit_log` mostram cada mudança com autor e motivo.
4. **Refatoração `…InTx`:** é o ponto de risco para o resto da loja (preço/custo/estoque do painel). Fica num commit separado
   dentro do PR, coberto pelos testes atuais de `pricing`, `costs`, `inventory` e `products` — reverter esse commit volta o
   comportamento antigo.

---

## 10. Testes previstos (escritos ANTES do código; falham antes, passam depois)

**Unitários (`src/lib/__tests__/csv.test.ts`, `src/modules/imports/__tests__/`):**
- leitor CSV: `;` e `,`, aspas, quebra de linha entre aspas, BOM, Windows-1252 com acento, linha em branco, colunas a mais/a menos;
- dinheiro: `49,90`, `49.90`, `1.234,56`, `R$ 1.234,56` aceitos; `1.234`, `abc`, `0`, `-5` recusados;
- GTIN `7,89E+12` recusado; centímetros → milímetros;
- exportação: célula `=1+1`, `+55…`, `-x`, `@SOMA`, tab → saem neutralizadas; ida e volta (exportar → importar sem mudar nada)
  dá tudo IGUAL;
- regex nova com teste de entrada longa e tempo limite (V-52).

**Banco (`tests/db/catalog-import.test.ts`, banco `_test`):**
- prévia não muda produto/preço/custo/estoque (conta antes e depois);
- produto novo entra rascunho, com opção "Unidade"/pacote e auditoria;
- preço → `price_history` com motivo `import`; custo → nova vigência, vigência anterior fechada, venda antiga intacta;
- estoque → movimento `inventory_count` com a diferença; contagem < reservado recusada; kit pelas peças recusado;
- preço 0/negativo, custo 0, nome com `[CONFIRMAR_…]` em produto na loja, categoria inexistente → ERRO;
- mudança > 30% e preço abaixo do custo → exigem a confirmação extra;
- permissões: papel "estoque" não aplica custo; sem `costs.read` o download sai sem custo;
- código do celular exigido em aplicar e desfazer (teste estático `config/__tests__/admin-step-up.test.ts` pega a chave nova);
- **corridas:** dois "Aplicar" em paralelo → uma aplicação só; mudança de preço entre prévia e aplicação → para tudo;
  pedido reservando estoque em paralelo à contagem;
- falha no meio (erro forçado na última linha) → nada aplicado;
- desfazer: volta preço, custo (nova vigência), estoque (movimento inverso), arquiva produto com pedido, pula o que mudou depois.

**E2E (Playwright, dados de teste):** baixar → enviar → prévia → aplicar com código → relatório → desfazer; capturas desktop e
celular da prévia e do relatório para o "sim" do dono.

Provas em `docs/evidence/catalog-import/before.log` e `after.log`.

---

## 11. Implementação planejada (Fase 2, só depois do OK)

Um PR, em commits revisáveis: (1) testes que falham; (2) `src/lib/csv.ts` + leitor estrito de dinheiro; (3) refatoração `…InTx`
nos serviços (sem mudar comportamento); (4) `catalog-import.service.ts` (exportar, prévia, aplicar, desfazer, relatório);
(5) chaves em `config/admin-actions.ts` + `PAINEL_IMPACTO_ACOES.md`; (6) página e rota de download; (7) capturas. Revisões:
`infinity-reviewer` + `infinity-financial-review` (preço, custo, estoque) + `infinity-security-review` (upload, painel,
permissões) + `infinity-visual-accessibility-review`. Sem merge pelo autor.

---

## 12. Decisões do dono (sim/não, em linguagem simples)

| # | Pergunta | Recomendação |
|---|---|---|
| D1 | A planilha pode ser **CSV** (abre no Excel normalmente, sem instalar nada novo na loja)? Ou faz questão do formato **.xlsx** (precisa de um pacote novo, com revisão de segurança)? | **CSV** |
| D2 | Quando um preço ou custo mudar **mais de 30%**, ou o preço ficar **abaixo do custo**, a loja pede uma confirmação a mais antes de aplicar. 30% está bom? | **sim, 30%** |
| D3 | Produto novo entra sempre como **rascunho** (não aparece na loja até você publicar na tela do produto, com o checklist de foto, preço e medidas). Pode ser assim? | **sim** |
| D4 | A planilha também deve **mudar o estoque**? Se sim, você informa a **contagem real** ("tenho 12.000 peças") e a loja registra a diferença como ajuste (com histórico). Se não, estoque continua só pela tela de Estoque | **sim, como contagem** (coluna opcional; vazia = não mexe) |
| D5 | Categoria e marca precisam **já existir** (nome igual ao do painel)? Ou a planilha pode **criar** categoria/marca nova? | **só existentes** (erro de digitação não cria categoria repetida na loja) |
| D6 | O custo na planilha é o custo de **uma peça** (não do pacote). Pode ser assim? | **sim** (é como a loja já guarda) |
| D7 | Medidas em **centímetros** e peso em **gramas** na planilha (a loja converte)? | **sim** |
| D8 | Pedir o **código do celular** para aplicar e para desfazer uma planilha? | **sim** (igual a alterar preço hoje) |

---

## 13. Achados no código existente (R-144)

Encontrados ao ler o código para esta proposta. A coordenação reservou o **R-144** para eles (`RISK_REGISTER.md`); (1) a (4)
foram corrigidos neste PR, com teste que falhava antes (`docs/evidence/r144/`); o (5) — achado depois, na implementação — fica
aberto: `setChannelPrice` não confere as faixas por quantidade contra o novo preço regular (a planilha recusa esse caso).

1. **`fromDecimal("1.234")` vira R$ 1,23** (`src/lib/money.ts`): ponto sem vírgula é lido como decimal. Quem digitar "1.234"
   querendo mil e duzentos reais grava 1,23. Hoje afeta a importação de vendas do ML (`parseSalesCsv` não usa, ele troca só a
   vírgula — mesmo efeito) e qualquer campo que use `fromDecimal` com texto livre. A importação de produtos usará leitor estrito.
2. **Importação de vendas promete 5 MB e o Next recusa acima de 1 MB** (`/admin/importacao/actions.ts`; `next.config.ts` não
   define `serverActions.bodySizeLimit`): o dono veria erro genérico, não a mensagem "acima de 5 MB".
3. **`parseSalesCsv` quebra com quebra de linha entre aspas** (divide por linha antes de tratar aspas). Baixo impacto (planilha
   do ML não costuma ter), mas é o motivo de não reaproveitá-lo.
4. **`applyMercadoLivreSales` confere o status fora da transação**: dois "Aplicar" simultâneos podem passar os dois pela
   checagem; o índice único de `channel_orders` impede o pedido duplicado (a 2ª transação falha com erro de banco, não com a
   mensagem "já aplicada"). Sem dano financeiro; só mensagem ruim.

---

## 14. Implementação (Fase 2) — onde está e o que mudou da proposta

**Onde está:**

| Peça | Arquivo |
|---|---|
| Leitor/escritor de CSV (RFC 4180, UTF-8 ou Windows-1252, `;`/`,`, limites, fórmula neutralizada) | `src/lib/csv.ts` |
| Colunas e leitura das células (sem banco) | `src/modules/imports/catalog-sheet.ts` |
| Baixar, prévia, aplicar, relatório, desfazer | `src/modules/imports/catalog-import.service.ts` |
| Miolos dentro da transação, compartilhados com o painel | `createProductTx`, `updateProductTx`, `setProductStatusTx`, `addOfferTx`, `updateOfferTx` (produtos); `writeChannelPriceTx` + `validatePriceRules` (preços); `setProductCostTx` (custos); `recordInventoryCountTx`, `reverseMovementTx` (estoque) |
| Telas | `/admin/produtos/planilha` (baixar + enviar + envios anteriores), `/admin/produtos/planilha/[id]` (prévia, aplicar, relatório, desfazer); botão "Planilha (baixar e enviar)" na lista de Produtos |
| Download | `/admin/produtos/planilha/baixar` (`?modelo=1` = modelo em branco); `no-store`, `nosniff`, auditoria `catalog.exported` |
| Ações e impacto | `catalog_import.apply` e `catalog_import.rollback` com `stepUp: true` (`config/admin-actions.ts`); registro em `config/admin-action-impact.ts` |
| Testes | `src/lib/__tests__/csv.test.ts`, `src/lib/__tests__/money.test.ts` (R-144), `tests/db/catalog-import.test.ts` (17 cenários), `tests/db/r144-sales-import-csv.test.ts`; provas em `docs/evidence/catalog-import/` e `docs/evidence/r144/` |

**O que mudou da proposta (decidido ao implementar, sempre para o lado seguro):**

1. **`qtd_por_pacote` vazia:** produto novo ou sem opção = 1; produto com **uma** opção = essa opção; com **várias**, a linha com preço
   vira ERRO pedindo a quantidade. A proposta dizia "vazio = 1", o que criaria sem querer uma opção "Unidade" num produto vendido
   só em pacotes de 100 (o teste pegou).
2. **Desfazer arquiva o produto criado** (se ainda for rascunho), em vez de apagá-lo: o histórico de preço (`price_history`) prende o
   produto por chave estrangeira, e apagar histórico não é o padrão da loja. Produto que já foi publicado não é tocado ("mudou depois").
3. **Opção nova em produto que está NA LOJA entra desativada** (aviso na prévia): nada novo aparece para o cliente sem passar pela tela.
4. **Colunas só de informação:** `situacao` e `estoque_atual` (a prévia avisa se forem editadas: "use `estoque_contado`"). Promoção
   e margem não saem no arquivo (a margem aparece na prévia, como aviso, quando preço ou custo mudam).
5. **Coluna desconhecida recusa o arquivo inteiro** (ex.: "preco" em vez de "preco_site"): nunca é ignorada em silêncio.
6. **Chave de desligar:** `catalog_import.enabled` na tabela `settings`; **ausente = ligada**. Com `false`, prévia e aplicação são
   recusadas (o desfazer continua funcionando). Não há tela para isso: é o "botão de emergência" de quem opera o servidor.
7. **Margem abaixo do mínimo** (`pricing.min_margin_percent`, com imposto e taxa do canal site, como em `estimateMargin`) também
   conta como mudança grande (S-7), junto com > 30% e preço abaixo do custo.
8. **Faixas por quantidade:** preço novo que deixaria uma faixa existente mais cara que o regular é ERRO (o painel ainda não confere
   isso — R-144 item 5).
9. **Produto publicado entre a prévia e o "Aplicar":** a regra do texto provisório é conferida de novo na aplicação.
10. A importação de VENDAS (`/admin/importacao`) passou a listar, relatar e desfazer **só** importações de vendas (antes, o "Desfazer"
    dela aceitava uma importação de outro tipo e a marcava como revertida sem desfazer nada — achado e coberto pelo teste do R-144).

## 15. Autorrevisão Opus (24/10/2026) — corrigido e residual

Veredito da autorrevisão: CORREÇÃO OBRIGATÓRIA (A1–A5). Cada correção tem teste que falhava antes
(`docs/evidence/catalog-import/before-review-a1-a6.log`, `before-review-a2-csv.log`) e passa depois.

| # | Achado | Correção |
|---|---|---|
| A1 (ALTA) | o desfazer somava a diferença da contagem mesmo depois de outra contagem no painel (estoque fantasma) | contagem ou ajuste do produto DEPOIS da planilha → o estoque não é desfeito ("contado de novo"), fica listado |
| A2 | linha com mais células que o cabeçalho ("12,50" sem aspas num arquivo com `,`) gravava o valor da coluna do lado — vendas e produtos | `parseCsv` recusa o arquivo e diz a linha; célula a menos continua "não mexer" |
| A3 | o papel Estoque (vê custo, não muda) não conseguia reenviar a planilha baixada | permissão de custo/estoque só quando o valor MUDA |
| A4 | o desfazer devolvia texto provisório ou esvaziava peso/medidas de produto que já estava na loja | nesses campos, produto na loja não volta; fica listado |
| A5 | opção nova entrava ativa se o produto fosse publicado entre a prévia e o "Aplicar" | situação lida sob a trava, na aplicação |
| A6 | avisos "abaixo do custo"/"margem" mostravam custo a quem não tem `costs.read` | avisos de custo à parte, só para quem vê custo |

**Residuais aceitos (baixos; registrados no R-144):**
- **A7** — a aplicação segura a trava dos produtos da planilha até terminar (transação de até 120 s). Com planilha grande, um checkout
  desses produtos no mesmo instante espera e pode falhar com erro (lado seguro: nada é cobrado nem baixado pela metade). Com o catálogo
  de dezenas de itens, a aplicação leva poucos segundos. Se o catálogo crescer: aplicar em lotes ou `lock_timeout`.
- **A8** — texto digitado começando com apóstrofo e `=` (`'=abc`) perde o apóstrofo e é gravado como `=abc`. A loja mostra texto
  escapado e a próxima exportação neutraliza de novo; o risco de fórmula é só no Excel de quem baixa, que já recebe neutralizado.

## 16. Revisão independente do #115 (head `9a0421e`) — corrigido

Veredito: CORREÇÃO OBRIGATÓRIA, escopo pequeno, sem ALTA. Testes que falhavam antes: `docs/evidence/catalog-import/before-review2.log`.

| # | Achado | Correção |
|---|---|---|
| M1 | o desfazer tirava preço, estoque e custo de produto criado pela planilha e já publicado (o aviso só vinha no fim); desativava opção criada que o dono ativou | conferido ANTES de mexer: produto criado fora do rascunho = nada desfeito nele; opção ativa num produto fora do rascunho fica, com o preço (§7) |
| M2 | ida e volta pelo Excel: GTIN `7,89E+12` dava erro em todo produto com código de barras; SKU `00123` → `123` virava produto novo | GTIN do Excel que bate com o atual = não mexe (aviso); SKU sem os zeros que bate com um existente = erro explicando; §2 e a tela corrigidos (o arquivo não força texto) |
| B1 | a proteção do A1 comparava com a hora do movimento da planilha, que é a do INÍCIO da transação (`DEFAULT now()`): uma contagem do painel que esperou a trava ficava com hora anterior | a referência passa a ser a hora da PRÉVIA (antes dela, o "Aplicar" já recusaria por estoque mudado) |
| B2 | "margem abaixo do mínimo" aparecia para quem não vê custo | itens de custo/margem marcados e ocultos; a tela diz quantos ficaram ocultos |
| B3 | custo mudado no painel entre a prévia e o "Aplicar" (só o preço na planilha) deixava o preço entrar abaixo do custo sem o "Conferi" | o custo visto na prévia é conferido na aplicação; mudou = nada aplica |
| B4 | valores absurdos (> R$ 1 milhão, > 1 bilhão) passavam na prévia e quebravam no banco | ERRO na prévia |
| B6 | desfazer que devolveria um GTIN hoje de outro produto travava o desfazer inteiro | o campo não volta, aviso com o produto dono |
| B7 | queda grande de estoque (contagem em pacotes no lugar de peças) não pedia o "Conferi" | queda > 30% entra nas mudanças grandes |
| B8 | faltavam testes | desfazer depois de venda, depois de outra planilha, de produto publicado, contagem em paralelo ao "Aplicar" e contagem com hora anterior |
| B9 | regra de fórmula duplicada | `looksLikeFormula` único em `src/lib/csv.ts` |

**Fica aberto (registrado no R-144):** B5 — a mensagem "acima de 1 MB" só aparece até ~1 MiB; acima disso o Next recusa antes da
action, com erro genérico (nada é gravado). O E2E prometido no §10 não entrou neste PR: o fluxo inteiro (baixar → prévia → aplicar
com código → relatório) foi exercitado pela tela num servidor local com banco `_test` (capturas), e os serviços têm 35 testes de banco.

**Reverificação Opus do delta** (APROVADO COM RISCO RESIDUAL DOCUMENTADO, com condições — cumpridas): **N1** GTIN de até 12 dígitos
que o Excel salva sem o zero do começo (`012345678905` → `12345678905`) — igual ao atual sem os zeros = não mexe (aviso); tamanho fora
de 8/12/13/14 = erro. **N3** GTIN do Excel numa linha e GTIN digitado em outra do mesmo produto = erro "valores diferentes".
**N2** os logs de prova entram no PR (`git add -f`; `after-review2.log`). **N4** (sugestão, não feita): aumento grande de estoque
(> 30%) não pede o "Conferi" — só a queda, que é o erro provável (contar em pacotes); a busca do SKU sem zeros não usa índice
(aceitável com o catálogo atual).

**Re-revisão do delta (head `fb371cb`)** — CORREÇÃO OBRIGATÓRIA por um item, corrigido com teste antes/depois:
**R1** (MÉDIA, nascido do conserto do B3): planilha que muda o custo de uma peça E o preço de um kit com essa peça travava sempre
(o "Aplicar" já tinha gravado o custo novo da peça quando conferia o kit). Agora o custo visto na prévia é conferido para TODAS as
linhas ANTES de gravar qualquer uma. **R2** SKU sem zeros com mais de um candidato (`0123`, `00123`): o erro lista todos e não
sugere nenhum. **R3** GTIN-8 com zero na frente (`01234565` → `1234565`): mesma regra do N1. **R4** preço criado pela planilha num
rascunho que o dono publicou depois: o desfazer não o desativa (avisa). **Residuais:** R5 (contagem do painel cuja transação ficou
aberta da prévia até o "Aplicar" — teórico, R-144); na prévia, o aviso de margem de um kit usa o custo ATUAL das peças, não o custo
novo que vem na mesma planilha (só aviso; nenhum valor gravado depende disso).
