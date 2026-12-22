# Guia do dono — link de parceiro com desconto automático

> [Índice da documentação](../README.md) › Funcionalidades › Guia
>
> Para o dono, em linguagem simples. O desenho técnico, os riscos e o rollback estão em [`LINK_PARCEIRO.md`](LINK_PARCEIRO.md).

## O que é

Um link só seu para cada parceiro. Quem clica nele ganha um desconto automático em todos os produtos, sem precisar digitar cupom. O frete
não muda. Cada pedido que vem do link fica marcado com o nome do parceiro, e você recebe um e-mail a cada venda **paga** que veio dele.
A RGBTech já vem cadastrada: 10% de desconto, e o clique vale 7 dias.

## Criar um parceiro novo (passo a passo)

1. Entre no painel e abra **Promoções › Parceiros**.
2. Clique em **Novo parceiro**.
3. Preencha:
   - **Nome do parceiro**: como o cliente vai ver (ex.: RGBTech).
   - **Apelido do link**: o fim do link, só letras minúsculas sem acento, números e hífen (ex.: `rgbtech`). O link fica
     `https://infinityled.com.br/parceiro/rgbtech`.
   - **Desconto (%)**: de 1% a 50%.
   - **Validade do clique (dias)**: por quantos dias o desconto fica guardado no celular ou computador de quem clicou (padrão: 7).
   - **Começa em / Termina em** (opcional): para uma campanha com data. Vazio = começa agora e não acaba.
   - **Onde o desconto aparece**: marque os lugares (faixa no topo, cartões de produto, página do produto, carrinho, checkout, e-mail e página
     do pedido). Nos cartões, no produto, no carrinho, no checkout e no pedido, a caixa liga o **preço cortado com o valor da parceria**. Deixe os
     quatro primeiros lugares de preço ligados juntos, para o site inteiro mostrar o mesmo valor. Desmarcar não tira o desconto: ele continua no total.
   - **Aviso de venda por e-mail**: deixe marcado para receber um e-mail a cada venda paga. Deixe o endereço vazio para usar o e-mail
     de avisos da loja, ou ponha o e-mail do parceiro (ele recebe só o número do pedido e os valores, nunca os dados do cliente).
4. Deixe **Ativo** marcado, digite o **código do aplicativo** de 2 etapas e clique em **Criar parceiro**.

> **RGBTech, um passo depois da instalação:** envie a logo em **Promoções › Parceiros › RGBTech › Logo** (o passo 5 abaixo). Enquanto ela não for
> enviada, o selo mostra só o nome "RGBTech" no lugar da logo.

> **RGBTech:** ela já vem criada com o aviso ligado e o endereço vazio, então o aviso chega no e-mail de avisos da loja (Painel › Configurações › Dados da empresa).
> Se esse e-mail não estiver preenchido, nenhum aviso sai: preencha lá ou ponha um endereço no próprio parceiro.

## Mudar o que está escrito, a cor e a logo

Tudo na página do parceiro (**Promoções › Parceiros** › clique no nome). Nada disso muda o desconto: só a aparência.

1. **Textos**: cada lugar (faixa do topo, cartões, página do produto, carrinho, checkout, e-mail e página do pedido) tem uma caixa com o texto de hoje.
   Troque como quiser, usando as **variáveis** entre chaves, que viram o valor certo para cada cliente:
   - `{parceiro}`: o nome do parceiro (ex.: RGBTech);
   - `{desconto}`: o percentual (ex.: 10%);
   - `{validade}`: até quando vale (ex.: 27/12);
   - `{economia}`: quanto o cliente economiza (no carrinho, no checkout e no produto);
   - `{preco}`: o preço do produto já com o desconto (só na página do produto).
   Use `{desconto}` em vez de escrever "10%": se um dia você mudar o desconto, o texto acompanha sozinho. Se você escrever o número à mão, o
   painel avisa (mas deixa salvar).
   Para **negrito**, ponha entre asteriscos: `*assim*`. Cada caixa mostra quantas letras cabem e quais variáveis valem ali. Se algo estiver
   errado (uma variável que não existe, `<` ou `>`, texto longo demais), a tela avisa na hora e o painel não salva. **Voltar ao texto padrão**
   desfaz. No e-mail e na página do pedido só vale `{parceiro}`, porque o pedido é de antes e o % de hoje pode ser outro. Atenção: mudar o
   texto da página do pedido muda também a frase nos pedidos antigos (só a frase; os valores continuam os que foram pagos).
2. **Cor da faixa**: escolha a **cor da loja** (escura no tema claro, clara no tema escuro), uma das cores prontas da marca, ou **Outra cor**.
   Em "Outra cor", escolha também se o texto é claro ou escuro; a tela mostra se fica **legível** (contraste de pelo menos 4,5:1). Se ficar
   ilegível, o painel não salva.
3. **Prévia ao vivo**: enquanto você muda nome, desconto, textos, cor ou logo, a prévia mostra na hora como a loja fica. No computador ela fica ao lado e
   acompanha a rolagem (**Ampliar** abre grande). No celular, toque em **Ver prévia**; ao fechar, o que você digitou continua lá. Escolha a tela
   (**Início**, **Produto**, **Carrinho**), o tamanho (**Celular**, **Computador**) e o tema (**Claro**, **Escuro**). Os produtos são de exemplo.
   **É só prévia**: nada vai para a loja até você salvar o parceiro. A logo escolhida também aparece ali, mas só vale depois de **Enviar logo**.
   Checkout, e-mail e página do pedido não aparecem na prévia.
4. Digite o **código do aplicativo** e clique em **Salvar parceiro**.
5. **Logo**: na seção **Logo** da página do parceiro, clique em **Enviar a logo**, escolha o arquivo (PNG, JPEG ou WebP, até 2 MB; SVG não é
   aceito, e a imagem pode ter no máximo 4.000 pixels de lado) e clique em **Enviar logo**. Ela aparece na hora no **selo da parceria**
   (Infinity + aperto de mão + parceiro), numa plaquinha arredondada. Logo com **fundo preto** (como a da RGBTech): deixe a plaquinha **Escura**. Logo escura com fundo transparente:
   escolha **Clara**. No formulário, marque onde o selo aparece (faixa, cartões, produto, carrinho, checkout). Sem logo, o selo mostra o nome do parceiro.
   A logo só aparece para quem veio pelo link; nunca vai para o Google.

## Mandar o link

1. Na lista de parceiros (ou na página do parceiro), clique em **Copiar link**.
2. Mande para o parceiro por WhatsApp ou e-mail.
3. Antes de mandar, teste numa **janela anônima** do navegador: abra o link, confira a faixa (texto, cor e logo), o preço cortado
   nos produtos e o desconto no carrinho.

O desconto também funciona em qualquer página da loja: basta pôr `?parceiro=apelido` no fim do endereço (ex.:
`https://infinityled.com.br/p/fita-led?parceiro=rgbtech`).

## Pausar, mudar e acompanhar

- **Pausar**: abra o parceiro e clique em **Pausar parceiro**. O desconto e a faixa somem na hora, inclusive para quem já tinha clicado.
  Não pede código. Para voltar, use **Reativar** (pede o código do aplicativo).
- **Mudar o %, as datas ou o resto**: edite e salve (pede o código). Pedidos já feitos não mudam.
- **Trocar o apelido** faz o link antigo parar de dar desconto. Mande o link novo.
- **Parceiros**: a lista mostra, no período escolhido, os pedidos pagos, o total vendido e o desconto dado. Em **Pedidos** há o selo
  "Parceiro …" e o filtro **Parceiro**.

## Bom saber

- **Preço cortado**: quem veio pelo link vê o preço normal cortado e o valor da parceria em verde, no site inteiro. Quem não veio pelo link, e o Google,
  continuam vendo o preço normal. Produto em promoção: o desconto é sobre o preço da promoção, e é esse que aparece cortado.
- Com **vários produtos** no carrinho, uma linha pode mostrar **1 centavo** a mais ou a menos que a página do produto. É o arredondamento: a soma das
  linhas é sempre o total cobrado.
- Se o cliente digitar um **cupom maior**, os preços voltam ao normal em todas as telas (vale o cupom), e a faixa explica.
- Vale **um desconto por pedido, sempre o maior** (sua decisão de 20/12). Se o cliente digitar outro cupom, o site compara os dois em reais e
  aplica o que economiza mais. No empate, vale o do parceiro, e o cupom do cliente não é gasto. A tela diz qual valeu e por quê. O pedido
  continua contando como venda do parceiro nos dois casos.
- Cupom de **frete grátis**: o checkout compara o valor do frete com o desconto do parceiro e aplica o maior. Se a entrega já for grátis,
  retirada ou a combinar, vale o desconto do parceiro.
- **Pedido mínimo** (hoje desligado; sua decisão de 20/12): se você ligar, o desconto automático do parceiro **não conta** para o mínimo. Exemplo:
  mínimo de R$ 100,00, cliente da RGBTech com R$ 100,00 em produtos paga R$ 90,00 e o site aceita. O **cupom digitado continua contando**: com um
  cupom de 15%, os mesmos R$ 100,00 viram R$ 85,00 e ficam abaixo do mínimo. O frete não entra nessa conta.
- Se você puser uma data em **Termina em**, a faixa mostra o que acabar primeiro: essa data ou a validade do clique.
- **Deu problema com o desconto do parceiro?** Pause o parceiro no painel: resolve na hora, sem mexer no servidor. Voltar a loja para uma versão
  de antes dos parceiros só com a equipe técnica: a loja sai do ar por alguns minutos e, depois da primeira venda marcada, o sistema não deixa
  apagar o histórico dela.
- O link é público: quem receber o link repassado também ganha o desconto. Se isso virar problema, pause o parceiro.
- O desconto fica no aparelho de quem clicou. Em outro celular ou navegador, a pessoa precisa clicar no link de novo.
