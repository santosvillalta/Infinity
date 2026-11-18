# Foto do produto ampliada em tela cheia (Arquiteto 41)

> [Índice da documentação](../README.md) › **Funcionalidades**

Pedido do dono, 17/11/2026: "O CLIENTE TEM QUE CONSEGUIR CLICAR NA IMAGEM E EXPANDIR". Antes, clicar/tocar na foto principal da página do
produto não fazia nada. **Só interface** — não toca checkout, pagamento, estoque, pedido, acesso nem dados pessoais (sem migration, sem
rota nova, sem leitura nova no banco).

## O que o cliente vê
- Na foto principal, um botão com a dica **sempre visível**: "Clique para ampliar" (computador, cursor de lupa) ou "Toque para ampliar" (celular/tablet — escolhido por `pointer: coarse`, nunca por hover).
- Tela cheia sobre fundo preto: contador "2 de 5", setas na tela, `←` `→`, deslizar o dedo; lupa (aproximar/afastar), duplo clique/toque (2× no computador, 2,5× no celular, rolando para ver as bordas) e a pinça nativa do celular.
- Fechar: X, `Esc`, toque na área vazia ao redor da foto e o botão **Voltar** do celular.
- A foto escolhida na ampliação é a que fica na galeria ao fechar. Sem foto (ilustração) ou foto que não carregou: **não há botão**.

## Como funciona (e por quê)
| Peça | Decisão |
|---|---|
| `src/components/store/product/photo-viewer.tsx` | cliente próprio sobre `<dialog>` + `showModal()`: foco preso, fundo inerte e `Esc` vêm do navegador. **Só entra no DOM depois do clique**; a foto grande não pesa na carga. |
| `photo-viewer-model.ts` | regras puras (índice circular, contador, deslize, duplo toque) — testadas sem navegador. |
| `product-gallery.tsx` | botão sobre a foto + estado compartilhado do índice; devolve o foco ao botão ao fechar. |
| `safe-img.tsx` | prop opcional `onFailedChange` (a galeria sabe se a foto falhou e não oferece "ampliar" sobre a ilustração). |
| Rolagem do fundo | `overflow: hidden` em `html` e `body` enquanto aberto; o valor anterior volta ao fechar. |
| Botão Voltar | ao abrir, `history.pushState` (sem URL nova); fechar por X/Esc/fora faz `history.back()` para desfazer a entrada; o Voltar do celular (`popstate`) só fecha. Não sai da página do produto e não recarrega. |
| Foto | a loja guarda **uma URL por foto** (sem variantes): a ampliação reusa a mesma, já em cache. Vizinhas são aquecidas só depois de aberto. |
| CSP | nenhum domínio novo, nenhum `style=` inline (só classes e rolagem por script), nenhuma biblioteca nova. |

## Falhas consideradas
- **Clique duplo / duplo toque:** fechar é idempotente (`closing`/`finished`); o duplo toque do celular é tratado por ponteiro e o `dblclick` só vale para mouse (não dispara duas vezes).
- **Esc duas vezes (Chrome fecha o `<dialog>` à força):** o evento `close` também chama o fechamento, que desfaz a entrada de histórico.
- **Voltar não dispara `popstate`:** o fechamento tem um prazo de 400 ms e fecha mesmo assim.
- **Foto que falha ao abrir:** a tela cheia mostra "Não foi possível carregar esta foto. Feche e tente de novo."; a galeria não oferece o botão se a foto principal já falhou.
- **StrictMode (dev):** a marca no histórico e o `showModal()` são protegidos contra execução dupla.
- **Revisão independente (Opus), corrigida:** foco do botão "Ampliar" cortado pela moldura (`!` nas utilidades, que perdiam para a regra global); deslizar com a página aproximada pela pinça não troca de foto; toque único na área vazia espera o duplo toque (que aproxima) antes de fechar; aproximada, o palco fica focável (Tab) e, com o foco nele, as setas rolam a foto — e ele continua focável por clique mesmo afastado, para o foco não cair fora do diálogo (r234 M-1: setas seguem trocando de foto depois de afastar com o duplo clique); sem o botão (foto atual falhou), o foco volta à moldura da foto, nunca ao `<body>`.
- **Resíduo conhecido (sem risco):** após fechar, o navegador mantém uma entrada "à frente" no histórico (comportamento padrão de `history.back()`); o botão Avançar não reabre nada.

## Testes
- `src/components/store/product/__tests__/photo-viewer-model.test.ts` e `product-gallery-ampliar.test.ts` (o 2º falha no código anterior — `docs/evidence/arq41-foto-ampliar/antes-testes-falham.txt`).
- `tests/e2e/foto-ampliar.spec.ts` (computador 1440 e celular 390): abre, navega, circular, zoom, Esc/X/fora/Voltar, foco devolvido, fundo travado, alvos de 44 px, sem overflow, tela cheia fora do HTML inicial. A fixture `scripts/e2e/prepare-preview.ts` dá à placa receptora mais 2 fotos (arquivos da marca, que o build serve).

## Rollback
Reverter o PR (4 arquivos de código + 1 fixture). Nenhum dado, migration ou configuração para desfazer; a galeria volta a ser só miniaturas + foto.
