# Texto provisório bloqueia a publicação — regra, impacto e rollback

> [Índice da documentação](../README.md) › **Funcionalidades**

> Branch `claude/block-placeholder-publish`, base `main` `0af7edd` (11/10/2026). Item de ANTES DO LANÇAMENTO: o cliente
> não pode ver marcadores como "[CONFIRMAR_MARCA_DH]" ou "[TITULO_INCOMPLETO]".

## Regra
- **Marcadores** (fonte única: `PLACEHOLDER_MARKERS` em `src/lib/text.ts`, a mesma usada pela loja, pelas facetas e pela busca):
  `[CONFIGURAR…]`, `[CONFIRMAR…]`, `[TITULO_INCOMPLETO]`. Colchete comum ("[100 un]") não conta.
- **Publicar** (`setProductStatus` → "ativo"): o checklist de publicação (`publicationChecklist`, fonte única) ganhou o item
  obrigatório **"Texto definitivo"**. Ele confere os campos que o cliente vê: marca, resumo, especificações técnicas,
  garantia, título e descrição para buscadores e rótulo das opções de venda ativas. O nome já era conferido pelo item
  "Nome definitivo". A recusa diz o campo e o texto: "Troque o texto provisório: Marca “[CONFIRMAR_MARCA_DH]”."
- **Editar produto que já está na loja** (`updateProduct`): recusa marcador novo nesses campos, inclusive no nome e na troca de marca.
  Só os campos alterados são conferidos: um dado antigo não trava as outras edições.
- **Descrição longa: fora da regra, de propósito.** A loja nunca exibe marcador nela (`toParagraphs` descarta), e o catálogo
  inicial a preenche com "[CONFIGURAR_DESCRICAO]" em todos os produtos. Ela continua como item **recomendado** ("Descrição").

## Produto já publicado com marcador (dado anterior à regra)
- **Não é despublicado nem alterado** automaticamente.
- Aparece em **"Só os que precisam de revisão"** (`listAdminProducts`), com o selo **"Texto provisório"** na lista.
- Na página do produto, o checklist mostra o item "Texto definitivo" pendente, com o campo e o texto.
- **2ª camada na loja:** o cartão da vitrine (`catalog.service`) passou a esconder a marca provisória com o mesmo `realOrNull` da página do produto (antes mostrava "Marca [CONFIRMAR_MARCA_DH]"). Facetas, busca e página já escondiam.

## Impacto
- Fixture do E2E `prepare-preview`: a placa de teste DH7508 passa a ser publicada sem a marca provisória.
- Testes de banco que cobrem como a loja trata produto publicado com marca provisória (catálogo, página, busca,
  atenção, insights): publicam pelo helper `tests/db/helpers/legacy-publish.ts`. O helper publica sem a marca e devolve
  a marca original pelo banco, o mesmo estado de antes; nenhuma asserção foi afrouxada.
- Fora deste PR (registrado):
  - renomear uma **marca** para um marcador pela tela de marcas, com produtos dela já na loja, não é bloqueado;
  - editar o **rótulo** de uma opção de venda de produto já na loja também não é conferido.

  Os dois aparecem na fila de revisão e no checklist.

## Testes
`tests/db/placeholder-publish.test.ts`, escrito antes: 4 casos de bloqueio falharam no código antigo. Também cobre o
colchete legítimo, a descrição longa que não bloqueia, a edição de produto ativo e o produto legado (não despublicado, na fila).

## Rollback
Fechar o PR, ou `git revert -m 1 <merge>` depois. Sem migration, dado ou configuração.
