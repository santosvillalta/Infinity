# Importar produtos por planilha (preço, custo, estoque)

> [Índice da documentação](../README.md) › **Funcionalidades**

> **Situação: FASE 1 — proposta, sem código.** Escrita ANTES da implementação (regra "Segurança e dinheiro vêm antes de
> prazo", `CLAUDE.md`; checklist `infinity-secure-change` §1). Mexe em **produto, preço, custo e estoque**: alto risco.
> A implementação (Fase 2) só começa depois das respostas do dono às decisões da §12.
> Autor: Arquiteto 8 (24/10/2026). Base lida: `main` `47a76cf`.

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
- **Excel estraga números longos:** GTIN vira `7,89E+12` e SKU com zero à esquerda perde o zero. GTIN em notação científica é
  **erro** na prévia ("o Excel converteu o código de barras; formate a coluna como Texto"); o modelo baixado já vem com GTIN
  e SKU como texto.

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
| criou produto (rascunho) | se ainda é rascunho e **não tem** pedido, orçamento, carrinho, movimento de estoque nem foto: remove. Senão: **arquiva** e lista no relatório |
| criou opção de venda | desativa (opção com pedido nunca é apagada) |
| mudou preço | volta o preço anterior (motivo `import`; o histórico guarda as duas mudanças) |
| mudou custo | cria **nova vigência** com o custo anterior, a partir de agora. Vendas feitas entre a aplicação e o desfazer **mantêm** o custo gravado nelas (é o custo que valia) |
| contou estoque | movimento inverso (`reverseMovement`) com referência ao original |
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

1. **Desligar sem deploy:** a página e as ações ficam atrás de uma chave de configuração (`settings`, ex.
   `catalog_import.enabled`, padrão **desligado** em produção até o dono testar). Desligar esconde o botão e recusa as ações.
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

## 13. Achados no código existente (fora do escopo; anotados para a coordenação)

Encontrados ao ler o código para esta proposta; nenhum foi corrigido aqui (pedem número de risco reservado se a coordenação
decidir registrar):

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
