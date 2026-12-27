# Importar vendas do Mercado Livre sem trabalho manual (R-229)

Aprovado pelo dono em 27/12/2026 ("sim, pode colocar a importação antes da Manutenção"; "sim, aprovo as fotos e o desenho da importação"). **Alto risco: dinheiro nos relatórios.** Este documento foi escrito **antes do código**.

**Situação (27/12/2026):** as quatro partes (ligar ao produto, custo antigo, pacote × pedido e leitura do `.xlsx`) estão no branch `claude/arq56-importar-ml`, com PR em rascunho. **Não está na `main` nem no ar**; falta CI e revisão independente. Nenhuma venda real foi importada.

## 1. Problemas
1. A tela só aceita um CSV próprio; o relatório do Mercado Livre é `.xlsx`.
2. Um identificador "a confirmar" não tem botão de confirmar, e o vínculo criado pela tela não escolhe a **opção de venda**: o pacote fica com 1 unidade. Em produto com custo por pixel, um kit de 1.000 fica com custo de 1 pixel → **lucro falso**.
3. Venda anterior ao primeiro custo cadastrado fica sem custo para sempre.
4. A planilha identifica a venda pelo número do **pacote**; a API, pelo número do **pedido** → a mesma venda pode entrar duas vezes (R-163).
5. Achado no código: ao aplicar, o produto vinha da prévia gravada e a opção de venda vinha do vínculo **atual** — mudar o vínculo entre as duas telas gravava produto de um e pacote de outro.

## 2. O que muda
| Parte | Mudança |
|---|---|
| Prévia | Recalculada no servidor a cada abertura e **de novo ao aplicar**. Se o resultado mudou desde o que o dono viu (vínculo, custo, venda já registrada), a importação é recusada e a tela mostra a prévia nova |
| Identificador | SKU; sem SKU, o título do anúncio. **SKU que contradiz o título** (passo `P2.9`×`P3.9`, ou indoor×outdoor) vale como o título: o vínculo do SKU não é usado nem alterado |
| Tamanho do pacote | O tamanho declarado no título ou na variação (100, 500, 1.000, "Kit 100", "100 Un") vale uma **ligação própria** quando a ligação do código não é daquele tamanho ("código · 100 un"), no mesmo arquivo ou em outro. A composição "(Kit …: … + 100 Pixels …)" não conta. Sem dar para decidir, a prévia pede a escolha; ligação com tamanho diferente do anúncio é avisada. Todos os títulos do código aparecem. A ligação confirmada para "tamanho não informado" vale também nos arquivos seguintes |
| Devolvida depois de importada | A prévia lista as canceladas ou devolvidas que já estão no Financeiro. Nada é apagado sozinho |
| Marca "estimado" | Financeiro, Visão Geral (cartão e gráfico de Lucro), Indicadores, Canais, página do canal, desempenho de produtos e página do produto |
| Ligar ao produto | Na própria prévia: produto **e opção de venda**, botão "Confirmar". Só por escolha humana; nunca por título parecido. Mexe só no identificador (`product_aliases`): nunca em custo, preço ou estoque |
| Custo antigo | Escolha explícita: "usar o custo de hoje" (marca **estimado** no item) ou "deixar sem custo". Nenhuma vigência de custo é criada ou alterada. Produto sem custo nenhum continua desconhecido, com o nome na prévia |
| Duplicidade | Uma venda é "já importada" se o número dela **ou o outro número conhecido** (pacote ↔ pedido: pela planilha, pela leitura antiga da API ou pelo espelho `marketplace_orders`) já está no Financeiro. Aplicações são serializadas no banco |
| Excel | O `.xlsx` do relatório é lido direto, só as 27 primeiras colunas (nada de comprador, documento ou endereço); o arquivo não é guardado |
| Relatórios | Financeiro mostra "estimado" quando há custo de hoje no período |

**Banco:** uma coluna nova, `channel_order_items.cost_estimated boolean NOT NULL DEFAULT false` (migration aditiva com `.down.sql`). Nenhuma view é recriada.

## 3. Impacto
- Só o Administrador (`integrations.write`); ligar produto exige também `products.write`.
- Não mexe em estoque, preço, custo cadastrado, anúncio, feed nem no Mercado Livre.
- Faturamento, custo, tarifa e lucro passam a incluir o que for importado (como hoje). Vendas já importadas antes não mudam.
- **Limitação:** a análise de promoção e o contexto enviado à IA somam o custo gravado sem dizer que parte é estimada.
- **Limitação (r263b B-8):** o tamanho só é reconhecido com as unidades conhecidas (un, peças, pixels, lâmpadas, LEDs, itens, "Kit N") ou número terminado em 00. "5 Placas" e "10 Placas" com o mesmo código viram **uma** ligação, sem aviso de tamanho: confira em "ver os N títulos".

## 4. Cenários de falha
| Cenário | Comportamento |
|---|---|
| Dois cliques em "Importar" | A segunda espera a primeira e vê "já aplicada" |
| Duas prévias do mesmo arquivo aplicadas juntas | Serializadas; a segunda vê as vendas já registradas e é recusada por prévia desatualizada |
| Arquivo reenviado | Vendas já importadas são puladas |
| Dois pedidos diferentes no mesmo pacote (leitura da API) | O segundo entra: o pacote só puxa os irmãos quando a venda é numerada pelo próprio pacote |
| Vínculo ou custo mudou depois da prévia | Recusa com aviso; nada é gravado |
| Falha no meio da gravação | Uma transação só: entra tudo ou nada |
| Venda com linha sem vínculo | A venda inteira fica de fora (nunca meia venda) |
| Cancelada, devolvida, reembolsada, em mediação, não entregue | Fora, com o motivo na prévia |
| Conta da venda não fecha com o "Total" do relatório | Fora, com o motivo. Se a maioria não fecha, o arquivo é recusado (formato desconhecido) |
| Arquivo malicioso (bomba de compressão, XML com DOCTYPE, linhas demais) | Recusado por limite, sem descompactar além do teto |
| Arquivo acima de 1 MB | Recusado |
| Coluna com outro nome ou fora do lugar (linha de nomes) | O arquivo é recusado dizendo qual coluna mudou. A comparação ignora acento, maiúscula, pontuação e espaço; a data vale como "Data da venda" ou "Data de venda" |
| Texto gigante repetido em muitas linhas | Recusado: até 1.000 letras por célula e 3 milhões no total. A permissão é conferida antes de abrir o arquivo |
| Mesma venda duas vezes no arquivo (dois relatórios colados) | O arquivo é recusado |
| Pacote com menos linhas do que diz | O arquivo é recusado: nenhuma venda some dentro do pacote |
| "Ligar" numa aba enquanto outra importa | A ligação prende a importação, relê e é recusada; o resultado da importação não é apagado |
| Arquivo cortado ou com o índice do zip estragado | Mesma recusa clara ("não é o relatório"), nunca erro interno |
| Envio do "Importar" sem a impressão da prévia | Compara com a impressão guardada na importação |

## 5. Volta (rollback)
1. **Uma importação:** botão "Desfazer esta importação" (remove as vendas e itens dela; a marca "estimado" vai junto). Os vínculos confirmados ficam: são cadastro, e se desfazem na aba Busca do produto.
2. **O sistema inteiro:** publicar um commit antigo **não basta** — o `infinity-atualizar` recusa um commit que não conhece uma migration que está no banco. Ordem: cópia do banco → desfazer (ou anotar) as importações que usaram o custo de hoje → parar app, worker e backup → `docs/rollback/20261227120000_ml_import_cost_estimated.down.sql` → `infinity-atualizar <commit antigo>`. A marca "estimado" se perde e o custo gravado passa a parecer de verdade. Ensaiado ida, volta e ida: `docs/evidence/R-229/volta.log`.
3. **Sem tocar no banco:** reverter o código num commit **novo** que mantém a pasta da migration; a coluna fica e é ignorada.

## 6. Onde está no código e o que testa
| O quê | Arquivo |
|---|---|
| Leitor do `.xlsx` (limites, 27 colunas, rateio do pacote) | `src/modules/imports/ml-report.ts` |
| Identificador (SKU × título) | `src/modules/imports/ml-sales-rules.ts` |
| Prévia, vínculo, aplicar, dedupe | `src/modules/imports/imports.service.ts` |
| Tela | `src/app/(admin)/admin/importacao/` (`[id]/preview.tsx`, `[id]/link-form.tsx`) |
| "Estimado" nos relatórios | `finance.service.ts`, `insights.service.ts` (card de Lucro da Visão Geral), página do Financeiro |
| Testes | `tests/db/r229-ml-sales-import.test.ts`, `src/modules/imports/__tests__/ml-report.test.ts` (planilha **inventada** em `xlsx-inventado.ts`) |

Regras de conta do relatório: tarifa = −(colunas 8+9+10+15); frete = −(11+12); bruto = preço × unidades; só entra se bruto = receita (coluna 7) e bruto − tarifa − frete = Total (coluna 17). Colunas contadas a partir de 0.

## 7. O que fica fora
Registro automático pela API (E1-c), leitura de anúncios, estoque. A importação por planilha continua sendo o único caminho ativo que grava venda do Mercado Livre (a leitura antiga da API está desligada).
