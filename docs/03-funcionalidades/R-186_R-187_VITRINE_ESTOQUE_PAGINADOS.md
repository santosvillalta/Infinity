# R-186 + R-187 — vitrine por preço e tela Estoque sem ler o catálogo inteiro

Arquiteto 18, 31/10/2026. Achados RG-11 e RG-12 do Revisor Geral (`docs/06-riscos-e-bugs/REVISAO_GERAL_2026-10-31.md`). Toca o que a loja
MOSTRA de preço e de estoque (nunca o que é cobrado ou reservado): segue o rito do `CLAUDE.md` mesmo assim.

## 1. O problema (medido com 3.014 produtos, `scripts/dev/catalogo-grande.ts`, banco descartável)

| Caminho | Antes |
|---|---|
| Vitrine ordenada por preço (`/c?ordem=…`), "só disponíveis", faixa de preço | ~2,3 s por acesso; 10 em paralelo ~11,7 s |
| Tela Estoque do painel | ~11,3 s; "só abaixo do mínimo" ~9,9 s |

- **R-186:** nesses modos, `runBrowse` lia TODOS os produtos publicados com o select público inteiro (descrição, ficha técnica, fotos,
  atributos, categoria, marca), montava todos os cartões e só então ordenava e cortava a página.
- **R-187:** `listStockOverview` chamava `getStock` (3 consultas) por produto e devolvia a lista inteira, sem páginas.

## 2. O que muda

### R-187 — tela Estoque
- Estoque em lote: `getStockMany` (3 consultas no total; mesma conta de `getStock`, provada pelo `tests/db/arq13b-stock-many.test.ts`).
- 100 produtos por página, na ordem de antes (SKU). Sem "só abaixo do mínimo", a página sai do banco (`skip`/`take`). Com o filtro, que
  depende do estoque, lê os ids do recorte, calcula em lote, filtra e corta a página.
- Tela: a mesma linha de números de página da lista de Produtos (`?page=N`), com o total. Nada mais muda na tabela.

### R-186 — vitrine
1. **Chaves leves:** para ordenar e filtrar, lê de cada produto só id, modo de venda e ofertas ativas; preço "a partir de" e "comprável"
   em lote pela MESMA regra do cartão (`cardPricing`, extraída de `toCard`). Só os produtos da página são lidos por inteiro e viram cartão
   (preço do cartão calculado na hora).
2. **Cache curto das chaves (60 s, em memória do processo, até 50 recortes):** a chave é o recorte (`where` + ordem do banco: categoria,
   marca, atributos, resultado da busca). Faixa de preço, "só disponíveis", ordem por preço e página são aplicados em cima, sem ir ao banco.
   Acessos simultâneos ao mesmo recorte esperam UMA conta (sem efeito manada). Erro não fica guardado. Toda ação do painel que já renova a
   loja (`revalidateStore`: preços, promoções, produtos, estoque, categorias, marcas, fotos) limpa o cache na hora.

O preço COBRADO não muda: carrinho e checkout continuam em `resolveUnitPrice`, e o checkout recusa se o preço mudou desde a revisão.

## 3. Cenários de falha

| Cenário | Comportamento |
|---|---|
| Preço/promoção muda pelo painel | `revalidateStore` limpa o cache: o próximo acesso já ordena pelo preço novo |
| Promoção agendada começa/termina sozinha; estoque muda por venda, expiração de reserva ou job | a ORDEM e os filtros podem refletir o estado de até 60 s atrás; o preço e o selo de disponibilidade do cartão são de agora. O carrinho e o checkout recalculam tudo |
| Dois processos do app | cada um com o seu cache (60 s); hoje o app roda um processo só |
| Robô variando filtros | faixa de preço/"só disponíveis"/página/ordem não criam recorte novo; categoria, marca e atributo criam (finitos; atributo inexistente devolve 0 produtos, conta barata); no máximo 50 guardados |
| Produto despublicado entre as chaves e a página | some da página (a leitura da página usa o mesmo filtro público) |
| Banco fora | erro como antes; o erro não é guardado |
| Tela Estoque com `?page=` inválido, negativo ou enorme | página 1 (ou a última vazia, com o total certo) |
| Estoque de kit pelas peças | `getStockMany` faz a mesma conta (mínimo entre as peças) |

## 4. Impacto
- Loja: mesmas listas, mesma ordem, mesmos cartões (teste de equivalência contra o algoritmo antigo). Mais rápida.
- Painel: a tela Estoque passa a ter páginas de 100.
- Nada muda em pedido, reserva, cobrança, estorno ou e-mail. Sem migration.

## 5. Rollback
Reverter o commit. Nada é gravado no banco; o cache vive só na memória do processo.

## 6. Testes e medida
- `tests/db/arq18-vitrine-estoque-lote.test.ts`: (a) equivalência — para cada combinação de ordem/filtro/página, a vitrine nova devolve os
  MESMOS cartões, na mesma ordem e com o mesmo total, que o algoritmo antigo (copiado no teste), com promoção, faixa, atacado, item sob
  consulta, sem preço e sob encomenda; (b) cache — acessos seguidos não leem as chaves de novo, `clearCatalogSortCache` (via
  `revalidateStore`) faz ler, e acessos simultâneos fazem uma conta só; (c) tela Estoque — página 1/2, total, "só abaixo do mínimo" e o
  estoque igual ao de `getStock`.
- Medida antes/depois com 3.000 produtos: `docs/evidence/arq18-vitrine-estoque/`.

## 7. Revisão do #192 (`coordenacao/r192-revisao.md`)

- **M-1:** o modo por preço **não** pagina no SQL: a conta fria lê as chaves leves de todo o recorte (O(N), sem textos/fotos) e o ganho
  grande vem do cache. Status do R-186 corrigido para **mitigado**, com o resíduo escrito. Medida fria com 3.000 produtos: 0,8–1,3 s
  (cresce linear: ~4–8 s com 20 mil, por recorte, a cada 60 s). Próximo passo, quando o catálogo crescer (importação do ML/planilha): preço
  "a partir de" materializado + `ORDER BY`/`LIMIT` no SQL, ou teto de produtos nesse modo, e limite por IP nas listagens filtradas.
- **M-2 (aceito pelo dono em 31/10/2026):** "só disponíveis" e a faixa de preço podem mostrar, por até 60 s, um cartão "Esgotado" ou fora da faixa quando
  a mudança não passou pelo painel (venda, expiração de reserva, promoção agendada). O cartão, a página do produto, o carrinho e o checkout
  estão sempre certos. O dono aceitou o atraso de até 1 min; se mudar de ideia, o prazo fica em `config/storefront.ts` (`catalogSortCache.ttlMs`).
- **B-1/B-3:** tela Estoque — página além do fim mostra "Esta página está vazia" com link para a última página (antes: "Nenhum produto
  encontrado").
- **B-5:** `safePage` — página `NaN`, negativa ou fracionária vira inteiro ≥ 1 também quando o serviço é chamado direto.
- **B-7:** ramo morto do script de medida removido.
- **B-2** (janela de números + anterior/próxima nas listas do painel), **B-4** (guardar só `{ id, preço, comprável }` no cache) e **B-6**
  (cache das facetas) ficam para quando o catálogo crescer, junto com o M-1.
