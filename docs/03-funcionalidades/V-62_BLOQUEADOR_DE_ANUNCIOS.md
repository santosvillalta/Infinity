# V-62 — listas do painel sumindo com bloqueador de anúncio (AdBlock)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Achado em produção em 24/10/2026 (fase 0): em `/admin/orcamentos` o card "Novos" mostrava 1, mas a lista ficava vazia — a linha
> aparecia no carregamento e sumia. Dados e consulta certos; na janela anônima a lista ficava. Causa: a extensão **AdBlock** do
> Chrome do dono. Escrito antes da correção.

## Causa
Bloqueadores de anúncio (AdBlock, uBlock Origin, Adblock Plus) usam a lista **EasyList**, que tem ~13.600 regras de "esconder
elemento" **genéricas** — valem em qualquer site, só pelo nome da classe ou do id. Uma delas é `##.ad-table`. A tabela do painel
(`DataTable`, `src/components/admin/ui/index.tsx`) usava exatamente a classe `ad-table` ("ad" de *admin*), então **toda lista do
painel** ficava escondida: Pedidos, Orçamentos, Produtos, Preços, Estoque, Pós-venda, Financeiro, Analytics de produtos, Busca,
Custos, Canais, Frete e Status. O bloqueador aplica a regra depois que a página aparece — por isso "aparece e some".

Varredura completa (13.634 seletores genéricos × 46 telas do painel e da loja, na cópia local com os dados do E2E):
[`../evidence/v62/varredura-easylist.log`](../evidence/v62/varredura-easylist.log). Só `.ad-table` casava; **a loja não tinha
nenhum**. A tela de Promoções também não (o nome da rota não é classe).

## Correção
- `ad-table` → `adm-tabela`; por prevenção, `ad-td-value` → `adm-td-valor` e `ad-rgb-line` → `adm-linha-rgb` (prefixo `ad-`
  é o mais caçado pela EasyList). Só nomes de classe: o visual não muda (as regras do `globals.css` são as mesmas).
- Os utilitários de cor do Tailwind (`text-ad-muted`, `bg-ad-raised`…) **não** são afetados: o nome da classe não começa com
  `ad-`, e a EasyList não tem regra para eles (varredura).

## Teste (antes da correção)
`config/__tests__/v62-adblock-seletores.test.ts` (roda no CI): nenhuma classe/id em `src/` começa com os prefixos que a EasyList
caça (`ad-`, `ads-`, `adv-`, `advert-`, `banner-`, `sponsor-`, `promo-`…), e a tabela usa `adm-tabela` no CSS e no componente.
Antes: falha listando os 28 usos ([`before.log`](../evidence/v62/before.log)); depois: passa ([`after.log`](../evidence/v62/after.log)).
Capturas para o "sim" do dono (com a regra do AdBlock simulada): antes a lista some; depois aparece, no computador e no celular.

## Limites (revisão do #111) e como repetir
- A guarda (`v62-adblock-seletores.test.ts`) barra classe/id que **começa** com os prefixos caçados (`ad-`, `banner-`…), que **é**
  o termo puro (`ad`, `ads`, `banner`, `promo`, `sponsored`, `advertisement`…) ou que **termina** nele (`top-ad`,
  `footer-banner`…), e atributos `data-ad-*`. Ela lê `className`/`id` literais, as strings de `cn(...)` e os seletores do CSS: uma
  classe montada por variável ou vinda de fora (texto do banco, HTML de política) escapa — a varredura abaixo cobre o resultado.
- A varredura usou **só a EasyList**, só as regras **genéricas**, só o **HTML do servidor**. Ficaram fora: uBlock filters,
  AdGuard, EasyPrivacy, regras de domínio e conteúdo montado no navegador. Na **bateria final**, testar com as extensões de verdade
  (AdBlock e uBlock Origin) no Chrome.
- Repetir antes de abrir ao público e depois de mudança grande de layout: `scripts/dev/easylist-varredura.mjs` (instruções no
  cabeçalho; cópia local com os dados do E2E, nunca produção).

## Impacto e rollback
Só nomes de classe em 4 arquivos (`globals.css`, `ui/index.tsx`, `shell.tsx`, `login-shell.tsx`); nenhum dado, regra, rota ou
texto muda. Rollback: reverter o PR (volta a sumir com bloqueador). Risco residual: a EasyList muda com o tempo — o teste barra os
prefixos conhecidos; uma regra nova e diferente só seria vista por nova varredura (repetir antes da abertura ao público).
