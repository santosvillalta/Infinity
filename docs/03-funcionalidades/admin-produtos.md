# Guia — Produtos, categorias e marcas (Etapa 7)

> [Índice da documentação](../README.md) › **Funcionalidades**

## Onde está cada coisa
| Camada | Arquivo | Conteúdo |
|---|---|---|
| Validação | `src/modules/products/products.schema.ts` | Zod de produto (criação/edição — **SKU só na criação**), oferta, alias, BOM, filtro de lista, categoria, marca |
| Regras | `src/modules/products/products.service.ts` | criar (nasce `draft` + oferta "Unidade"), editar, `activationBlockers`, mudar status, ofertas, aliases, BOM, imagens — todas com `requirePermission` e `audit` na transação |
| Acesso admin | `src/modules/products/products.repo.ts` | listagem com busca por nome/SKU/alias, paginação |
| **Acesso público** | `src/modules/products/products.public-repo.ts` | `PUBLIC_PRODUCT_SELECT` explícito; `FORBIDDEN_PUBLIC_KEYS` testado; disponibilidade em **faixa** |
| Categorias / marcas | `src/modules/{categories,brands}/*.service.ts` | árvore com proteção contra ciclo; exclusão bloqueada se houver produtos/filhos; soft delete de categoria |
| Storage | `src/modules/storage/*`, `src/integrations/storage/{local,s3}` | `FileStorage`: S3/R2 quando `S3_*` definido, senão `public/uploads` (dev) |
| Painel | `src/app/(admin)/admin/{produtos,categorias,marcas}` + `src/components/admin/*` | Server Actions via `runAdminAction` (sessão obrigatória, erros de domínio viram mensagem) |

## Regras aplicadas
- Produto nasce **draft**; ativar exige: nome sem placeholder, sem `needs_review`, ≥1 oferta ativa, preço ativo no canal `site`, ≥1 imagem, peso e 3 dimensões; bundle exige BOM. A tela mostra exatamente o que falta.
- SKU canônico imutável (schema + trigger). Alias já usado por outro produto é rejeitado; alias de oferta de outro produto é rejeitado. Oferta com o mesmo pack é rejeitada.
- Produto com histórico nunca é apagado → **archived**. Categoria excluída = soft delete.
- BOM só por ação explícita do administrador (uma linha `uuid;quantidade` por componente); vazio = composição desconhecida.
- Custos aparecem no `getProduct` só com `costs.read` (mesmo dentro do painel).
- Público: só `active`; sem custo/estoque exato/anúncios/aliases/`needs_review`; estoque como `in_stock | low_stock | out_of_stock | backorder | quote_only`.

## Como fazer
- **Cadastrar um produto:** Produtos → Novo → SKU + nome (+ categoria) → Criar. Depois: dados, ofertas (packs), imagens, aliases; preço em *Preços* (Etapa 9); estoque em *Estoque* (Etapa 8) → Ativar.
- **Adicionar uma oferta (pack):** na página do produto, "Adicionar oferta" (rótulo + unidades base). Cada oferta recebe preço próprio na Etapa 9.
- **Escolher qual opção aparece primeiro:** aba Venda → setas ↑ ↓ da coluna Ordem. A primeira à venda com preço é a que a página do produto abre e a que vai ao Google Shopping (selo "Aparece primeiro"). Detalhes: [`OPCAO_PADRAO_PAINEL.md`](OPCAO_PADRAO_PAINEL.md).
- **Trocar de storage:** definir `S3_ENDPOINT/S3_BUCKET/S3_ACCESS_KEY/S3_SECRET_KEY/S3_PUBLIC_URL`; nada muda no código.

## Verificado (17/09/2026)
9 testes de integração (`tests/db/products.test.ts`): permissão no serviço; SKU duplicado/inválido, slug duplicado, SKU imutável; oferta e alias duplicados, alias de outra oferta; ativação bloqueada → liberada após preço+imagem+dimensões; bundle sem BOM nunca ativa; público sem chaves internas e `draft` invisível; disponibilidade em faixa; BOM explícita (custo do kit derivado aparece na view); ciclo e exclusão de categoria; marca com produtos; custos só com `costs.read`. HTTP: `/admin/produtos` lista os 14 canônicos, busca por alias `DH` encontra, página do produto mostra bloqueios de ativação, anúncios vinculados e custo; sem sessão → 307.
