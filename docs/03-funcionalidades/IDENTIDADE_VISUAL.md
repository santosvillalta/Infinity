# Identidade visual — logo oficial (Visual 4)

Gerador: `pnpm exec tsx scripts/dev/generate-brand-assets.mjs` refaz TODOS os arquivos abaixo a partir do SVG oficial guardado em `scripts/dev/brand-source/` (substitui o antigo `generate-email-mark.mjs`). As cores e as tintas vêm de **`config/brand-visual.ts`** (lugar único em código). Opções: `--out <pasta>` escreve fora do projeto; `--only=text` gera só SVG e `brand-data.ts`, sem navegador.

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
| Cores e tintas da marca (fonte única em código) | `config/brand-visual.ts` (`brandColors`, `brandTones`, caminhos do selo do e-mail e da logo do Google). Lê daqui: o gerador, o layout dos e-mails, a animação da página inicial, a tinta reserva do `BrandLogo` e o JSON-LD |
| Tinta/cinza seguindo o tema | `--brand-ink`, `--brand-tech` em `src/app/globals.css` (`:root`, claro e escuro); o CSS repete os valores da configuração e `config/__tests__/brand-visual-parity.test.ts` falha se divergirem |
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

## Provas de que nada muda (passo 7 da marca)
Fotos tiradas ANTES da troca, que continuam passando: hash dos arquivos da marca e variáveis de cor do CSS (`config/__tests__/brand-visual-golden.test.ts`), desenho da animação (`hero-logo-golden.test.ts`, quase 200 mil chamadas ao canvas), HTML do `BrandLogo` (`brand-logo-golden.test.ts`), cabeçalho das páginas — imagem de compartilhamento e logo do Google (`brand-head-golden.test.ts`) — e a foto dourada dos e-mails. O gerador, rodado numa pasta temporária, reproduz SVG e `brand-data.ts` byte a byte (`config/__tests__/brand-generator.test.ts`). `brand-data.ts` tem fim de linha fixo (LF) em `.gitattributes`.

## Para trocar a marca: o que conferir
Editar `config/brand-visual.ts`, trocar o SVG oficial, rodar o gerador e rodar esses testes (eles dizem o que ficou para trás). Três lugares repetem tons parecidos com os da marca **de propósito** e não leem a configuração: as cores à escolha do dono para o selo de parceiro (`modules/partners/partner-color.ts`), o cartão do carrinho por link (`modules/shared-cart/share-card.tsx`) e a tela de erro de último recurso (`app/global-error.tsx`, que precisa funcionar sem o CSS do site). O nome desenhado dentro do vetor ("infinity technology") é arte, não texto: só muda com arte nova.

## Rollback
Reverter o commit: volta `brand.tsx`, o CSS, os ícones e a imagem do e-mail. Sem banco, sem migration. E-mails já enviados apontam
para o mesmo `/email/infinity-mark.png` (passam a mostrar a imagem vigente).

## Não coberto
Versão com slogan (usa fonte monoespaçada que não está no SVG oficial — precisa do arquivo/fonte do designer); manifesto PWA;
Nome da loja (11/11/2026): o dono decidiu "Infinity LED" (`storeDefaults.name`, `NOME_DA_LOJA_E_TERMOS.md`); o vetor do logo ainda diz "infinity technology" e só muda com nova arte aprovada pelo dono.
O vetor da marca é fixo "Infinity Technology"; `contact.name` continua só no `aria-label`/título. Se a marca mudar, os arquivos são gerados de novo a partir do novo SVG.
