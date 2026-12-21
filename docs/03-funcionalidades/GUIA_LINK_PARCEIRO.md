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

## Mudar o que está escrito, a cor e a logo

Tudo na página do parceiro (**Vendas › Parceiros** › clique no nome). Nada disso muda o desconto: só a aparência.

1. **Textos**: cada lugar (faixa do topo, linha do produto, carrinho, checkout, e-mail e página do pedido) tem uma caixa com o texto de hoje.
   Troque como quiser, usando as **variáveis** entre chaves, que viram o valor certo para cada cliente:
   - `{parceiro}`: o nome do parceiro (ex.: RGBTech);
   - `{desconto}`: o percentual (ex.: 10%);
   - `{validade}`: até quando vale (ex.: 27/12);
   - `{economia}`: quanto o cliente economiza (no carrinho, no checkout e no produto);
   - `{preco}`: o preço do produto já com o desconto (só na linha do produto).
   Para **negrito**, ponha entre asteriscos: `*assim*`. Cada caixa mostra quantas letras cabem e quais variáveis valem ali. Se algo estiver
   errado (uma variável que não existe, `<` ou `>`, texto longo demais), a tela avisa na hora e o painel não salva. **Voltar ao texto padrão**
   desfaz. No e-mail e na página do pedido só vale `{parceiro}`, porque o pedido é de antes e o % de hoje pode ser outro.
2. **Cor da faixa**: escolha a **cor da loja** (escura no tema claro, clara no tema escuro), uma das cores prontas da marca, ou **Outra cor**.
   Em "Outra cor", escolha também se o texto é claro ou escuro; a tela mostra se fica **legível** (contraste de pelo menos 4,5:1). Se ficar
   ilegível, o painel não salva.
3. **Prévia**: logo abaixo, a faixa aparece como no **celular** e no **computador**, com o que está na tela, antes de salvar.
4. Digite o **código do aplicativo** e clique em **Salvar parceiro**.
5. **Logo**: na seção **Logo** da página do parceiro, clique em **Enviar a logo**, escolha o arquivo (PNG, JPEG ou WebP, até 2 MB; SVG não é
   aceito) e clique em **Enviar logo**. Ela aparece na hora na faixa de quem veio pelo link, no lugar do ícone de aperto de mão, numa
   plaquinha arredondada. Logo com **fundo preto** (como a da RGBTech): deixe a plaquinha **Escura**. Logo escura com fundo transparente:
   escolha **Clara**. No formulário, marque onde a logo aparece (faixa, linha do produto, aviso do carrinho). **Tirar logo** volta o ícone.
   A logo só aparece para quem veio pelo link; nunca vai para o Google.

## Mandar o link

1. Na lista de parceiros (ou na página do parceiro), clique em **Copiar link**.
2. Mande para o parceiro por WhatsApp ou e-mail.
3. Antes de mandar, teste numa **janela anônima** do navegador: abra o link, confira a faixa (texto, cor e logo) e o desconto no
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
- **Pedido mínimo** (hoje desligado; sua decisão de 20/12): se você ligar, o desconto automático do parceiro **não conta** para o mínimo. Exemplo:
  mínimo de R$ 100,00, cliente da RGBTech com R$ 100,00 em produtos paga R$ 90,00 e o site aceita. O **cupom digitado continua contando**: com um
  cupom de 15%, os mesmos R$ 100,00 viram R$ 85,00 e ficam abaixo do mínimo. O frete não entra nessa conta.
- Se você puser uma data em **Termina em**, a faixa mostra o que acabar primeiro: essa data ou a validade do clique.
- **Deu problema com o desconto do parceiro?** Pause o parceiro no painel: resolve na hora, sem mexer no servidor. Voltar a loja para uma versão
  de antes dos parceiros só com a equipe técnica: a loja sai do ar por alguns minutos e, depois da primeira venda marcada, o sistema não deixa
  apagar o histórico dela.
- O link é público: quem receber o link repassado também ganha o desconto. Se isso virar problema, pause o parceiro.
- O desconto fica no aparelho de quem clicou. Em outro celular ou navegador, a pessoa precisa clicar no link de novo.
