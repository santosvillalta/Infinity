# Guia do dono — link de parceiro com desconto automático

> [Índice da documentação](../README.md) › Funcionalidades › Guia
>
> Para o dono, em linguagem simples. O desenho técnico, os riscos e o rollback estão em [`LINK_PARCEIRO.md`](LINK_PARCEIRO.md).

## O que é

Um link só seu para cada parceiro. Quem clica nele ganha um desconto automático em todos os produtos, sem precisar digitar cupom. O frete
não muda. Cada pedido que vem do link fica marcado com o nome do parceiro, e você recebe um e-mail a cada venda **paga** que veio dele.
A RGBTech já vem cadastrada: 10% de desconto, e o clique vale 7 dias.

## Criar um parceiro novo (passo a passo)

1. Entre no painel e abra **Vendas › Parceiros**.
2. Clique em **Novo parceiro**.
3. Preencha:
   - **Nome do parceiro**: como o cliente vai ver (ex.: RGBTech).
   - **Apelido do link**: o fim do link, só letras minúsculas sem acento, números e hífen (ex.: `rgbtech`). O link fica
     `https://infinityled.com.br/parceiro/rgbtech`.
   - **Desconto (%)**: de 1% a 50%.
   - **Validade do clique (dias)**: por quantos dias o desconto fica guardado no celular ou computador de quem clicou (padrão: 7).
   - **Começa em / Termina em** (opcional): para uma campanha com data. Vazio = começa agora e não acaba.
   - **Onde o desconto aparece**: marque os lugares onde o cliente vê o aviso (faixa no topo, produto, carrinho, checkout, e-mail e
     página do pedido). Desmarcar só esconde o aviso daquele lugar: o desconto continua valendo e aparecendo no total.
   - **Aviso de venda por e-mail**: deixe marcado para receber um e-mail a cada venda paga. Deixe o endereço vazio para usar o e-mail
     de avisos da loja, ou ponha o e-mail do parceiro (ele recebe só o número do pedido e os valores, nunca os dados do cliente).
4. Deixe **Ativo** marcado, digite o **código do aplicativo** de 2 etapas e clique em **Criar parceiro**.

> **RGBTech:** ela já vem criada com o aviso ligado e o endereço vazio, então o aviso chega no e-mail de avisos da loja (Painel › Empresa).
> Se esse e-mail não estiver preenchido, nenhum aviso sai: preencha lá ou ponha um endereço no próprio parceiro.

## Mandar o link

1. Na lista de parceiros (ou na página do parceiro), clique em **Copiar link**.
2. Mande para o parceiro por WhatsApp ou e-mail.
3. Antes de mandar, teste numa **janela anônima** do navegador: abra o link, confira a faixa "Bem-vindo, cliente …" e o desconto no
   carrinho.

O desconto também funciona em qualquer página da loja: basta pôr `?parceiro=apelido` no fim do endereço (ex.:
`https://infinityled.com.br/p/fita-led?parceiro=rgbtech`).

## Pausar, mudar e acompanhar

- **Pausar**: abra o parceiro e clique em **Pausar parceiro**. O desconto e a faixa somem na hora, inclusive para quem já tinha clicado.
  Não pede código. Para voltar, use **Reativar** (pede o código do aplicativo).
- **Mudar o %, as datas ou o resto**: edite e salve (pede o código). Pedidos já feitos não mudam.
- **Trocar o apelido** faz o link antigo parar de dar desconto. Mande o link novo.
- **Vendas**: a lista mostra, no período escolhido, os pedidos pagos, o total vendido e o desconto dado. Em **Vendas › Pedidos** há o selo
  "Parceiro …" e o filtro **Parceiro**.

## Bom saber

- Vale **um desconto por pedido, sempre o maior** (sua decisão de 20/12). Se o cliente digitar outro cupom, o site compara os dois em reais e
  aplica o que economiza mais. No empate, vale o do parceiro, e o cupom do cliente não é gasto. A tela diz qual valeu e por quê. O pedido
  continua contando como venda do parceiro nos dois casos.
- Cupom de **frete grátis**: o checkout compara o valor do frete com o desconto do parceiro e aplica o maior. Se a entrega já for grátis,
  retirada ou a combinar, vale o desconto do parceiro.
- **Pedido mínimo** (hoje desligado): se você ligar, ele conta os produtos já com o desconto. Um cliente do parceiro com pouco acima do mínimo
  pode ficar abaixo dele por causa do desconto, e o site não deixa finalizar.
- Se você puser uma data em **Termina em**, a faixa mostra o que acabar primeiro: essa data ou a validade do clique.
- **Voltar a loja para uma versão antiga?** Antes, pause **todos** os parceiros. A versão antiga aceitaria o código interno do parceiro como
  um cupom comum.
- O link é público: quem receber o link repassado também ganha o desconto. Se isso virar problema, pause o parceiro.
- O desconto fica no aparelho de quem clicou. Em outro celular ou navegador, a pessoa precisa clicar no link de novo.
