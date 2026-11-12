# Identidade visual — logo oficial (Visual 4)

Gerador: `node scripts/dev/generate-brand-assets.mjs` refaz TODOS os arquivos abaixo a partir do SVG oficial guardado em `scripts/dev/brand-source/` (substitui o antigo `generate-email-mark.mjs`).

Fonte: SVG oficial do dono (`infinity-horizontal-fundo-claro.svg`) e a folha de referência dele. A marca **não foi redesenhada**: as
variações recompõem os mesmos grupos do oficial (símbolo ∞ com contorno vermelho/verde/azul, "infinity" com os três pingos,
"technology" em cinza); só o neutro muda no fundo escuro (tinta `#0B1220` → branco; cinza `#5B6475` → `#A9B2C3`).
Cores da marca: `#FF3355`, `#1FE07A`, `#2D6BFF`.

## Onde está cada coisa
| O quê | Arquivo |
|---|---|
| Variações em SVG (claro/escuro): `horizontal`, `compacta` (topo do site), `empilhado`, `nome` (só o nome — assinatura de e-mail/NF), `simbolo` | `public/brand/infinity-<variação>-<claro ou escuro>.svg` |
| "Só o nome" em PNG (assinatura de e-mail, NF) | `public/brand/infinity-nome-<claro ou escuro>.png` |
| Dados do vetor usados pela loja (gerado do oficial; não editar à mão) | `src/components/store/brand-data.ts` |
| Componente da loja e do painel | `BrandLogo` em `src/components/store/brand.tsx` |
| Tinta/cinza seguindo o tema | `--brand-ink`, `--brand-tech` em `src/app/globals.css` (`:root`, claro e escuro) |
| Favicon (16/32/48), ícone 192, ícone Apple 180 | `src/app/favicon.ico`, `src/app/icon.png`, `src/app/apple-icon.png` (convenção do Next) |
| Ícones 192/512 (zona segura) e favicon 32 | `public/brand/icon-192.png`, `icon-512.png`, `favicon-32.png` (sem manifesto: o site não é PWA) |
| Imagem de compartilhamento 1200×630 | `public/brand/og-infinity.png` — padrão em `DEFAULT_OG_IMAGE` (`seo.service.ts`) para página/produto/categoria SEM foto própria, e no layout raiz |
| Selo do e-mail (80×50 = 2× de 40×25) | `public/email/infinity-mark.png` — mesmo caminho de antes (regra do nginx `/email/*.png` e teste R-112 intactos) |

## Onde a marca aparece
Topo (claro e escuro; `compacta`), rodapé (`compacta`: o "technology" da versão horizontal fica ilegível abaixo de ~56 px de altura), 404 raiz, tela de entrada do painel (`horizontal`), cabeçalho do painel
(`simbolo`), JSON-LD `Organization.logo` (padrão `/brand/icon-512.png`; `seo.logo_url` do painel sobrescreve), e-mails (selo escuro com o ∞ + nome em texto, legível no e-mail claro e no escuro).
Acessibilidade: `role="img"` + `aria-label="Infinity Technology"`; no topo o link tem `aria-label` "<nome> — início".

## Cores de destaque
`--st-r/g/b` (loja) e `--ad-rgb` (painel) passaram para as três cores da marca: ficam na logo, na linha RGB, nos pontinhos decorativos e no
azul do ícone `st-brand-icon` (4,5:1, melhor que o anterior). **Verde de interface:** o verde vivo `#1FE07A` dá só 1,75:1 sobre o claro,
então indicadores (etapas concluídas, ✓ do pedido, ponto "Disponível", ícones de sucesso) usam `--st-g-ui` (`#0F7A4F` no claro, ≥ 5:1;
`#1FE07A` no escuro). E-mails: faixa RGB e "∞" de reserva na mesma paleta (`email-layout.ts`). Os ícones verdes fixos (`#19c37d`) da página de
Manutenção e do cartão de trabalhos ficaram como estavam.

## Rollback
Reverter o commit: volta `brand.tsx`, o CSS, os ícones e a imagem do e-mail. Sem banco, sem migration. E-mails já enviados apontam
para o mesmo `/email/infinity-mark.png` (passam a mostrar a imagem vigente).

## Não coberto
Versão com slogan (usa fonte monoespaçada que não está no SVG oficial — precisa do arquivo/fonte do designer); manifesto PWA;
Nome da loja (11/11/2026): o dono decidiu "Infinity LED" (`storeDefaults.name`, `NOME_DA_LOJA_E_TERMOS.md`); o vetor do logo ainda diz "infinity technology" e só muda com nova arte aprovada pelo dono.
Plano white-label (pós-lançamento): o vetor da marca é fixo "Infinity Technology"; `contact.name` continua só no `aria-label`/título. Para outra loja, regerar os arquivos com o SVG do cliente.
