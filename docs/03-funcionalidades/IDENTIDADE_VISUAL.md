# Identidade visual — logo oficial (Visual 4)

Nota: `scripts/dev/generate-email-mark.mjs` gerava o selo antigo do e-mail e NÃO foi alterado (fora do escopo); o selo novo vem do SVG oficial.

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
Topo (claro e escuro; `compacta`), rodapé (`horizontal`), 404 raiz, tela de entrada do painel (`horizontal`), cabeçalho do painel
(`simbolo`), e-mails (selo escuro com o ∞ + nome em texto, legível no e-mail claro e no escuro).
Acessibilidade: `role="img"` + `aria-label="Infinity Technology"`; no topo o link tem `aria-label` "<nome> — início".

## Cores de destaque
`--st-r/g/b` (loja) e `--ad-rgb` (painel) passaram para as três cores da marca (linha RGB, pontinhos, ponto "Disponível"). Nenhum texto
depende delas além do ícone `st-brand-icon` (azul, contraste melhor que o anterior). Os ícones verdes fixos (`#19c37d`) da página de
Manutenção ficaram como estavam.

## Rollback
Reverter o commit: volta `brand.tsx`, o CSS, os ícones e a imagem do e-mail. Sem banco, sem migration. E-mails já enviados apontam
para o mesmo `/email/infinity-mark.png` (passam a mostrar a imagem vigente).

## Não coberto
Versão com slogan (usa fonte monoespaçada que não está no SVG oficial — precisa do arquivo/fonte do designer); manifesto PWA;
`seo.logo_url` (configuração do painel para o JSON-LD, continua vazia até o dono preencher — pode apontar para `/brand/icon-512.png`).
