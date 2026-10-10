# 01 — Análise de dados (planilhas + catálogo Mercado Livre)

> [Índice da documentação](../README.md) › **Negócio e dados**

> Fontes: `custos-mestre.xlsx`, `gestao-lucro.xlsx` (lidas com openpyxl, fórmulas e valores em cache) e a tabela transcrita dos prints da loja no Mercado Livre (18 anúncios). Os prints em imagem **não foram anexados** nesta rodada — a análise usa a tabela transcrita. Nada foi alterado nas planilhas.
> Data: 17/09/2026.

---

## 1. Planilhas — resumo do que já foi mapeado

| Arquivo | Aba | Papel |
|---|---|---|
| `custos-mestre.xlsx` | Leia-me, Config, Custos | Fonte única de custo unitário (5 SKUs), regime MEI, alíquota 0 % |
| `gestao-lucro.xlsx` | Config, Custos (cópia), Vendas, KPI | 11 linhas de venda ML (30/08 a 11/09/2026) e painel da última semana |

Fórmulas (aba `Vendas`): `Faturamento = qtd × preço`; `Custo = qtd × VLOOKUP(custo)`; `Imposto = faturamento × Config!B3`; `Lucro = faturamento − custo − tarifa − frete − imposto`; `Margem = lucro / faturamento`; `Semana = data − WEEKDAY(data,2) + 1` (segunda-feira). Produto sem custo → `""` (não zero) em custo, lucro e margem. Formatação condicional destaca pedido duplicado e margem negativa.

### 1.1 Caso de teste financeiro reproduzido (verificação computacional)

Script sobre os dados brutos de `Vendas`, agrupando pelo nº de pedido **sem sufixo** `-A/-B` e semana iniciando na segunda:

```
semana 2026-09-07: linhas=8  pedidos_distintos=6  itens=8
faturamento=1613.73  custo=770.00  tarifa=265.91  frete=140.45  lucro=437.37  margem=0.2710
ticket por linha (planilha) = 201.72     ticket por pedido (correto) = 268.95
pedidos: 2000014927453409, 2000014931446481, 2000014962594813,
         2000014976722795, 2000014989927267, 2000018366447032
geral: 9 pedidos distintos em 11 linhas
```

Conclusões:
- Faturamento, custo, tarifa, frete, lucro e margem **batem exatamente** com a aba KPI.
- A KPI "nº de pedidos = 8" conta linhas; o valor correto é **6 pedidos / 8 itens**. Ticket médio correto: **R$ 268,95**, não R$ 201,72. Esses seis números viram o teste de regressão `finance.week-2026-09-07.test.ts`.

## 2. Catálogo Mercado Livre — 18 anúncios analisados

### 2.1 Cruzamento anúncio ↔ SKU da planilha

| Anúncio (título como transcrito) | Preço / promo | Estoque visível | SKU da planilha | Evidência do vínculo |
|---|---|---|---|---|
| 100 Un Pixel/Lâmpada P3.9 | 49,75 / 48,26 | 65 | `8806096037775` | Vendas a 49,48–52,60 (preço variou) |
| Kit 100 Un Pixel P3.9 Outdoor | 55,37 / 51,02 | — | `8806096037775` | Venda a **51,02** = promo exata deste anúncio |
| Receiving Card Novastar DH7508 | 197,50 / 191,58 | 76 | `DH` | Venda a **197,50** |
| P3.9 Indoor/Outdoor PCB | 350,00 / 332,50 | 78 | `P3.9` | Vendas a **332,50** |
| PCB P3.9 Indoor/Outdoor | 350,00 / — | 93 | `P3.9` | Mesmo produto, 2º anúncio |
| Receiving/Receiver Card Novastar (MRV208-N) | 215,93 / — | 9.999 | título completo na planilha | Venda a **215,93** |
| Kit 1.000 Un Pixel P3.9 Outdoor | 349,35 / 338,87 | 9.995 | título completo na planilha | Venda a 288,91 (preço subiu desde então) |
| CI/IC Circuito Integrado | 30,00 | 21 | — | sem custo |
| P2.9 Indoor/Outdoor PCB | 350,00 / 332,50 | 87 | (exibe SKU `P3.9` — **inconsistente**) | sem custo |
| 100 Un Pixel/Lâmpada P2.9 | 49,90 / 48,40 | 91 | — | sem custo |
| Pixel P3.9 Indoor 1.000 unidades | 349,35 / — | 9.997 | — | mesmo preço do kit outdoor; produto distinto? (§2.3) |
| Receiving Card Novastar MRV412 | 270,00 | — | — | sem custo |
| Receiving Card Nova Star DH7512 | 263,70 | 99 | — | sem custo |
| Kit Manutenção P3.9 | 627,83 | — | — | kit (composição não visível) |
| 500 Un Pixel/Lâmpada P5… (cortado) | 185,73 | 10.000 | — | título incompleto |
| Kit PCB P3.9 para Manutenção + … (cortado) | 629,68 | 78 kits | — | kit, título incompleto |
| 500 Un Pixel/Lâmpada P3… (cortado) | 185,73 / 167,16 | 10.000 | — | provável P3.9, **não confirmado** |
| Kit 10 Un Receiving Card Nova Star | 1.679,00 | 100 | — | kit; modelo da placa não visível |

Fato importante: a venda de 2000014931446481-B (R$ 288,91, "Kit 1.000 Un-pixel P3.9 Outdoor") e a venda de 2000014989927267-B (R$ 51,02, GTIN 8806096037775) mostram que **a planilha usa às vezes o título do anúncio e às vezes o GTIN para o mesmo tipo de produto** — reforça a necessidade de aliases.

### 2.2 Anúncios diferentes do mesmo produto (agrupamento proposto)

```
Pixel P3.9 outdoor (unidade base: pixel; custo R$ 0,10/un)
  ├── anúncio "100 Un Pixel/Lâmpada P3.9"       → oferta 100 un   (R$ 0,50/un)
  ├── anúncio "Kit 100 Un Pixel P3.9 Outdoor"   → oferta 100 un   (2º anúncio)
  ├── anúncio "500 Un Pixel/Lâmpada P3…"        → oferta 500 un   (R$ 0,37/un)  [título a confirmar]
  └── anúncio "Kit 1.000 Un Pixel P3.9 Outdoor" → oferta 1.000 un (R$ 0,35/un)
Pixel P3.9 indoor?  ← "Pixel P3.9 Indoor 1.000 unidades"  [ver §2.3]
PCB P3.9
  ├── "P3.9 Indoor/Outdoor PCB"
  └── "PCB P3.9 Indoor/Outdoor"
Receiving card Novastar DH7508 ← alias "DH"
```

Os preços por unidade das ofertas de pixel (0,50 → 0,37 → 0,35) são uma **tabela de preço por quantidade já praticada** — no sistema isso vira `price_tiers`/ofertas, não anúncios soltos.

### 2.3 Inconsistências encontradas

| # | Inconsistência | Tratamento |
|---|---|---|
| 1 | Anúncio **P2.9 PCB exibe SKU `P3.9`** | SKU do ML nunca é o canônico; `P3.9` vira alias do PCB P3.9 e o anúncio P2.9 fica com `listing.external_sku = "P3.9"` + flag `sku_mismatch` para correção no ML |
| 2 | O briefing chama o SKU `DH` de **"Receiving Card Dahua"**; os títulos dos anúncios dizem **"Novastar DH7508" / "Nova Star DH7512"** | Não assumir fabricante. SKU canônico provisório `RCV-DH7508` sem marca embutida; marca fica em `brand_id` = `[CONFIRMAR_MARCA_DH]` |
| 3 | Estoques visíveis 9.995 / 9.997 / 9.999 / 10.000 | Parecem quantidades "virtuais" do anúncio, não estoque físico. **Não importar como estoque real**; entram só em `listing.external_stock` |
| 4 | Mesmo preço (349,35) para "Kit 1.000 Un Pixel P3.9 **Outdoor**" e "Pixel P3.9 **Indoor** 1.000 unidades" | Pixels indoor/outdoor normalmente são componentes diferentes. Modelados como **dois produtos** até confirmação: `[CONFIRMAR_PIXEL_INDOOR_DISTINTO]` |
| 5 | Kit 1.000 vendido a 288,91 em 08/09, anúncio hoje a 338,87 | Preço muda com o tempo → `price_history` por canal; venda guarda preço praticado |
| 6 | Kit 10 Receiving Cards a R$ 1.679 = R$ 167,90/placa (< R$ 197,50 unitário) | Preço de atacado real. Modelo: `bundle` com preço próprio **ou** `price_tier` do produto; qual placa compõe o kit é `[CONFIRMAR_COMPOSICAO_KIT_RCV10]` |
| 7 | Três títulos cortados ("P5…", "P3…", "Kit PCB P3.9 … + …") | Campos `name` marcados `[TITULO_INCOMPLETO]`; produto fica `draft` |
| 8 | "CI/IC Circuito Integrado" sem part number | `[CONFIRMAR_PART_NUMBER_CI]`; `draft` |
| 9 | Custo cadastrado só para 5 SKUs; 10 produtos sem custo | Vendem normalmente; margem `NULL` + alerta "sem custo" no painel |

### 2.4 Kits identificados (BOM)

| Kit | Composição visível | Composição provável | Status |
|---|---|---|---|
| Kit Manutenção P3.9 | não visível | PCB P3.9 + pixels P3.9 (+ ferramentas?) | `[CONFIRMAR_BOM_KIT_MANUT_P39]` |
| Kit PCB P3.9 para Manutenção + … | cortado | PCB P3.9 + algo | `[CONFIRMAR_BOM_KIT_PCB_P39]` |
| Kit 10 Un Receiving Card Nova Star | 10 × receiving card | 10 × DH7508 ou DH7512 | `[CONFIRMAR_COMPOSICAO_KIT_RCV10]` |
| Kit 100 / 1.000 pixels | 100 / 1.000 × pixel | **não é kit** — é a mesma peça em pacote | modelado como **oferta** (pack) do produto pixel |

Regra adotada: "kit de N unidades da mesma peça" = **oferta/pack** (`product_offers.pack_qty`); "kit de peças diferentes" = **bundle** com `bundle_items`. Só bundles têm BOM.

## 3. Catálogo canônico proposto (validar antes de virar definitivo)

Padrão de SKU: `TIPO-MODELO[-VARIANTE]`, sem marca embutida, ASCII maiúsculo.

| SKU canônico | Produto | Unidade base | Ofertas (packs) | Custo | Aliases (planilha/ML) | Status inicial |
|---|---|---|---|---|---|---|
| `PIX-P39-OUT` | Pixel/lâmpada P3.9 outdoor | un | 100, 500?, 1.000 | R$ 0,10/un | `8806096037775`, "Kit 1.000 Un-pixel P3.9 Outdoor #1921-manutencao 5v", `PIX-P39-100`, `PIX-P39-1000` (v1) | draft |
| `PIX-P39-IN` | Pixel P3.9 indoor | un | 1.000 | — | — | draft, confirmar se distinto |
| `PIX-P29` | Pixel P2.9 | un | 100 | — | — | draft |
| `PIX-P5` | Pixel P5 (título cortado) | un | 500 | — | — | draft, título pendente |
| `PCB-P39` | PCB/módulo P3.9 indoor/outdoor | un | 1 | R$ 180 | `P3.9` | draft |
| `PCB-P29` | PCB/módulo P2.9 | un | 1 | — | — | draft |
| `RCV-DH7508` | Receiving card DH7508 | un | 1, 10 (via bundle ou tier) | R$ 100 | `DH`, `RCV-DH` (v1) | draft |
| `RCV-DH7512` | Receiving card DH7512 | un | 1 | — | — | draft |
| `RCV-MRV412` | Receiving card Novastar MRV412 | un | 1 | — | — | draft |
| `RCV-MRV208N` | Receiving card Novastar MRV208-N | un | 1 | R$ 100 | "Receiving/receiver Card Novastar Mrv208-n Para Painel De Led 5v", `RCV-NOVA-MRV208N` (v1) | draft |
| `CI-PENDENTE` | Circuito integrado (part number pendente) | un | 1 | — | — | draft |
| `KIT-MANUT-P39` | Kit manutenção P3.9 (bundle) | kit | 1 | derivado da BOM | — | draft |
| `KIT-PCB-P39-PENDENTE` | Kit PCB P3.9 + … (bundle) | kit | 1 | derivado | — | draft |
| `KIT-RCV-10` | Kit 10 receiving cards (bundle) | kit | 1 | derivado | — | draft |

Mudança em relação à proposta v1: `PIX-P39-100` e `PIX-P39-1000` deixam de ser produtos e viram **ofertas** do mesmo produto `PIX-P39-OUT` (o custo por pixel é o mesmo e o estoque físico é um só). `RCV-DH` vira `RCV-DH7508` porque o anúncio identifica o modelo. Os SKUs v1 ficam como aliases para nada quebrar.

## 4. Validação da arquitetura (item 55, passos 11–15)

| Modelo | Validado? | Ajuste feito nesta rodada |
|---|---|---|
| Arquitetura (Next.js + Postgres + Prisma, módulos + adapters) | ✔ | Módulos renomeados conforme sugestão do briefing (`products`, `pricing`, `inventory`, `marketplace`…) |
| Financeiro | ✔ reproduz a semana 07/09 | Ticket médio passa a ser por pedido distinto; "itens" vira métrica separada; tarifa de canal ≠ taxa de gateway em colunas distintas |
| Estoque | ✔ | Estoque em **unidade base** (pixel, não pacote); `reserved` e `available` derivados de movimentos; ofertas consomem `pack_qty × qtd` |
| Pedidos | ✔ | `orders` ≠ `order_items`; importador agrupa `-A/-B`; frete pode ser negativo (sem check `>= 0`) |
| Integrações | ✔ | `SalesChannel`/`MercadoLivreAdapter`, `PaymentGateway`/`MercadoPagoGateway`, `ShippingProvider`/`MelhorEnvioProvider` + `InternalShippingTable` + `Pickup` |
| Novo: Produto ≠ Anúncio | ✔ adicionado | `products → product_offers → marketplace_listings`, `bundles/bundle_items`, preço por canal |

## 5. O que NÃO deve ser exposto ao cliente

Custo, margem, lucro, markup, tarifa ML, taxa de gateway, frete real pago pela loja, imposto interno, estoque numérico exato (público vê faixa), preço/estoque de outros canais, credenciais, logs, dados de outros clientes. Garantido na camada de acesso (`products.public-repo.ts` só seleciona colunas públicas), não só na interface.

## 6. Plano de migração (detalhado em `04-PLANO-IMPLEMENTACAO.md`, Etapa 18)

1. `seed-catalog.ts` cria os 14 produtos canônicos (`draft`), ofertas, aliases e marcas/categorias.
2. `import-costs.ts` lê `custos-mestre.xlsx` → `product_costs` (5 registros, `source = spreadsheet`), convertendo custo por pacote para custo por unidade base quando o alias for um pack (ex.: `8806096037775` = R$ 10 / 100 un).
3. `import-ml-sales.ts` lê `Vendas` → resolve alias → agrupa por pedido base → `channel_orders` + `channel_order_items`; gera relatório (SKU encontrado/não encontrado, alias usado, custo encontrado/ausente, pedido importado/erro).
4. `finance.week-2026-09-07.test.ts` confere os seis números da §1.1.
