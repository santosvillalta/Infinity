# Aviso de compra em quantidade (Arq 44, 06/12/2026)

> [Índice da documentação](../README.md) › Funcionalidades

> Pedido do dono (06/12/2026): "quero que ali no ícone de WhatsApp e em outros lugares do site esteja uma mensagem destacada falando que se a
> pessoa desejar entrar em contato para comprar uma quantidade grande de algum produto pode entrar em contato para negociação".
> Só interface: **sem banco, sem preço, sem estoque, sem checkout, sem migration, sem risco novo (R-xx)**. Aguarda CI, revisão independente e o "sim às telas" do dono.

## 1. O que o cliente vê

| Onde | O quê | Como funciona |
|---|---|---|
| **Botão do WhatsApp** (todas as páginas onde ele já existe) | balão ao lado do botão: **"Vai comprar em quantidade? Fale com a gente e negocie."** | sempre visível, sem hover, igual no celular e no computador; clicar abre o WhatsApp com a mensagem "Olá! Quero comprar em quantidade e negociar."; tem **X** para fechar (vale até o fim da visita) |
| **Página do produto** | cartão **"Vai comprar em quantidade? Fale com a gente no WhatsApp e negocie."** + botão **"Negociar no WhatsApp"** + "ou peça um orçamento" | logo abaixo do botão de comprar e do total; a mensagem já leva o nome do produto: "Olá! Quero comprar em quantidade o produto *<nome>*." |
| **Carrinho** | o mesmo cartão, na coluna dos itens | fora do resumo, então nada fica entre o cliente e "Continuar para o checkout"; mensagem genérica |
| **Catálogo** (`/c`, categorias e busca) | o mesmo cartão, **depois** da lista e do quadro de ajuda | mensagem genérica; nunca antes dos produtos |
| **Início** | o mesmo cartão, logo abaixo das três opções de "Não sabe qual peça precisa?" | mensagem genérica |
| **Rodapé** (todas as páginas com rodapé completo) | faixa no topo do rodapé com o mesmo texto e botão | mensagem genérica; o rodapé mínimo do checkout **não** ganha a faixa |

**Sem WhatsApp configurado** (painel sem número): os cartões e a faixa trocam o botão por **"Pedir orçamento"** (o caminho que já existe, `/orcamento`), com a frase "Peça um orçamento e negocie."; o balão não aparece (o botão flutuante também não existe sem número).

**Destaque e animação (pedido do dono, 06/12/2026: "mais destacado ... com um destaque RGB ao redor e um pop-up saindo do ícone do zap"):** o balão, os cartões (produto, carrinho, catálogo, início) e a faixa do rodapé ganham o **degradê RGB da marca** (`--st-rgb`, o mesmo do botão "Tire sua dúvida"): borda de 2 px (`.st-rgb-border`) nos cartões e no balão, e duas linhas RGB (`.st-rgb-line`) na faixa. O botão "Negociar no WhatsApp" continua **verde**. O balão **sai do ícone**: cresce a partir da direita, com a ponta azul apontando para o botão, **uma vez** e **2,5 s depois** de a página abrir (CSS puro, funciona sem JavaScript); com movimento reduzido (`prefers-reduced-motion`) aparece direto, sem animação; nunca pisca em laço. O atraso também evita a "piscada" de quem já fechou o balão (ele é retirado antes de aparecer).

**Logo do WhatsApp nos ícones (pedido do dono, 07/12/2026: "não dá para colocar a logo do WhatsApp nesses ícones?"):** onde o botão ou o link abre o WhatsApp, o desenho é o logo (balão com o fone), não mais o balão genérico: botão flutuante, botão e círculo do aviso (cartão e faixa do rodapé), "Tirar dúvida no WhatsApp" e o atalho "WhatsApp" do produto, "Falar no WhatsApp" do início, da manutenção, do orçamento, do institucional, da conta, do pedido e do checkout, e "Mandar o link pelo WhatsApp" da retirada. Um componente só, `src/components/store/whatsapp-icon.tsx` (`WhatsAppIcon`): SVG inline de um traço, `currentColor` (branco no verde #0d7f3f, cor do texto nos links claros), `aria-hidden` e sem foco; sem dependência nova nem arquivo baixado, desenho padrão sem alteração. O nome acessível não muda ("Falar no WhatsApp" no botão flutuante; o texto visível nos demais). **Fica o balão genérico** (`MessageCircle`) onde o canal NÃO é o WhatsApp: "Tire sua dúvida sobre este produto" (suporte interno), o ladrilho "Falar com o atendimento" do início (o canal pode ser outro), o link "Falar com a equipe" do orçamento sem número (página de contato), contato/404 e o painel do administrador. Testes travam as duas listas (`whatsapp-icon.test.ts`).

## 2. Regra do Merchant Center ("Deturpação")

O aviso **só convida a negociar**. Não promete desconto, percentual, preço ou prazo, não cita frete grátis e não inventa quantidade mínima. Os textos ficam em `config/bulk-purchase.ts` (fonte única) e o teste `bulk-buy-notice.test.ts` falha se aparecer desconto, `%`, preço, `R$`, grátis, frete, mínimo, "a partir de", número de unidades, prazo ou promoção.

## 3. Decisões e por quê

- **Balão à parte do botão** (`.st-wa-note`), e não um botão maior: o botão redondo de 56 px do lote L1 ([`UIUX_L1_BOTOES_FLUTUANTES.md`](UIUX_L1_BOTOES_FLUTUANTES.md)) fica **idêntico** (mesmo nome "Falar no WhatsApp", mesmo tamanho, mesmo verde, abre a conversa sem texto). O balão acompanha o botão pelas mesmas regras de empilhamento no celular (barra de compra e faixa de estatística) e some onde o botão some (carrinho, checkout, orçamento, manutenção, contato).
- **Entre 640 e 800 px o balão some enquanto a faixa de estatística/cookies está aberta** (r242 M2): ali a faixa vira um cartão no canto esquerdo (448 px) e o balão ficaria por baixo dela. Abaixo de 640 px os dois sobem juntos acima da faixa (regras espelhadas); a partir de 800 px não se cruzam. O e2e `lgpd-estatistica` mede o balão em 375, 700 e 1440 px (só vale com o WhatsApp da loja configurado no banco do teste).
- **Nome do produto na mensagem** (r242 M1): corta por **caractere** (nunca no meio de um emoji) e descarta metades soltas de par vindas do cadastro; antes, um corte em cima de um emoji fazia `encodeURIComponent` lançar e derrubava a página do produto.
- **Balão com X, lembrado só na visita** (`sessionStorage`, chave `infinity.wa-note`; nada pessoal e nenhum cookie novo): um balão fixo que o cliente não consegue tirar cobriria conteúdo (inclusive botão de produto no catálogo) em todas as páginas. A faixa do rodapé, o produto e o carrinho continuam levando o aviso.
- **No celular, o balão não aparece na página do produto** (`max-lg:hidden`): lá o cartão de quantidade já está colado no botão de comprar, e o balão cobriria a compra. No computador aparece.
- **Carrinho: cartão na coluna dos itens**, e não no resumo: o resumo é fixo ao rolar (computador) e leva o botão do checkout; um cartão ali sairia por baixo dele ou ficaria entre o cliente e o checkout.
- **Catálogo e início:** o dono disse "sim" (06/12) à pergunta se queria um cartão também ali. No catálogo ele vem **depois** da lista e do quadro de ajuda (no celular o foco são os produtos); no início, abaixo das opções de ajuda. Só aparece quando há produto na lista.
- **Checkout, preço, estoque e banco: intocados.** O carrinho passa a ler `storeContact()` (só o número da loja, de `settings`); o layout da loja já lê a mesma configuração em toda página, então não surge dependência nova.
- O link antigo "Comprar em quantidade? Peça um orçamento" do produto virou o "ou peça um orçamento" do cartão (mesmo destino, `/orcamento?produto=<oferta>`).
- Rodapé: a classe `.st-footer-main` marca o bloco principal (antes era `> :first-child`, que agora é a faixa); o espaço no fim do rodapé do celular continua indo para o bloco principal.

## 3.1. Transparência LGPD

O X do balão grava **uma** chave no `sessionStorage` do navegador: `infinity.wa-note` = `closed`. Não é cookie, não leva dado pessoal, não vai ao servidor e some quando a aba fecha. Listada em [`R-08_LGPD_DIREITOS_DO_TITULAR.md`](../05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md); a política de privacidade da loja (texto do painel) pode citar: "guardamos, só durante a visita e só no seu navegador, a sua escolha de fechar o aviso de compra em quantidade".

## 4. Peças

`config/bulk-purchase.ts` (textos, `bulkMessage`, `bulkWhatsappHref`) · `src/components/store/bulk-buy-notice.tsx` (cartão e faixa, sem estado) · `src/components/store/whatsapp-fab.tsx` (balão) · `src/app/(storefront)/layout.tsx` (faixa do rodapé, `bulkHref` do botão) · `src/components/store/product/purchase-panel.tsx` (cartão do produto) · `src/app/(storefront)/carrinho/page.tsx` · `src/components/store/catalog/catalog-view.tsx` (+ `c/page.tsx`, `c/[slug]/page.tsx`, `buscar/page.tsx`, início) · `src/app/globals.css` (regras do balão e `.st-footer-main`). O número do WhatsApp **não é duplicado**: todos usam `storeContact().whatsappUrl`.

## 5. Cenários de falha

| Cenário | Resultado |
|---|---|
| Painel sem número de WhatsApp | cartões/faixa levam ao orçamento; sem balão; nenhum `wa.me` inventado |
| JavaScript desligado | cartões, faixa e balão aparecem (são HTML do servidor); só o **X** não funciona |
| `sessionStorage` bloqueado ou cheio | o balão simplesmente fica aberto; nada quebra |
| Clique duplo / abrir em outra aba | são links comuns (`target="_blank"`, `noopener`); não gravam nada |
| Nome do produto com acento, `&`, quebra de linha ou 500 letras | a mensagem é codificada (`encodeURIComponent`), espaços viram um só e o nome é cortado em 120 caracteres |
| Faixa de estatística/cookies e barra de compra no celular | o balão sobe junto com o botão (regras CSS espelhadas, testadas) |
| Produto indisponível ou "sob consulta" | o cartão continua (dá para negociar mesmo sem estoque); o "ou peça um orçamento" não repete o botão que o quadro de indisponível já tem |
| Cliente de outra pessoa / dado pessoal | nada de cliente entra na mensagem: só o nome público do produto |

## 6. Impacto e rollback

- **Impacto:** só aparência e links em páginas públicas; uma leitura a mais de `settings` no carrinho (a mesma que o layout já faz). Não toca checkout, pagamento, estorno, estoque, reserva, pedido, acesso nem dado pessoal.
- **Rollback:** reverter o PR (volta o link de texto antigo do produto, o rodapé e o botão como estavam). Não há nada para desfazer no banco nem no navegador do cliente (a chave `infinity.wa-note` expira com a aba).

## 6.1. Pontos da revisão r242 registrados (baixas)

- **Piscada de quem já fechou o balão:** resolvida pelo atraso de 2,5 s da animação (o balão é retirado antes de aparecer).
- **Landmarks com o mesmo nome:** os três têm nomes diferentes ("Atalho de compra em grande volume", "Compra em grande volume", "Compra em grande volume (rodapé)"). **CI do #242:** os rótulos NÃO podem conter a palavra "quantidade": o e2e antigo `getByLabel("Quantidade")` do produto casa por trecho e achou 3 elementos; a palavra ficou só no texto visível (teste trava).
- **Balão cobre um pedaço da lateral inferior no celular:** tem X, é lembrado na visita e some na página do produto; se o dono achar intrusivo, reduzir ao texto curto.
- **graphify:** o `graphify-out` fica fora do repositório; a atualização do grafo é da coordenação (`graphify-main`).

## 7. Testes

`src/components/store/__tests__/bulk-buy-notice.test.ts` (textos sem promessa; mensagem com e sem produto; cartão com e sem WhatsApp; faixa; balão visível no HTML do servidor e sem hover; botão redondo igual ao L1; fecha com X e só em `sessionStorage`; fora do produto no celular; some onde o botão some; regras CSS espelhadas; onde entra no layout, produto e carrinho) e os existentes `botoes-flutuantes.test.ts` (rodapé por `.st-footer-main`), `whatsapp-fab.test.ts` e `stats-notice.test.ts`. Posição real no celular: capturas 390 px e 1440 px do PR (ambiente de teste).
