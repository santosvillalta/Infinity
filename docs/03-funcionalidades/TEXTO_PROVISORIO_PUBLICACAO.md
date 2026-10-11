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
- **Opção de venda de produto na loja** (`addOffer`/`updateOffer`, PR de acompanhamento): criar, renomear ou **reativar**
  uma opção com rótulo provisório é recusado ("Opção de venda “[CONFIGURAR_PACK]”"). Opção desativada e produto fora da
  loja continuam livres (a publicação barra depois). Mexer em outra coisa de uma opção com rótulo antigo não trava.
- **Marca** (`updateBrand`, PR de acompanhamento): renomear para um marcador é recusado quando a marca tem produto na loja,
  com a contagem ("Esta marca está em 1 produto na loja…"). Marca sem produto na loja pode ter marcador (o cliente não vê).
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
- PR de acompanhamento (marca e opção de venda): só recusa gravação nova; não altera dado, não despublica nada. Telas
  afetadas: **Marcas** (salvar nome) e **Opções de venda** do produto (criar e reativar) — a recusa aparece como o aviso de
  erro que essas telas já mostram. Limite conhecido: renomear a marca e publicar um produto dela no mesmo instante pode
  escapar da conferência; o produto então aparece na fila de revisão (camada já existente) e a loja esconde a marca provisória.

## Testes
`tests/db/placeholder-publish.test.ts`, escrito antes: 4 casos de bloqueio falharam no código antigo. Também cobre o
colchete legítimo, a descrição longa que não bloqueia, a edição de produto ativo e o produto legado (não despublicado, na fila).
`tests/db/placeholder-brand-offer.test.ts` (acompanhamento), escrito antes: os 2 casos de bloqueio (marca; opção criada,
renomeada e reativada) falharam no código antigo; os casos livres (marca sem produto na loja, produto em rascunho) passam.

## Rollback
Fechar o PR, ou `git revert -m 1 <merge>` depois. Sem migration, dado ou configuração. O acompanhamento se reverte sozinho
do mesmo jeito, sem desfazer a regra de publicação.
