# Manual do dono da Infinity — primeiro rascunho

> [Índice da documentação](../README.md) › **Lançamento**

> **Rascunho (atualizado em 18/10/2026).** Escrito para quem não é de tecnologia: frases curtas, um assunto por vez, organizado por **tarefa**.
> Tudo o que está aqui já existe no site e no painel na versão atual do sistema.
> Os nomes do menu do painel estão na tabela "Onde fica cada coisa no painel", logo abaixo. Cada pessoa só vê os itens que o papel dela
> permite: se não achar um item, confira se o seu papel pode usá-lo (capítulo 8) e procure pelo **assunto**.
> Cada passo diz o que o **cliente** recebe e o que acontece com o **dinheiro**, com base nos avisos "o que acontece" que o painel mostra
> antes de cada ação sensível. **Os nomes em negrito são o nome da ação; o botão na tela pode ter um texto mais curto** (por exemplo, "Cancelar
> pedido") — procure pela ideia. Se o painel e este manual divergirem, **vale o painel** (e avise a coordenação).

## Como achar o que você procura
| Eu quero… | Vá para |
|---|---|
| ver o que fazer hoje | [1. O dia a dia](#1-o-dia-a-dia-pedido-novo-pago-ou-parado) |
| preparar e enviar um pedido, com a etiqueta feita à mão | [2. Enviar um pedido](#2-enviar-um-pedido-etiqueta-à-mão) |
| avisar o cliente que o pedido foi entregue | [2. Enviar um pedido](#2-enviar-um-pedido-etiqueta-à-mão), passo 6 |
| cancelar um pedido ou devolver o dinheiro | [3. Cancelar e estornar](#3-cancelar-e-estornar-devolver-o-dinheiro) |
| o cliente quer devolver ou desistiu da compra | [4. Devolução e arrependimento](#4-devolução-e-arrependimento-7-dias) |
| responder um pedido de orçamento | [5. Orçamentos](#5-orçamentos) |
| responder uma dúvida de cliente, ou falar com ele primeiro | [6. Atendimento](#6-atendimento-e-falar-com-o-cliente) |
| o cliente pediu nota fiscal | [7. Nota fiscal](#7-nota-fiscal-emitida-à-mão) |
| criar um usuário, trocar senha, proteger a conta | [8. Segurança e acessos](#8-segurança-e-acessos) |
| entrar no painel com o código do celular, ou entrei sem o celular | [8. Segurança e acessos](#8-segurança-e-acessos), partes 8.1 e 8.4 |
| receber e entender os alertas de segurança por e-mail | [8. Segurança e acessos](#8-segurança-e-acessos), parte 8.5 |
| suspeito que alguém invadiu o painel | [8. Segurança e acessos](#8-segurança-e-acessos), parte 8.6 (Emergência) |
| algo deu errado e não sei o que fazer | [9. Quando algo foge do normal](#9-quando-algo-foge-do-normal) |
| guardar a cópia de segurança da loja (backup) e testar se ela abre | [10. Backup fora do computador](#10-backup-fora-do-computador-cópia-de-segurança) |
| ver o faturamento, o lucro e saber de onde vêm os números | [11. Faturamento e lucro](#11-faturamento-e-lucro) |
| receber um e-mail a cada venda paga | [12. Aviso de venda por e-mail](#12-aviso-de-venda-por-e-mail) |
| ligar o botão "Entrar com o Google" (uma vez, no lançamento) | [13. Ligar o "Entrar com o Google"](#13-ligar-o-entrar-com-o-google-uma-vez) |

## Onde fica cada coisa no painel
O menu tem onze linhas. Ao abrir uma delas, as outras telas do mesmo assunto aparecem como **abas no alto**. Cada pessoa vê só o que o papel
dela permite. Para não precisar procurar, escreva o nome em **"Ir para uma tela…"**, no alto do menu (no celular, abra o menu primeiro): vale o
nome novo ou o antigo, como "cupom", "frete", "lucro" ou "pós-venda".

| Linha do menu | Abas no alto da tela |
|---|---|
| **Início** | Visão geral · Centro de atenção |
| **Pedidos** | Todos os pedidos · Despachar hoje · Cancelamentos e devoluções |
| **Orçamentos** | (uma tela só) |
| **Mensagens** | Conversas · Perguntas · Avaliações |
| **Produtos** | Produtos · Categorias e marcas · Preços · Custos |
| **Estoque** | (uma tela só) |
| **Promoções** | Campanhas · Cupons · Parceiros |
| **Clientes** | Lista de clientes · Privacidade (LGPD) |
| **Relatórios** | Faturamento e lucro · Por canal · Funil de compra · Comparar produtos · Buscas na loja · Insights |
| **Páginas do site** | Projetos · Pacotes de manutenção · Políticas |
| **Configurações** | Dados da empresa · Frete · Usuários e acessos · Integrações · Importar vendas do ML · Status da loja |
| **Embaixo no menu, onde aparecem o seu nome e o botão "Sair"** | **Segurança**: a segurança da sua própria conta (qualquer papel) |

## Antes de começar: a vida de um pedido
Um pedido passa por **cinco situações**. O site avisa o cliente por e-mail em cada uma — você não precisa escrever nada:

1. **Aguardando pagamento** — o cliente fechou o pedido. Os itens ficam separados por **30 minutos**. O cliente recebe "Pedido recebido".
   Perto do fim do prazo sai um lembrete (só se não houver cobrança em andamento).
2. **Pago** — o Mercado Pago confirmou. O cliente recebe "Pagamento aprovado". **Você não clica em nada** para isso. (Se o pagamento
   chegou mas **faltou estoque**, o pedido fica parado como exceção e esse e-mail só sai quando o estoque for alocado — veja o [capítulo 9](#9-quando-algo-foge-do-normal).)
3. **Em preparação** — você separa e embala. (Botão **"Marcar em preparação"**; o cliente não recebe e-mail, mas vê "Em preparação" na página do pedido.)
4. **Enviado** — você registra a transportadora e o código de rastreio e marca como enviado. O cliente recebe "Pedido enviado".
5. **Entregue** — você confirma a entrega. O cliente recebe "Pedido entregue". **A data que você confirma é a data que conta os 7 dias de
   arrependimento do cliente.**

Pagamento: a loja vende **só pelo Mercado Pago** (cartão ou Pix, na página do Mercado Pago). A Infinity nunca vê os dados do cartão.

## 1. O dia a dia: pedido novo, pago ou parado
- Abra **Pedidos** e a aba **Despachar hoje**: ela lista o que precisa de você e diz a **próxima ação** de cada pedido: *Separar e preparar*,
  *Registrar expedição*, *Postar e informar rastreio*, *Marcar como enviado* ou *Acompanhar entrega*.
- Abra o pedido (**Pedidos**): no topo há a **"Próxima ação"** em destaque, e o botão leva direto à parte da página certa.
- Se o topo disser **qualquer coisa que não seja uma das próximas ações acima**, **pare**: há dinheiro ou pedido em dúvida. Por exemplo:
  **"Resolver a exceção de pagamento"**, **"Verificar o pagamento no Mercado Pago"**, **"Conferir a cobrança retida no Mercado Pago"**,
  **"Resolver a disputa no Mercado Pago"**, **"Conferir o estorno sem resultado confirmado"**, **"Conferir o estorno antes de expedir"** ou
  **"Ver o pedido de cancelamento do cliente"**. Veja o [capítulo 9](#9-quando-algo-foge-do-normal). Nada é enviado nem estornado "por suposição".
  (Em **Despachar hoje**, um pedido com o prazo de despacho vencido aparece como **"Despachar — prazo vencido"**: é urgente, mas é uma próxima
  ação normal; no topo do pedido ele aparece como "Separar e preparar". E num pedido ainda não pago o topo diz **"Aguardar pagamento"**: isso é
  normal. Mas, se o bloco "Pagamento pelo Mercado Pago" disser **"Criação não confirmada"**, não cancele nem ofereça outro pagamento.)
- O **Centro de atenção** (aba de **Início**) junta sinais de **vendas e estoque** (estoque acabando, funil de compra, buscas, canais).
  Ele **não mostra pagamento**. Dinheiro em dúvida aparece: no **topo de cada pedido**; no **Status da loja**, no item **"Checkout Pro sem
  pendências"** (criação de pagamento não confirmada, cobrança retida e cobrança em disputa — inclusive uma cobrança retida que ainda não tem
  pedido); em **Pedidos**, no **aviso vermelho** de pagamento que exige ação (por exemplo, pago sem estoque); e no alerta por e-mail "atenção
  no dinheiro" (8.5). O **aviso amarelo** de Pedidos ("cobrança ou estorno sem resultado confirmado") **não acende para o Checkout Pro**, que é o
  que a loja usa: a "Criação não confirmada" do Checkout Pro só aparece no bloco do pedido, no Status da loja e no alerta por e-mail.

## 2. Enviar um pedido (etiqueta à mão)
No lançamento a **etiqueta é feita por você, fora do site** (no site do Melhor Envio ou dos Correios). O site guarda a transportadora e o
código de rastreio e avisa o cliente. Passo a passo, no pedido **pago**:

1. **Marcar em preparação.** Só mostra que você começou. O cliente não recebe e-mail; só vê "Em preparação" na página do pedido.
2. **Compre e imprima a etiqueta** no site do Melhor Envio ou dos Correios, embale e poste. (O site **não** compra etiqueta.)
3. **Salvar expedição:** informe a **transportadora**, o **serviço** (SEDEX, PAC…), o **código de rastreio** e o **custo real do envio**.
   Com o código, o cliente já vê a transportadora e o código na página do pedido. Se errou, salve de novo: o histórico guarda o anterior.
   **Escreva só o nome e o código, nada de recado.** Esses textos vão no e-mail "Pedido enviado", e texto solto vira isca de golpe. Por isso o
   painel **recusa** endereço de site, e-mail, telefone e sinais como `:`, `!`, `?` e `$` na transportadora e no serviço ("Use só o nome da
   transportadora ou do serviço…"). Ele **não reconhece toda frase solta**, então escreva só o nome. O código de rastreio tem de ter de 4 a 40
   caracteres: letras, números e separadores simples, como `-`, `.` e `/`.
   **Atenção — só salve o código de rastreio quando for postar.** Com o código salvo, o sistema entende que a mercadoria saiu: **estornar
   não devolve ao estoque** e **"Cancelar com estorno total" passa a ser recusado** (o caminho vira a devolução). Se o cliente desistir
   antes de você postar, não salve o código ainda.
4. **Marcar como enviado.** Só funciona com o pedido "Em preparação" e a expedição registrada. **O cliente recebe o e-mail "Pedido
   N enviado: está a caminho"**. Ele diz por quem o pedido foi enviado (transportadora e serviço), mostra o **código de rastreio**,
   explica o que é esse código e onde usá-lo (no site ou no aplicativo da transportadora; para os Correios, cita o endereço
   rastreamento.correios.com.br como texto, não como link), avisa que o código pode levar algumas horas para aparecer no rastreamento e
   repete o prazo de entrega que o cliente viu na compra, quando existe. Se você ainda não salvou o código, o e-mail diz que ele ainda
   não foi informado e que vai aparecer na página do pedido. Nas expedições salvas antes da regra do passo 3, um texto que o e-mail não aceita
   fica de fora (e um código inválido aparece como "ainda não informado").
   **O e-mail sai uma vez só:** se você corrigir o código ou a transportadora **depois** de marcar como enviado, o e-mail **não é reenviado**
   — avise o cliente por **Mensagens → Conversas**.
   **Não tem volta**: pedido enviado não "desenvia"; se o cliente desistir, o caminho é a [devolução](#4-devolução-e-arrependimento-7-dias).
   (Na prática, "enviado" começa quando você salva a expedição **com o código de rastreio** — veja o passo 3.)
5. **Acompanhar:** o botão **"Atualizar rastreio"** consulta a transportadora (só quando há rastreio automático configurado; no começo, o
   acompanhamento é pelo site da transportadora com o código).
6. **Confirmar entrega (manual).** Quando o cliente receber, confirme. **O cliente recebe "Pedido entregue"** e a data de hoje passa a ser a
   data de entrega (é dela que contam os **7 dias de arrependimento**). Hoje a entrega **sempre** é confirmação sua: o site não marca
   entregue sozinho pelo rastreio.

## 2.1 Retirada expressa por aplicativo (Uber, 99, motoboy)

Fica **desligada** até você ligar em **Frete → Retirada expressa por aplicativo** (o painel pede o código do aplicativo). Para ligar, o endereço de retirada (seção 1 da mesma tela) e o segredo do servidor precisam existir: a tela avisa se faltar algum. Num dia em que não estiver na loja, é só desligar. Em feriado, coloque a data em "Dias fechados": o cliente é avisado de que só retira no próximo dia aberto. Em "Região", fica o bairro que o cliente vê antes de pagar (Jabaquara), para estimar a corrida; o endereço completo só aparece depois do pagamento aprovado.

**Segredo do código (quem cuida do servidor):** gere uma vez com `openssl rand -base64 48` e coloque em `PICKUP_CODE_SECRET`, junto dos outros segredos do servidor (nunca no painel). **Não troque com retirada paga esperando:** todos os códigos em aberto mudam, sem aviso ao cliente. A tela de Frete e a prontidão avisam quando há retirada esperando.

Quando chegar uma venda assim:

1. Chega o e-mail "⚡ Retirada expressa nº N", dizendo a partir de que horas o motorista pode chegar. Em **Pedidos**, a faixa "retiradas expressas esperando" leva direto a elas.
2. Abra o pedido. No topo está **Entrega ao motorista**. Separe os itens e clique em **Separei os itens**.
3. O cliente pode mandar pelo WhatsApp o link de acompanhamento da corrida.
4. O motorista chega e fala o **número do pedido e o código**. Digite o código em **Conferir código e entregar**. Só entregue a peça se aparecer que deu certo. Você nunca vê o código no painel: é de propósito.

Se algo não bater:

- **Código errado:** não entregue. Peça para o motorista confirmar com o cliente. Com 5 erros o pedido bloqueia.
- **Sem código, ou bloqueado:** não entregue. Fale com o cliente pelo botão do WhatsApp. Se ele confirmar, use **Gerar código novo** (pede o código do aplicativo): o cliente vê o novo na página do pedido. Nunca dite nem peça código por mensagem.
- **Botão sumiu, com um aviso vermelho** (estorno, disputa, cancelamento pedido): não entregue. Resolva o que o aviso diz.
- **Pedido acima de R$ 1.500:** confirme com o cliente pelo WhatsApp e marque a caixa antes de conferir o código.
- **Ninguém veio buscar:** nada é cancelado sozinho. Fale com o cliente e decida pelo caminho normal de cancelamento.

Depois de entregue, os 7 dias de arrependimento contam a partir da retirada. Entrega ao motorista não se desfaz: se o cliente desistir, o caminho é a devolução.

## 3. Cancelar e estornar (devolver o dinheiro)
**Pedido ainda NÃO pago** → **"Cancelar pedido"** (botão do pedido). O cliente recebe "Pedido cancelado"; os itens voltam para a venda; nada foi
cobrado. Quem cancela é o administrador ou o atendimento (o financeiro não). O painel **recusa** cancelar enquanto a criação do pagamento no
Mercado Pago não estiver confirmada (o bloco do pedido diz **"Criação não confirmada"**): use **"Verificar no Mercado Pago"** (no bloco "Pagamento pelo Mercado Pago" do pedido) e
tente de novo. Se continuar sem confirmação, o pedido não pode ser cancelado: ele fica parado e visível, a reserva dos itens vence no prazo
normal e, se o cliente quiser comprar, ele faz um pedido novo. Se havia um link de pagamento aberto, o site pede o fim dele — mas **sem garantia de que o link pare**: se o cliente pagar
depois, o dinheiro aparece no pedido como **pendência** (guardado, não perdido) e você resolve. O pedido cancelado **não volta**.

**Pedido JÁ pago** — hoje **todo estorno é feito no painel do Mercado Pago**, não por um botão do site (regra A-10: a loja só vende pelo
Checkout Pro, e o servidor recusa estornar por ele). Por isso, **o estorno não gera alerta da loja** e **quem tem o login do Mercado Pago
consegue estornar**: não compartilhe esse login, ative os avisos do próprio Mercado Pago e **confira os estornos lá toda semana**. Passo a passo:
1. No pedido, no bloco **"Pagamento pelo Mercado Pago (Checkout Pro)"**, copie a **ref `INFS-…`** e o **número da "Cobrança"**. No painel do
   **Mercado Pago**, ache o pagamento **por essa referência ou pelo número da cobrança** — valor, data e e-mail ajudam, mas dois pedidos do
   mesmo valor no mesmo dia se confundem, e o estorno concluído não volta. Faça o **estorno** (total ou parcial).
2. A Infinity **atualiza sozinha**. Se demorar, no pedido toque em **"Verificar no Mercado Pago"** (no mesmo bloco) até aparecer, na parte
   **Pagamento** do pedido, a linha **"Estorno de R$ … feito no Mercado Pago"** com a situação **concluído** ao lado (se disser em processamento,
   recusado ou cancelado, o dinheiro **ainda não voltou**) e, sendo o estorno total, o pedido ficar **Estornado**. **Antes de estornar de novo,
   veja os estornos no próprio Mercado Pago**: a Infinity pode estar só atrasada.
3. **Cancelamento aprovado em Cancelamentos e devoluções:** a solicitação **não conclui sozinha** nesse caminho. O pedido continua "Pago" até o estorno
   aparecer; **só conclua a solicitação depois de o pedido aparecer como Estornado**. Concluir antes encerra a retenção da expedição: o topo
   do pedido volta a dizer "Separar e preparar" e o pacote pode sair com o dinheiro já devolvido. Enquanto o pedido não estiver Estornado,
   **não prepare nem poste**.
4. **O site não manda e-mail de estorno nesse caminho** (a tela do pedido não avisa isso). **Sempre avise o cliente você mesmo, por
   Mensagens → Conversas.** O prazo para o valor aparecer na fatura ou no extrato **depende do banco dele** — não prometa data.
- **Estorno concluído não se desfaz.** Confira o valor e o pedido antes.
- Resultado desconhecido **nunca** vira "falhou" nem "estornado": o valor fica reservado até a confirmação. Se o painel mostrar um estorno
  sem resultado confirmado e oferecer **"Registrar análise"**, confira no Mercado Pago (data, hora, origem) e registre. Isso só aparece em
  estorno pedido pela Infinity, o que hoje não acontece.
- Pedido **já enviado** (marcado como Enviado, ou com o **código de rastreio salvo** na expedição): estornar devolve o dinheiro mas **não
  devolve a mercadoria ao estoque**, e "Cancelar com estorno total" não é oferecido (a tela diz que a mercadoria já saiu) — a mercadoria volta
  pela devolução. Por isso só salve o código quando for postar.
- Os e-mails "Pedido estornado" e de reembolso só saem quando o estorno é **pedido pelo site**, o que hoje não acontece (riscos R-117 e
  R-118 descrevem os casos de e-mail repetido ou que não sai). No Checkout Pro, **não sai e-mail de estorno**: avise o cliente você mesmo.
- Quem pode estornar: **quem tem o login do painel do Mercado Pago**. A Infinity só mostra esse estorno **depois** (na linha "Estorno de R$ …
  feito no Mercado Pago" do pedido), **não sabe quem o fez** e **não manda alerta**. No painel da Infinity, o atendimento **não** mexe em dinheiro.

## 4. Devolução e arrependimento (7 dias)
O cliente pode pedir **cancelamento** ou **devolução** pelo site, **com ou sem conta** (é lei). Os pedidos caem em **Pedidos → Cancelamentos e devoluções**. Nada é
cancelado, estornado ou devolvido sozinho: **uma pessoa analisa** e cada efeito é uma ação sua.

**Arrependimento (CDC art. 49):** o cliente pode desistir em até **7 dias** do recebimento. O painel marca esses pedidos com um selo.
- **Cancelamento antes de postar:** o selo diz "estornar logo". **Devolução:** "estornar quando o produto voltar" (decisão sua de 11/10;
  a **pergunta ao Sebrae sobre o momento certo do estorno segue aberta** — Decreto 7.962, art. 5º, § 3º — então confirme antes de abrir ao público).
- **Frete de volta:** é da loja. O valor devolvido é **integral, inclusive o frete pago na compra**.
- **Desistir com o pedido a caminho:** o cliente usa **"Desistir da compra"** e a página mostra **"Como fazer a devolução"**.

Passo a passo de uma devolução:
1. **Marcar em análise** (ou direto **Aprovar solicitação** / **Não aprovar**). O cliente recebe o e-mail de cada decisão.
2. **Autorizar devolução** (escolha os itens). O cliente recebe "devolução autorizada" e vê as instruções na página do pedido.
3. No lançamento, use **Registrar envio** (o bloco se chama "Registrar envio manual"), com o **código de postagem pago pela loja** (uma autorização de logística
   reversa ou uma etiqueta comprada na conta da loja, que você manda ao cliente). **Nunca peça que o cliente pague a postagem.** Se ele
   pagar mesmo assim, o ressarcimento é **fora do sistema** — fale com a coordenação (o estorno do pedido não inclui esse valor). O botão
   **"Gerar etiqueta de devolução"** só passa a funcionar quando houver etiqueta reversa por um provedor real; hoje não há.
4. **Registrar recebimento** (quantidade real de cada item). Não repõe estoque nem reembolsa ainda.
5. **Registrar inspeção.** A inspeção tem três saídas: voltar ao estoque vendável, quarentena (não vendável) ou danificado. Na quarentena, depois,
   use **Liberar da quarentena para venda** (se o item serve) ou **Descartar da quarentena (não vendável)**.
6. **Reembolse pelo painel do Mercado Pago** (como no capítulo 3, achando o pagamento pela **ref `INFS-…`** ou pelo número da cobrança — o
   pedido pago pelo Checkout Pro **não tem botão de estorno** no site): estorne o valor **integral, inclusive o frete pago na compra**, e não só
   o valor dos itens. A Infinity atualiza sozinha; se demorar, toque em **"Verificar no Mercado Pago"** no pedido. **Antes de estornar de novo,
   veja os estornos no próprio Mercado Pago.** O risco aqui é **esquecer o frete** (R-107): confira o valor antes de confirmar. O site **não manda
   e-mail** desse estorno: avise o cliente por **Mensagens → Conversas**.

## 5. Orçamentos
O cliente pede um orçamento pelo site e ele cai em **Orçamentos**.
1. **Começar análise.** Monte os **itens e condições**: preço de cada item, **frete definido** (obrigatório para enviar) e **validade**.
2. **Marcar como enviado ao cliente** (é o botão que manda o orçamento). Ele recebe um e-mail com o link (sem valores) e vê os valores no site, com **código enviado ao e-mail
   dele**. Pode **aprovar** ou **recusar** até a validade. **Nada é cobrado ao aprovar.**
3. Se o cliente aprovou, **os valores ficam travados**. Para mudar, **reabra** o orçamento: o cliente precisa aprovar de novo.
4. **Converter em pedido.** Cria o pedido "aguardando pagamento" com os valores aprovados e reserva o estoque; o cliente recebe
   "Pedido recebido" e paga pela página do pedido.
- **Avisar pelo WhatsApp:** botão com a mensagem pronta (o e-mail do cliente aparece **mascarado** na mensagem; confira se o endereço está certo).
- Orçamento vencido: marque como **expirado**; recusado: **recusar**.

## 6. Atendimento e "Falar com o cliente"
- **Mensagens → Conversas** lista as conversas com os clientes. **Responder ao cliente** manda um aviso por e-mail (**sem o texto da resposta**: o cliente lê na conta;
  se ele ainda não abriu a conversa desde o aviso anterior, o sistema não manda outro e-mail).
  **Marcar atendimento como resolvido** fecha; se o cliente responder, **reabre**. Não existe prazo de resposta prometido no site.
- **Falar com o cliente:** aqui **você** começa a conversa. O botão **Falar com o cliente** fica dentro de um **pedido**, de um **orçamento**
  ou de uma **solicitação de pós-venda** (cancelamento ou devolução). A conversa da solicitação cobre também a devolução e o estorno dela:
  não existe uma segunda conversa só para a devolução. É só texto: ela **não muda** pedido, orçamento, pagamento, estorno, devolução nem
  estoque (cada um continua sendo uma ação sua, na tela dele), e não pede o código do celular.
  - **Antes da primeira mensagem, confira o e-mail.** A tela mostra "O aviso vai para …": confirme com o cliente que esse é o e-mail dele.
    Quem não pode ver dados de clientes vê o e-mail com parte escondida. **Não escreva dado sensível** na mensagem.
  - **O que o cliente recebe:** um e-mail **sem o texto** da mensagem ("A equipe da Infinity enviou uma mensagem sobre o seu pedido nº N.
    Toque para ver a mensagem e responder."; nas outras telas ele fala do orçamento ou da solicitação). O texto ele lê no site, e **o link
    nunca abre a conversa sozinho**: com conta, ele precisa entrar na conta (**Minha conta → Atendimento**); sem conta, cai em "Meus pedidos"
    (ou na consulta do orçamento) e digita o código que a loja manda para o e-mail dele. Na página do pedido ou do orçamento aparece o bloco
    **"Conversa com a loja"**, onde ele responde. Nessas páginas há um aviso fixo: a Infinity nunca pede senha, código de acesso ou pagamento
    por ali (pagamento, só no checkout do site).
  - **Nem toda mensagem manda e-mail.** Sai e-mail na primeira mensagem, quando o cliente respondeu desde o último aviso, e quando ele
    não viu nem respondeu e já passaram **12 horas** do último aviso. Mensagens em sequência, ou escritas depois de o cliente já ter
    aberto a conversa ou a página do pedido ou do orçamento, só aparecem na conversa. A tela mostra "Último aviso por e-mail: …" e, se o aviso falhar, diz o que aconteceu
    (o sistema tenta de novo sozinho; se não der, "reenvie pelo Atendimento" — a tela agora se chama **Conversas**).
  - **Onde acompanhar:** em **Conversas**, na aba **Iniciados pela loja** (dá para filtrar por pedidos, orçamentos ou cancelamentos e devoluções). Quando o
    cliente responde, a conversa volta para **Precisa responder**.
  - **Limites por dia (24 horas), contra uso indevido:** 30 conversas novas por pessoa, 100 conversas novas da loja e 20 mensagens da
    equipe em cada conversa. Passou do limite, a tela recusa e explica.
  - **Estorno na conversa:** o estorno volta **pelo mesmo meio de pagamento da compra**. **Nunca peça nem aceite** chave Pix, conta bancária,
    CPF para depósito, nem "taxa" ou depósito "para liberar o estorno". Faça o estorno à mão só para o **próprio pagador**, nunca para uma
    chave ou conta informada na conversa (o sistema não confere isso por você). O aviso fixo das páginas do cliente e o e-mail da conversa de
    uma solicitação de pós-venda dizem a mesma coisa.
- **Nunca peça** senha, código de acesso ou dado de cartão ao cliente — nem por e-mail, nem por WhatsApp.

## 7. Nota fiscal emitida à mão
Decisão sua (15/10): **a nota é emitida à mão, quando o cliente pede e sempre para comprador com CNPJ.** É uma decisão **sua, ainda sem
confirmação do Sebrae ou do seu contador** — vale confirmar antes de abrir ao público. O cliente pede pelo WhatsApp ou pela página de
Atendimento (**depois de configurados** o WhatsApp e o e-mail da loja em "Dados da empresa"; antes disso só há a página), informando o número do pedido. Antes de abrir a loja ao público é preciso **declarar essa decisão** com o comando abaixo (a data e o nome de
quem responde pela emissão — quem cuida do servidor faz isso); a tela **Status da loja** mostra o item como "Pronto" quando a declaração existe
e como "Falta configurar" quando falta — veja [`NF_EMITIDA_A_MAO.md`](NF_EMITIDA_A_MAO.md). A nota **automática** fica para depois do lançamento.
Acompanhe você mesmo o **limite de faturamento do MEI**. "Pronto" quer dizer **declarado**, não "fiscal resolvido": você continua
emitindo a nota à mão quando o cliente pede e **sempre** para quem compra com CNPJ (o CPF/CNPJ aparece no detalhe do pedido, em
"Documento"), e acompanhando o limite do MEI.

**Declarar (uma vez, com o técnico no terminal do servidor).** O técnico roda `pnpm ops:fiscal-declare --por "<seu nome>"`. A tela
mostra a decisão, avisa que **isto libera a trava fiscal do lançamento**, e **você confere e digita DECLARO**. Isso fica
**registrado** no sistema (data, nome e de onde veio), e o comando mostra duas linhas que o técnico põe na configuração do servidor.
Só mudar a configuração não basta: sem o registro, o item continua em "Falta configurar".

**O que isso protege, e o que não protege.** O comando só aceita a confirmação digitada num terminal; um teste sem terminal fica
marcado como "ensaio" e não vale. Mesmo assim, **quem tem acesso ao servidor ou ao banco consegue contornar** (simulando um terminal
ou escrevendo direto no banco). Por isso cada declaração e cada revogação aparecem no relatório de segurança
(`pnpm ops:security-audit`), com a máquina e se havia terminal. Peça ao técnico para conferir. **Quando se usa o comando**, cada declaração e cada
revogação mandam um e-mail de alerta para você ("Alerta de segurança: a nota fiscal à mão foi declarada" ou "revogada"), logo depois do registro, para
os **dois** e-mails (o de alertas e o de avisos de venda). Se um deles chegar e **não foi você nem alguém de confiança**, a trava fiscal foi
mexida sem a sua decisão: confira quem tem acesso ao servidor e revogue. (O e-mail diz que a trava só passa a "Pronto" depois de as duas linhas irem para a
configuração do servidor e o app reiniciar: até lá o Status da loja não muda.) **O e-mail não cobre tudo:** uma declaração gravada **sem passar pelo comando**
(direto no banco) **não manda e-mail**, e um comando **interrompido** no meio do envio **pode não mandar** (ou pode ter mandado); esses casos só aparecem no
relatório de segurança, como "aviso ao dono: NÃO REGISTRADO" (por isso o técnico precisa conferir o relatório, e **quem confere não deve ser só quem declarou**:
`pnpm ops:security-audit --acao fiscal.manual_invoice.declared --desde <data da última conferência>`, e o mesmo com `fiscal.manual_invoice.revoked`). O aviso vai
para os **dois** e-mails (alertas e avisos de venda) e é uma tentativa só, no momento do comando, com até 20 segundos de espera; "enviado" quer dizer que o provedor
aceitou: **confira também a caixa de spam**. Se a tela do comando disser que o aviso **não saiu** ou que **não foi possível confirmar**, **o técnico avisa você por
outro canal**; o fato fica no relatório de segurança.

**Voltar a travar.** Se a empresa deixar de ser MEI, o faturamento chegar perto do limite, o Sebrae ou o contador disserem o
contrário, ou a emissão à mão não estiver dando conta: o técnico roda `pnpm ops:fiscal-declare --revogar --por "<seu nome>"`, você
digita **REVOGAR**, e o item volta a "Falta configurar" na hora. Se a loja for restaurada de um backup antigo, revogue de novo se a
decisão tiver mudado.

## 8. Segurança e acessos

### 8.1 Entrar no painel: senha e código do celular
- Para entrar no painel, além do e-mail e da senha, a pessoa digita um **código de 6 dígitos** do aplicativo autenticador do celular
  (Google Authenticator ou Microsoft Authenticator, gratuitos). O código muda a cada 30 segundos.
- **Vale para quem pode fazer uma ação crítica** (dinheiro, preço, orçamento, frete, dados da empresa, acessos): hoje, os quatro papéis.
  Quem ainda não ativou entra, mas só vê a tela de ativação: não faz mais nada no painel até ativar.
- **Primeiro acesso (de uma pessoa nova ou de quem ainda não ativou):** (1) entra com a senha provisória, define a senha dela e entra de novo
  com a senha nova; (2) o painel abre sozinho a tela **Ativar a verificação em duas etapas**; (3) instala o aplicativo, toca em "+" e escaneia o
  QR code (se a câmera não ler, toque em "Não consegue escanear? Digite a chave"); (4) digita o código de 6 dígitos e confirma; (5) aparecem
  **10 códigos de recuperação, uma única vez**:
  copie ou baixe, guarde num lugar seguro (papel numa gaveta ou gerenciador de senhas, nunca num print solto no celular) e marque "Guardei os
  10 códigos…" para continuar. Eles não aparecem de novo.
- **O painel fecha sozinho** depois de **30 minutos sem uso** ou **8 horas** desde a entrada. É só entrar de novo.
- Em **Segurança** (embaixo no menu) você vê se a verificação está ativa, quantos códigos de recuperação ainda não foram usados e as
  **sessões abertas** da sua conta (cada aparelho em que o painel está aberto: aparelho, hora da entrada e último uso). Essa tela mostra só as
  sessões da **sua** conta; para a equipe, veja o **Último acesso** de cada pessoa em **Usuários e acessos**.
  **Não reconhece um aparelho na sua conta?** Isso quer dizer que alguém passou pela senha **e** pelo código. Use **Encerrar** (ou **Encerrar
  todas as outras**), troque a senha, gere **novos códigos de recuperação**, use também **Trocar de celular** (o segredo do aplicativo pode ter
  sido copiado) e siga a Emergência (8.6): trocar só a senha não basta.

### 8.2 Ações que pedem o código de novo
- As ações **críticas** pedem o código de 6 dígitos mais uma vez, num campo do próprio formulário ("Código do aplicativo autenticador").
  Depois que você confirma, vale por **5 minutos**: várias ações seguidas não pedem de novo. Quando a ação pede o código, o aviso "o que
  acontece" dela traz a linha **Confirmação**; sem essa linha, ela não pede.
- **Pedem o código:**
  - **dinheiro:** estornar um pagamento, reembolsar uma devolução, confirmar um estorno manual e cancelar com estorno total. **Hoje essas quatro
    não aparecem** no painel, porque o estorno é feito no Mercado Pago (capítulo 3); ficam prontas para o caso de o estorno voltar a ser pelo site;
  - **preço:** alterar preço, preço promocional, de atacado e preço ativo, faixas por quantidade, publicar, alterar e reativar uma promoção,
    mudar a composição de um kit, mudar a categoria de um produto e alterar uma categoria (em Categorias e marcas);
  - **orçamento:** enviar ao cliente, converter em pedido e mudar itens ou condições de um orçamento já enviado;
  - **frete:** origem e retirada, faixas da tabela e frete grátis;
  - **loja:** dados da empresa (inclui o WhatsApp e o e-mail de contato), políticas, o e-mail dos alertas de segurança e os avisos por e-mail
    para a loja (capítulo 12);
  - **clientes:** liberar os códigos de um e-mail.
- A **entrada com o código** já conta como confirmação por 5 minutos. As ações de **acesso** são a exceção: pedem o código **toda vez**,
  mesmo que você tenha confirmado há pouco, e o código que acabou de usar para entrar é recusado ("Este código já foi usado"): espere o
  próximo (30 segundos). São elas: criar usuário, gerar nova senha, alterar papéis, desativar ou reativar, redefinir a verificação de outra
  pessoa, trocar de celular, gerar novos códigos de recuperação e **encerrar todas as sessões**.
- **Errou o código?** No 5º erro seguido, a sua sessão é encerrada e você entra de novo. Quem ainda não ativou a verificação nem chega a essas
  telas: o painel leva direto à ativação (8.1).

### 8.3 Usuários, senha e contatos da empresa
- **Usuários e acessos** (em **Configurações**): criar usuário do painel, **Gerar nova senha** (provisória), alterar o papel (cada papel —
  administrador, financeiro, estoque, atendimento — pode só o que lhe cabe; por exemplo, o atendimento **não** mexe em dinheiro),
  **desativar** e reativar. Dê a cada pessoa **só o papel de que ela precisa**. A lista mostra quem já tem a verificação em duas etapas
  ("2 etapas ativa"). Trocar a senha, gerar senha provisória e desativar uma pessoa encerram as sessões abertas dela. **Tirar um papel não
  encerra a sessão**: a pessoa continua logada, só com menos permissões.
- **O que cada papel pode.** Vale esta tabela: a descrição que aparece na tela **Novo usuário** está errada em dois pontos (diz "leitura" para o
  Financeiro e "estornos" para o Atendimento) e deve ser corrigida.

  | Papel | Pode | Não pode |
  |---|---|---|
  | **Administrador** | tudo, inclusive usuários e dados da empresa | — |
  | **Financeiro** | ver faturamento, lucro e pedidos; ver e **mudar custos**; acompanhar o Centro de atenção; estornar, quando o estorno for pelo site | mexer em produtos, preços, estoque, andamento dos pedidos ou usuários |
  | **Estoque e catálogo** | produtos, preços, promoções, fotos e movimentação de estoque; ver custos | mexer em dinheiro, andamento dos pedidos, orçamentos ou usuários |
  | **Atendimento** | clientes, andamento dos pedidos (preparar, enviar, entregar e cancelar pedido não pago), orçamentos, conversas e as decisões de Cancelamentos e devoluções — inclusive "Marcar cancelamento como concluído", que **libera a expedição** (capítulo 3) | mexer em dinheiro (estornos), produtos, preços, estoque (exceto "Alocar estoque agora" num pedido pago sem estoque) ou usuários |
- **Trocar a própria senha:** use uma senha que você não usa em nenhum outro lugar. A tela **Trocar senha** não tem item no menu: o endereço
  é `/admin/trocar-senha`, no mesmo site do painel.
- **Dados da empresa:** o **WhatsApp e o e-mail de contato** que você cadastra aparecem na loja, na nota fiscal sob pedido e no **rodapé dos
  e-mails ao cliente**: pedido recebido, pagamento aprovado, enviado e entregue, lembrete de pagamento, orçamento, solicitação de pós-venda e
  devolução e atendimento. **Não aparecem** nos e-mails de **pedido estornado, pedido cancelado e reembolso**, nem nos de código de acesso e de
  segurança da conta, nem nas mensagens de "Falar com o cliente", nem nos alertas que chegam para você: assim, se alguém trocar o número, ele
  não vai parar nos e-mails que falam de dinheiro devolvido. **Confira o número antes de salvar** — é por ele que o cliente fala com você, e
  quem trocasse esse número desviaria o cliente. Salvar os dados da empresa pede o código do celular (8.2) e gera um alerta por e-mail para
  você (8.5).
- **Fora do site, ligue a verificação em dois passos** no GitHub, no seu e-mail, no Mercado Pago, no domínio e na hospedagem: quem pegar
  essas contas pega a loja.

### 8.4 Perdeu o celular do código?
1. **Só o celular sumiu, e você ainda tem os códigos de recuperação.** Entre com e-mail e senha. Na tela do código, toque em **Usar um código de
   recuperação** e digite um dos 10 códigos (cada um vale uma vez). Depois vá em **Segurança → Trocar de celular** e confirme com **outro**
   código de recuperação **e a sua senha**. Escaneie o QR code no celular novo, digite o código que ele mostrar e guarde os **10 códigos
   novos** (os antigos deixam de valer). Em Segurança também dá para **Gerar novos códigos** — a tela avisa quando restam 3 ou menos.
   **Atenção:** esse caminho gasta **dois** códigos de recuperação (um para entrar, outro para trocar de celular); o QR code vale **15
   minutos** e recomeçar gasta outro código. Com **só um** código sobrando, não dá: use o passo 2.
2. **Sem o celular e sem os códigos.** Peça a **outro administrador**: em **Usuários e acessos**, na pessoa, **Gerenciar acesso → Redefinir
   2 etapas**. As sessões dela são encerradas e ela ativa a verificação de novo no próximo acesso. Ninguém redefine a própria verificação por
   essa tela. **Antes de redefinir, confirme que é a pessoa** (ligação ou pessoalmente, por um canal que você já conhecia): é o golpe do "perdi
   o celular" — quem roubou a senha pede a redefinição para cadastrar o celular dele. A redefinição **não troca a senha**; na menor dúvida,
   gere uma **nova senha** provisória **antes** de redefinir e entregue em mãos.
3. **Você é o único administrador** e perdeu o celular e os códigos: quem cuida do servidor roda lá `pnpm ops:admin-reset-2fa <seu e-mail> "<quem
   faz — motivo>"`, seguindo o passo a passo do plano (`PLANO_DE_EMERGENCIA.md`, §3.0: os comandos rodam num contêiner novo no servidor).
   Ele deve rodar num terminal interativo: o comando mostra uma senha provisória **uma única vez**, na tela; você entra com ela, define a senha
   e ativa a verificação de novo. Fica registrado na auditoria (o histórico de quem fez o quê no painel).
- **Errou muitas vezes o código do aplicativo?** A cada 5 erros seguidos ele fica bloqueado por 15 minutos (30, 60… a cada novo bloco, até 24
  horas). O **código de recuperação certo continua entrando**. Isso também gera um alerta por e-mail para você, porque pode ser sinal de que
  alguém descobriu a sua senha.

### 8.5 Alertas de segurança por e-mail
A loja manda um e-mail curto para você quando algo pede atenção. Nada de senha, código ou dado completo de cliente vai nele.
- **Para onde vão:** em **Dados da empresa**, na seção **Alertas de segurança por e-mail**, preencha **E-mail para alertas de segurança**. Use um
  e-mail que só você lê com atenção. A seção mostra **Ligado** ou **Sem e-mail — nenhum alerta sai**. Salvar esse campo pede o código do celular.
  Se você trocar o e-mail, o aviso da troca vai também ao endereço que valia antes. A tela não deixa esvaziar o **único** endereço de destino.
  Enquanto não houver nenhum, a tela **Status da loja** mostra o item "Alertas de segurança por e-mail ao dono" como **Falta configurar** (em
  produção) ou **Atenção** (fora dela).
- **Campo vazio:** se o campo ficar vazio (ou inválido), os alertas vão para o **E-mail para avisos de venda**
  ([capítulo 12](#12-aviso-de-venda-por-e-mail)). Por isso a tela só deixa esvaziar um dos dois se o outro estiver preenchido.
- **O que avisa:**
  - **login errado** no painel: 5 erros na mesma conta, ou 10 erros no total, em até 15 minutos; ou o bloqueio por excesso de tentativas;
  - **aparelho novo:** uma entrada num navegador que a conta ainda não tinha usado;
  - **estorno alto** (a partir de R$ 1.000,00) ou **3 estornos em 1 hora** — mas **só quando o estorno é pedido pelo painel da Infinity**. Hoje
    todo estorno é feito no Mercado Pago (capítulo 3), então **este alerta não dispara**;
  - **dinheiro em dúvida:** valor de pagamento que não bate, cobrança sem pedido pago, cobrança retida ou em disputa, estorno que precisa de
    conferência. O e-mail chega como **"Alerta de segurança: atenção no dinheiro (pagamento ou webhook)"**. No alto vem a **contagem por motivo**
    (de todas as ocorrências), e abaixo uma linha **por pedido** ("Pedido #1042: valor do pagamento diferente do esperado"). O botão
    **"Abrir o pedido #N"** leva ao pedido mais recente da lista; confira o pagamento **em cada pedido citado, antes de preparar ou enviar** (os
    outros estão em **Pedidos**). Duas outras frases significam coisas diferentes: **"Sem pedido ligado"** é uma cobrança que não tem pedido (ela
    aparece no **Status da loja**), e **"Pedido não identificado — procure em Pedidos"** quer dizer que o sistema não conseguiu achar o pedido
    naquela hora: **não** é "sem pedido", procure em **Pedidos**. Quando nenhum pedido foi achado, o botão é **"Abrir Pedidos"**. O botão só abre
    o site da loja e **sempre pede o seu login**: desconfie de qualquer e-mail parecido que leve para outro endereço;
  - **usuários:** criar, ativar, desativar, mudar papel ou gerar senha provisória para outra pessoa;
  - **dados da empresa:** nome, razão social, CNPJ, WhatsApp, e-mail, endereço, o e-mail dos alertas e o e-mail dos avisos de venda — além do
    endereço de retirada e do CEP de origem, que se mudam em **Frete**;
  - **verificação em duas etapas:** código errado várias vezes, código de recuperação usado, verificação ativada, trocada ou redefinida, novos
    códigos, "Encerrar todas as sessões do painel" e sessão derrubada por código errado.
- **Quanto chega:** no máximo **um e-mail por tipo** a cada 5 a 30 minutos. Se houver muitos eventos, o e-mail seguinte soma tudo desde o
  anterior ("Foram N ocorrências desde…") e, nos avisos de aparelho novo, usuários, dados da empresa e verificação em duas etapas, lista os 10
  mais recentes.
- **O que o e-mail mostra:** o tipo, quantos, quando (horário de Brasília), de onde (nos avisos de login errado, de aparelho novo e de verificação
  em duas etapas: o IP, o "endereço" do aparelho na internet, com o final escondido), quem (o nome da pessoa da equipe; no login errado, o e-mail da conta com
  parte escondida) e, nas mudanças da empresa, o valor
  antigo e o novo: WhatsApp, e-mails e endereços **com parte escondida**; nome, razão social e CNPJ inteiros, porque são públicos. Se a parte
  visível do antigo e do novo for igual, a linha começa com "MUDOU" e manda conferir no painel. Traz um botão para a tela certa do painel.
  **Não traz** senha, código nem os contatos da empresa no rodapé.
- **Cuidado com golpe:** um alerta de verdade nunca pede senha nem código. Na dúvida, não clique no botão do e-mail: abra o painel digitando
  você mesmo o endereço.
- **O que o alerta NÃO cobre.** Estas mudanças só aparecem se você olhar (ou no `ops:security-audit` do técnico, 8.6):
  - **estorno feito no painel do Mercado Pago** — hoje, todos eles: ative os avisos do próprio Mercado Pago e confira os estornos lá toda semana
    (este não aparece nem no `ops:security-audit`: só no Mercado Pago e na linha "Estorno de R$ … feito no Mercado Pago" do pedido);
  - **preço, promoção (inclusive um desconto enorme), composição de kit, faixas de preço, tabela de frete e frete grátis**;
  - **políticas** (privacidade, trocas, envio, garantia) — onde alguém poderia colocar uma chave Pix ou um link de golpe;
  - **orçamentos** (enviar, converter, mudar valores), as mensagens do **"Falar com o cliente"** e **"Liberar códigos de um e-mail"**;
  - um ataque bem devagar, abaixo dos limites.

  Depois de qualquer alerta de acesso suspeito, confira também Preços, Promoções, Frete e Políticas.
- **Se o "worker" parar.** Os alertas saem por um programa que roda em segundo plano (o "worker"). Se ele parar, os avisos **atrasam**, e se
  ficar parado por **mais de 2 horas, o que aconteceu antes disso nunca vira e-mail** (a varredura só olha as últimas 2 horas). O painel não
  mostra que o worker parou: quem cuida do servidor confere se ele está rodando.

### 8.6 Emergência: suspeita de invasão
**Sinais:** entrada de aparelho novo que ninguém da equipe reconhece; código errado várias vezes; código de recuperação usado ou verificação
redefinida sem ninguém ter pedido; WhatsApp, e-mail, endereço, política, preço, frete ou promoção mudados sem ninguém ter mudado; estorno que
ninguém fez; suspeita de que uma senha, o servidor ou um backup vazou; cliente avisando de mensagem estranha "da Infinity".

**Regra de ouro:** calma, anotando a hora de cada passo. Na dúvida, desative a conta suspeita e, **depois**, derrube as sessões: no máximo isso
obriga alguém a entrar de novo. **Reativar** uma conta, ao contrário, não é seguro enquanto não trocar a senha e a verificação dela.

1. **Anote** a hora e o que viu.
2. **Desative** a conta suspeita ou desconhecida: **Usuários e acessos** → a pessoa → **Gerenciar acesso** → **Desativar**. Se alguém da equipe foi
   promovido a administrador sem pedido, **desative primeiro** (tirar só o papel **não encerra a sessão** dela: ela continua logada). Depois
   gere uma **nova senha** provisória, use **Redefinir 2 etapas** (primeiro a senha, depois a verificação), **tire o papel de administrador**
   (reativar devolve os papéis antigos da pessoa) e só então reative.
3. **Depois**, ainda em **Usuários e acessos**, na seção **Emergência**, use **Encerrar todas as sessões do painel**. Pede o código do
   celular. Todos saem — **inclusive você** — e entram de novo com senha e código; as entradas que estavam no meio também são recusadas. A ordem
   importa: derrubar antes de desativar deixaria quem tem senha e código entrar de novo no meio. Se o seu código não funcionar mais, quem cuida
   do servidor faz o mesmo lá, com `pnpm ops:admin-revoke-sessions "<quem — motivo>"`.
   **Duas dicas:** (a) duas ações de acesso seguidas pedem **dois códigos diferentes** do aplicativo — o mesmo código é recusado ("Este código já
   foi usado"), então depois de desativar espere o código mudar (30 segundos) antes de encerrar as sessões; (b) depois de encerrar todas, a
   próxima entrada de cada pessoa gera um alerta de "aparelho novo" para você (8.5): isso é **esperado**, mas confira em cada aviso o nome, o
   aparelho e o IP — quem ainda tiver a senha e o código aparece igual a esses avisos.
4. **Troque as senhas** de todos: cada pessoa na tela **Trocar senha**; para a equipe, **Gerar nova senha provisória**. Troque também as das
   contas de fora (e-mail do dono, hospedagem, GitHub, Mercado Pago, Mercado Livre, Resend, domínio), com a verificação em dois passos ligada.
5. **Mercado Pago (com quem cuida do servidor):** renovar a chave de acesso e o segredo dos avisos, e conferir movimentações e estornos. **Não
   estorne nada durante a troca.**
6. **Revisar a auditoria:** quem cuida do servidor roda `pnpm ops:security-audit --horas 72` e mostra o resultado a você. Hoje **não há tela de
   auditoria** no painel.
7. **Se dados de clientes podem ter vazado:** fale com um advogado **no mesmo dia** (LGPD: a ANPD e os clientes podem ter de ser avisados em
   prazo curto) e avise os clientes sobre golpe. Nunca peça dados ou pagamento nesse aviso.
8. **Registre** o que houve e o que foi feito.

**Se a SUA conta foi tomada, desativada ou perdeu o papel de administrador:** quem cuida do servidor, com o app parado, roda **um comando só**:
`pnpm ops:admin-restore-owner <seu e-mail> "<quem — motivo>"` (o plano, §3.0, mostra como). Ele pede o e-mail de novo para confirmar, desativa
todas as outras contas do painel, devolve a você o papel de administrador com senha provisória nova e verificação zerada e derruba todas as
sessões. **Entre logo com a senha provisória**: o comando recomenda entrar em até 15 minutos e, se não der, o técnico roda de novo (vale só a
senha da última execução). Você entra, define a senha, ativa a verificação e confere **Usuários e acessos**. A equipe legítima volta **uma pessoa por vez**, depois de conferir a auditoria: nova senha provisória, redefinir
2 etapas e só então reativar.

**Trocar as chaves do servidor** (`AUTH_SECRET`, `APP_ENCRYPTION_KEY`) é com o técnico, e só se o próprio servidor ou o arquivo de segredos
podem ter vazado — **nunca** por "um backup vazou". **Nunca troque as duas chaves juntas.** Trocar a `APP_ENCRYPTION_KEY` faz o **código do celular
parar de conferir para toda a equipe** (cada erro conta; a cada 5 erros seguidos o código fica bloqueado por 15 minutos, depois 30, 60… e chegam muitos alertas de bloqueio: é esperado depois dessa troca) e
também faz perder o token do Mercado Livre; os **códigos de recuperação continuam valendo**. Cada pessoa sai entrando com um código de
recuperação e usando **Segurança → Trocar de celular** (isso gasta **dois** códigos de recuperação: um para entrar e outro para trocar), ou o técnico roda `ops:admin-reset-2fa` por pessoa. Trocar a `AUTH_SECRET` invalida os
códigos de recuperação e derruba todos os logins. Se o servidor foi tomado, este passo a passo sozinho não basta:
é preciso reconstruir a máquina e trocar todos os segredos, com ajuda profissional. O plano completo, com todos os comandos, está em
[`PLANO_DE_EMERGENCIA.md`](PLANO_DE_EMERGENCIA.md).

## 9. Quando algo foge do normal
| Situação | O que fazer |
|---|---|
| O cliente diz que **pagou**, mas o pedido está "Aguardando pagamento" | **Não peça para pagar de novo.** No pedido, no bloco "Pagamento pelo Mercado Pago", toque em **"Verificar no Mercado Pago"**. Se o topo pedir "Resolver a exceção de pagamento", siga a tela. |
| O topo do pedido diz **"Conferir a cobrança retida no Mercado Pago"** ou **"Resolver a disputa no Mercado Pago"** | O pedido **fica parado de propósito**: não prepare nem envie. Confira e responda no painel do Mercado Pago. Cancelar **não devolve** esse dinheiro. |
| Pagamento chegou **depois** de os itens voltarem à venda e **falta estoque** | O pedido vira exceção ("Pagamento recebido — em análise"): **fale com o cliente** antes de enviar. Use **"Alocar estoque agora"** só se houver mercadoria. Esse caso aparece em **Pedidos** (aviso vermelho "pagamento(s) recebido(s) que exigem ação", com o filtro "Abrir pedidos que exigem ação"), no topo do pedido e no **Status da loja** (item "Pagamentos recebidos que exigem ação") — **não** no Centro de atenção. |
| O cliente diz que **recebeu o lembrete de pagamento mas já pagou** | O e-mail já diz "se você já pagou, não pague de novo", mas o lembrete pode chegar **depois** do pagamento (risco conhecido, R-119). Confira o pedido: se estiver pago, não há nada a fazer. |
| Cliente digitou o **e-mail errado** | O aviso de orçamento mostra para qual e-mail foi (mascarado). Confirme com o cliente pelo WhatsApp se o endereço está certo antes de contar com o e-mail. |
| O cliente **perdeu o código** de acesso | Ele pede outro na própria página. Se ele errou muitas vezes e ficou bloqueado, use **"Liberar códigos de um e-mail"** (em **Conversas**). |
| Errei o **rastreio** | No pedido, **Salvar expedição** de novo com os dados certos; o histórico guarda o anterior. |
| Errei um **movimento de estoque** | Use **"Estornar movimento de estoque"**: o movimento errado não se apaga, o estorno fica ao lado dele no histórico. |
| Chegou um **alerta de segurança** por e-mail que você não reconhece (aparelho novo, código errado, estorno, mudança de usuário ou dos dados da empresa) | Não clique no botão do e-mail. Abra o painel digitando você mesmo o endereço e confira **Usuários e acessos**, **Segurança** (sessões abertas) e **Dados da empresa**. Na dúvida, siga a [Emergência](#86-emergência-suspeita-de-invasão). |
| **Não consigo entrar** no painel porque perdi o celular do código | Veja a [parte 8.4](#84-perdeu-o-celular-do-código): código de recuperação, outro administrador ou, sendo o único administrador, o comando do servidor. |
| O cliente avisa de uma mensagem estranha **"da Infinity"** (pedindo Pix, senha, código ou "taxa") | A Infinity nunca pede senha, código nem dados do cartão, e **nunca pede Pix fora da página do Mercado Pago**. Peça o print e confira se a loja mandou: uma conta da equipe tomada pode escrever pelo próprio **"Falar com o cliente"**, com e-mail verdadeiro da loja — veja **Atendimento → Iniciados pela loja**. Avise os clientes nas redes e no WhatsApp da loja, registre um boletim de ocorrência e confira **Dados da empresa** (o WhatsApp ou o e-mail foram trocados?) e **Usuários e acessos**. Na dúvida, siga a [Emergência](#86-emergência-suspeita-de-invasão). |
| Não sei se posso fazer algo | Antes de cada ação sensível o painel mostra **"o que acontece"**: para o cliente, na operação e no dinheiro, e se dá para desfazer. **Leia antes de confirmar.** |

## 10. Backup fora do computador (cópia de segurança)
**Para que serve.** Se o servidor queimar, for roubado ou alguém apagar tudo, a loja volta a partir da cópia da madrugada: pedidos,
clientes, documentos dos pedidos e as fotos que os clientes mandaram.

**Como funciona (sozinho, todo dia).** De madrugada (a partir das 3h), o servidor junta o banco de dados e os arquivos, **tranca** tudo
com a **sua chave** e manda para um **cofre fora do servidor**. O servidor consegue trancar, mas **não consegue abrir**: só você abre,
com o **arquivo da chave** e a **senha**. Assim, quem invadir o servidor não lê as cópias.

**O que o cofre precisa ter (senão as cópias não aguentam um invasor).** Quem invadir o servidor também vê a senha de acesso ao cofre.
Para ele não conseguir **apagar** as cópias boas, o cofre tem de ter, ligados pelo técnico no painel do provedor:
- **versionamento** (se alguém gravar por cima de uma cópia, a anterior continua guardada como **versão anterior**);
- **bloqueio de objeto** com retenção de **exatamente 30 dias**, no modo **"compliance"** (nem o dono da conta apaga antes do prazo; no
  modo "governance" a conta principal ainda apaga). Não ponha mais que 30: no modo "compliance" o prazo não encurta depois, e um bloqueio
  longo faria cópias passarem dos 12 meses para sempre;
- uma senha de acesso do servidor **sem permissão de apagar versões nem de mudar as regras do cofre**, mas que possa **listar** o cofre
  (no S3: `ListBucket`) — é assim que a prontidão vê a idade da cópia mais velha (sem listar, fica em AVISO para sempre);
- uma regra de limpeza que deixe **nenhuma cópia passar de 12 meses** (a política de privacidade promete isso — LGPD, decisão D-11): no
  painel, "expirar versões atuais" com **330 dias** e "expirar versões não atuais" com **30 dias** (o mesmo prazo do bloqueio; os 5 dias que
  sobram cobrem o atraso do provedor, que apaga depois da meia-noite e às vezes com dias de atraso). **Troca que você aceita com isso:** se um
  invasor gravar uma cópia falsa por cima de uma boa, a boa fica guardada como versão antiga só por **30 dias** (antes eram 12 meses). **Hoje
  nada avisa se a cópia for sobrescrita:** o backup diário só lê o nome e a data dos arquivos; a troca só aparece quando alguém tenta
  restaurar. Um aviso automático disso está na lista do que falta fazer (`NEXT_STEPS.md`). Decida sabendo disso (proposta do PR-L4; decisão
  sua com o técnico). Depois de
  configurar, o técnico declara a regra na prontidão (`BACKUP_LIFECYCLE_DECLARED_AT` e `BACKUP_LIFECYCLE_DECLARED_BY`);
- para o teste de restauração, uma **segunda senha de acesso, só de leitura**, guardada com o técnico (nunca no servidor), que
  possa **ler e listar as versões** (no S3: `GetObject`, `GetObjectVersion`, `ListBucket` e `ListBucketVersions`; nada de gravar ou
  apagar). Sem poder listar as versões, o comando recusa baixar a cópia.

Atenção: **gravar**, a senha do servidor sempre consegue. Um invasor pode gravar uma cópia falsa **por cima** de uma boa — com o versionamento, a
boa continua lá como versão anterior, e o teste de restauração abaixo ensina a escolhê-la.

O técnico confere isso e anota no servidor (`BACKUP_PROTECTION_DECLARED_AT` e `…_BY`); sem essa anotação, a prontidão bloqueia.

**Uma vez só (com o técnico):**
1. **Escolher o cofre.** Recomendado: um serviço "S3-compatível", barato, só para o backup, que tenha **bloqueio de objeto** e aceite
   "gravação condicional" (o técnico confere; por exemplo AWS S3 ou Cloudflare R2). Alternativa mais simples: uma pasta no **seu
   Google Drive** — mas o Drive **não tem** bloqueio de objeto: quem invadir o servidor consegue apagar as cópias que o sistema criou
   (elas vão para a lixeira, e o invasor também pode esvaziá-la). Com o Drive, a prontidão fica em **aviso**, não em verde.
2. **Se for o Google Drive** (a sua escolha de 26/10; passo a passo clique a clique em
   [`GUIA_BACKUP_GOOGLE_DRIVE.md`](GUIA_BACKUP_GOOGLE_DRIVE.md)): cria-se um aplicativo do tipo **"App para computador"** no Google
   Cloud (só com a permissão de arquivos criados pelo app, **publicado** — em "teste" a autorização vence em 7 dias), roda-se no seu
   computador `pnpm ops:backup-gdrive-auth`, **você** entra na sua conta Google e autoriza, e o comando **cria a pasta** do backup no seu
   Drive e mostra o código (`BACKUP_GDRIVE_REFRESH_TOKEN`) e o número da pasta (`BACKUP_GDRIVE_FOLDER_ID`) que vão para o servidor.
   A pasta tem de ser a que o comando criou: uma pasta feita à mão o sistema não enxerga. Se alguém autorizar com acesso ao Drive
   inteiro, o servidor recusa.
3. **Gerar a chave no SEU computador** (nunca no servidor), **fora da pasta do projeto** — por exemplo em Documentos ou num pendrive:
   o técnico roda `pnpm ops:backup-keygen <Documentos>\infinity-backup`. O comando **gera a senha** e a mostra **uma vez**: anote
   **na hora** no seu gerenciador de senhas. (Se o lugar escolhido for dentro da pasta do projeto, o comando recusa — de lá a chave
   poderia ir parar no GitHub.)
4. **Guardar a chave e a senha.** O arquivo `infinity-backup.chave-backup` em **dois lugares** (um pendrive guardado em casa e outro
   lugar que **não** seja a mesma conta do cofre, nem o seu e-mail, nem o servidor) e a **senha só no gerenciador de senhas**.
   **Sem o arquivo E a senha, nenhuma cópia abre — nem para você.** Anote também a versão da loja que o técnico informar.
5. O técnico coloca no servidor só a **chave pública** (a linha `BACKUP_PUBLIC_KEY=…` que o comando mostra) e os dados do cofre, e
   liga o serviço de backup.

**Todo dia (você não faz nada).** Na tela de prontidão, "Backup do dia fora do servidor" fica verde. Se ficar vermelho (mais de 36 horas
sem cópia, cópia sem os arquivos, ou a chave pública do servidor trocada sem ninguém ter pedido), avise o técnico — chave trocada sem
pedido é sinal de invasão. **Essa tela não avisa sozinha:** o técnico olha a prontidão (`infinity-prontidao`) toda segunda-feira. Com o
alerta de operação por e-mail (R-23) no ar, uma falha do backup também chega no seu e-mail — mesmo assim, mantenha a olhada semanal.

**A cada 3 meses: o teste de restauração (com o técnico, no computador DELE ou no seu — nunca no servidor; cerca de 30 minutos).**
1. Pegue a cópia mais recente do cofre (o arquivo que termina em `.ibk`) e anote a data em que o provedor diz que ela foi gravada.
   **A loja nunca grava duas vezes o mesmo nome**: se a cópia tiver **mais de uma versão**, alguém gravou por cima — use a versão
   **mais antiga** (a original) e avise o técnico. Pelo comando (`--objeto <nome>`, com a senha só de leitura), ele mostra as versões
   e **recusa** seguir até o técnico escolher uma com `--versao <id>` — e também recusa se não conseguir listar as versões, ou se a
   cópia aparecer como "apagada" (marcador de exclusão). Baixando pelo painel do provedor, confira lá a lista de versões e baixe a
   original.
2. O técnico cria no computador dele um **banco de teste novo** com um usuário **comum** (não o administrador do banco, sem nenhum
   vínculo de administrador ou de "executar programas do servidor" e sem o poder de criar usuários — `NOCREATEROLE`) — o comando
   recusa restaurar com esses, porque uma cópia forjada poderia mandar comandos para o computador.
3. Ele roda `pnpm ops:backup-restore`; **você digita a senha** da chave. Antes de restaurar, a tela mostra a **data** da cópia e um
   código comprido (o SHA-256): confira se a data bate com a do provedor e digite **SIM**. Para desistir, aperte **Ctrl+C**: a
   restauração é cancelada e o que foi aberto é apagado (se a tela disser **"APAGUE esta pasta"**, apague-a na hora — tem dados de
   clientes; se a luz cair no meio, a próxima restauração apaga as sobras).
   O técnico também baixa do provedor a **lista de lápides** mais nova (pasta `infinity-lapides`) e a passa ao comando, inclusive
   no teste: quem pediu para ser apagado depois daquela cópia é apagado de novo antes de a loja voltar (LGPD). Se a lista for mais
   velha que a cópia, o comando recusa. Sem a lista, a tela de Status fica **bloqueada** até isso ser feito. Se o comando recusar a lista
   porque um cliente dela "tem pedido em aberto", confira se o pedido ainda está em aberto **hoje** (a cópia pode ser de antes da entrega):
   se já foi resolvido, peça ao técnico para atualizar o pedido no banco restaurado e repetir; se está mesmo em aberto, a lista pode estar
   errada — não force.
4. Aparecendo **"Restauração CONFERIDA"**, a tela mostra um **recibo** (uma linha comprida). Ele não abre nenhuma cópia: só prova que
   esta cópia foi aberta com a sua chave. O técnico roda, **no servidor**, `pnpm ops:backup-proof <recibo>`: o servidor só aceita se o
   recibo for de uma cópia que a própria loja gravou **e** trouxer a marca que só existe dentro dela. Depois anota a data no servidor
   (`BACKUP_RESTORE_PROVEN_AT`).
5. **Apague** o banco e a pasta de teste no computador do técnico — eles têm dados de clientes.
6. Por que a cada 3 meses: prova que a cópia abre **e** que você ainda tem a chave e a senha. Sem esse teste, a prontidão volta a
   bloquear o lançamento.

**Trocar a chave** (perdeu um pendrive, desconfia que alguém viu a senha, ou a cada poucos anos). Com o técnico: gere um par **novo**
(passo 3 acima), troque no servidor a `BACKUP_PUBLIC_KEY` pela nova, espere o backup da madrugada e faça o teste de restauração com a
chave nova (a prontidão fica vermelha até isso). **Guarde a chave ANTIGA e a senha dela** enquanto existirem cópias antigas que você
possa querer abrir (até 12 meses): cada cópia só abre com a chave da época em que foi feita.

**Se o pior acontecer (servidor perdido).** O técnico sobe um servidor novo, restaura a última cópia num banco **novo** com a sua chave e
a sua senha — conferindo as versões como no teste (passo 1) — e só depois aponta a loja para ele; a loja volta com tudo até a madrugada anterior (o que entrou depois, como uma compra
feita de manhã, precisa ser conferido no Mercado Pago). Ele precisa também dos **segredos do servidor** (o arquivo `.env.production`),
que **não** vão na cópia, de propósito: ficam no cofre de senhas do provedor e na sua cópia guardada. Se algum cliente tinha pedido
para apagar os dados dele depois da data da cópia, refaça esse pedido (a cópia ainda tinha os dados).

## 11. Faturamento e lucro
Fica em **Relatórios → Faturamento e lucro** e em **Produtos → Custos**. Só vê quem tem o papel administrador ou
financeiro (os custos também aparecem para o estoque). Aqui o painel **só conta** o que já aconteceu: nenhuma ação desta tela mexe em dinheiro.

**Como usar.** Escolha o período (os atalhos ou **De** e **Até**), o **Canal** (todos, loja própria ou Mercado Livre) e se quer ver **por dia ou
por semana**, e toque em **Aplicar**. O resumo mostra **Faturamento**, **Pedidos**, **Ticket médio** (faturamento ÷ pedidos), **Lucro líquido**
e **Margem** (lucro ÷ faturamento), cada um comparado com o período anterior de mesma duração. Se o período ainda está em andamento, a
comparação é com o mesmo tempo decorrido logo antes.

**Como o faturamento da loja própria é contado:** vendas dos itens − descontos (cupom e orçamento) + **frete cobrado do cliente** − **estornos
confirmados**. A tela mostra cada parte em "De onde vem o faturamento". No Mercado Livre, o valor vem das vendas importadas. A Visão Geral e a
comparação de canais usam a mesma conta; as listas **por produto** (mais vendidos, margem) contam só os itens, sem o frete, porque o frete é do pedido.
- **Estorno só desconta quando é confirmado** (pelo Mercado Pago ou por você, no estorno manual). Estorno sem resultado confirmado **não é
  abatido** — a loja nunca supõe que o dinheiro voltou.
- Um estorno confirmado **depois** reduz o faturamento do período **em que o pedido foi feito**, não do dia em que o estorno aconteceu: meses
  já fechados podem mudar (isso importa para o limite de faturamento do MEI). E um pedido **estornado por inteiro** sai do relatório,
  levando junto o frete que a loja pagou para enviá-lo: o lucro de quem teve devoluções aparece **maior** que o real.

**Como o lucro é calculado:** faturamento − custo dos produtos − tarifas do canal − taxa do meio de pagamento − frete pago pela loja − imposto
(a tela mostra a alíquota). A seção **Para onde vai o faturamento** divide cada real entre essas partes.

**Quando o número vem com aviso — e o que fazer:**
- **"Desconhecido"** (custo, lucro e margem): há venda sem custo do produto. A tela nunca põe zero no lugar. Cadastre o custo em **Custos** (link
  "Ver produtos sem custo"). Atenção: o custo é gravado **na hora da venda**, então cadastrar agora vale para as próximas vendas, não para as que
  já foram feitas. Venda de **kit** grava a soma do custo das peças; kits vendidos antes dessa regra continuam sem custo.
- **"Estimado"** (lucro e margem): falta o custo do frete em algum pedido da loja própria, ou há estorno sem resultado confirmado. A tela diz
  quantos pedidos. Para tirar o "estimado" do frete, informe o custo real em **Salvar expedição** (capítulo 2). Enquanto estiver "estimado", o lucro
  real pode ser **menor** que o mostrado, porque o custo de frete que falta foi contado como R$ 0 e o estorno sem resultado confirmado não foi abatido.
- **Frete da loja própria:** o bloco mostra o frete cobrado, o frete pago pela loja e o resultado. Com o **frete grátis** (Painel → Frete →
  *Frete grátis*: a partir de um valor, a loja paga até um teto do frete — hoje R$ 30,00), o frete cobrado é só o que o cliente pagou; a parte da
  loja fica no custo real do envio. O pedido mostra para a equipe quanto a loja pagou. Com pedido sem custo de frete registrado,
  o resultado aparece **sem cor**, com a nota "no máximo isso" (ou "a loja bancou pelo menos isso", se for negativo), porque não dá para concluir.
- **Prejuízo** aparece em vermelho, com a palavra "prejuízo".

**Mais na tela:** faturamento por dia ou semana (no gráfico, o dia sem venda aparece como zero; a tabela lista só os dias com venda), **Canais e
taxas**, **Mais vendidos**, **Margem por produto** (só aparece para quem pode ler custos) e **produtos ativos sem venda no período** (para revisar
preço, anúncio ou estoque).

**Custos** mostra o custo de cada produto e, para cada opção de venda, o preço no site, o custo do pacote e a margem. Dá para filtrar por **Sem
custo**, **Prejuízo**, **Abaixo do mínimo** e **Sem preço no site**.

## 12. Aviso de venda por e-mail
**Para que serve.** Cada vez que um pedido é **pago**, você recebe um e-mail para separar e despachar. Nada vai ao cliente por causa dele.

**Como ligar.** Em **Dados da empresa**, na seção **Avisos por e-mail para a loja**, preencha **E-mail para avisos de venda** (pode ser o seu ou o
da equipe que despacha) e toque em **Salvar avisos**. Salvar pede o código do celular (capítulo 8). **Vazio = não envia nada**; o **Status da loja**
mostra o item "Aviso de venda por e-mail para a loja" como **Atenção** enquanto estiver vazio. A caixa **Avisar também novos pedidos de orçamento e
manutenção** vem ligada.

**Cuidado com o campo vazio.** Esse e-mail é também o **reserva dos alertas de segurança** (capítulo 8.5): enquanto o campo "E-mail para alertas
de segurança" estiver vazio ou inválido, os alertas vão para ele. Por isso a tela **não deixa esvaziar** o e-mail de avisos de venda nesse caso — é
só trocar por outro endereço válido, ou preencher antes o e-mail dos alertas.

**O e-mail de venda** tem o assunto "Nova venda nº N — prepare o pacote e despache até DD/MM" (sem a data, se a loja não tiver prazo
configurado). Traz: cada item com foto, nome, opção, quantidade, preço unitário e total da linha; o **total do pedido**; o **nome do frete
escolhido**; e o destino **só com cidade e estado**. O botão **Ver pedido no painel** abre o pedido (pede login). **O prazo** é o mesmo que o painel mostra:
a data do pagamento mais o maior prazo de despacho dos produtos (ou o padrão da loja), em dias úteis. **Nome, endereço, telefone, e-mail e
documento do cliente ficam no painel**, nunca no e-mail.

**Quando sai.** Uma única vez por pedido, quando o pagamento é aprovado e o estoque está garantido. Pedido pago **sem estoque** não gera o aviso na
hora: o caso aparece em **Pedidos** (aviso vermelho "pagamento(s) recebido(s) que exigem ação", com o filtro "exigem ação") e no topo do pedido,
e o aviso sai quando você resolve e o estoque é alocado. Não sai para pedido aguardando pagamento, em análise ou cancelado, nem de novo se o
mesmo pagamento for reprocessado. Se o e-mail falhar, o sistema tenta de novo sozinho (até 4 tentativas), e a venda segue normal.

**Pedido de orçamento ou manutenção.** Com a caixa ligada, cada novo pedido feito pelo **site** gera um e-mail "Novo pedido de orçamento nº N"
(ou de manutenção) com o resumo — no orçamento, itens e quantidades (o item que o cliente descreveu à mão aparece só como "item descrito pelo
cliente"); na manutenção, os defeitos marcados e quantas fotos —, **sem nome, e-mail, telefone nem a mensagem do cliente**. O botão leva ao
orçamento no painel. O que a equipe cria pelo painel não gera aviso.

## 13. Ligar o "Entrar com o Google" (uma vez)
O botão **"Entrar com o Google"** já existe no site, mas está **desligado**. Ligar não custa nada. Você cria, **uma vez**, uma credencial na sua conta do Google (Google Cloud) e o técnico põe **no servidor** o ID e a chave secreta e liga a chave `CUSTOMER_GOOGLE_SIGNIN`. **Não ligue a chave ainda:** a auditoria de 23/10/2026 pediu uma correção de segurança no código (e-mail que não é Gmail), que só vale depois de entrar na versão que está no ar; a coordenação avisa. O passo a passo, com o endereço exato de retorno, o teste e como desligar, está no
[**Guia: ligar o "Entrar com o Google"**](GUIA_ENTRAR_COM_O_GOOGLE.md). Três regras: **nunca** mande o ID, a chave secreta ou prints dessa tela por chat, e-mail ou WhatsApp; **publique na política de privacidade o parágrafo do Google ANTES** de o técnico reiniciar o app com a chave ligada (ele está em [`PRIVACIDADE_TEXTO_PARA_PUBLICAR.md`](PRIVACIDADE_TEXTO_PARA_PUBLICAR.md), "Para acrescentar depois"); e nada disso foi testado com o Google de verdade ainda: o primeiro teste real é a homologação do guia.

## 14. Importar as vendas do Mercado Livre
**Para que serve.** Levar as vendas feitas no Mercado Livre para o seu **Financeiro** (faturamento, tarifa, custo e lucro). Não mexe no
estoque, no preço nem em nada lá no Mercado Livre.

1. No Mercado Livre, baixe o **relatório de vendas** em Excel. Não precisa abrir nem arrumar o arquivo (limite de 1 MB; se passar, baixe um
   período menor).
2. No painel, abra **Configurações → Importar vendas do ML**, escolha o arquivo e toque em **Gerar prévia**. Nada é gravado ainda.
3. **Ligue os códigos aos produtos.** Para cada código que o painel não conhece, escolha o produto e a **opção de venda** (o tamanho do
   pacote) e toque em **Confirmar**. A opção é importante: um kit de 1.000 ligado como 1 unidade faz o lucro parecer muito maior do que é.
   Você faz isso uma vez só. Quando o código do anúncio não combina com o título (ex.: código P3.9 num anúncio de P2.9), o painel pergunta.
4. **Custo das vendas antigas.** Se a venda aconteceu antes de você cadastrar o custo, escolha **Usar o custo de hoje** (o lucro aparece
   marcado como **estimado**) ou **Deixar sem custo** (o lucro fica "desconhecido").
5. Confira **O que fica de fora** (canceladas, devolvidas, em mediação, ainda por entregar) e toque em **Importar**.

**Tamanhos diferentes com o mesmo código.** Se o mesmo código aparece em anúncios de 100 e de 1.000, a prévia pede **uma ligação para cada tamanho**
("código · 100 un"). Confira os títulos em "ver os N títulos" antes de confirmar: a opção escolhida decide quantas unidades cada venda baixa do cálculo.

**Venda devolvida depois de importada.** Se o relatório novo trouxer como cancelada ou devolvida uma venda que já está no Financeiro, a prévia
avisa e mostra os números. O painel não apaga sozinho. Para corrigir: abra em **Importar vendas do ML** a importação que trouxe a venda, toque em
**Desfazer** e envie um relatório que cubra **o mesmo período** daquela importação (a devolvida fica de fora; as outras voltam).

Enviar o mesmo arquivo de novo não duplica nada. Importou errado? Abra a importação e toque em **Desfazer**. O nome, o documento e o
endereço dos compradores não são lidos.

## O que ainda não está neste manual
- Cadastro de produtos, preços, promoções, estoque e frete (cada tela tem a sua explicação; entram na próxima versão).
- Como **configurar o e-mail real** (domínio, hospedagem, Resend): ver [`NEXT_STEPS.md`](../00-comece-aqui/NEXT_STEPS.md), "Dever de casa do dono". (O "Entrar com o Google" está no capítulo 13.)

*Este manual é um rascunho e será atualizado a cada etapa. Fontes: os textos do painel de impacto (`config/admin-actions.ts`), `docs/04-pagamentos/CHECKOUT_PRO.md`,
`docs/03-funcionalidades/R-103_DESISTENCIA_A_CAMINHO.md`, `docs/07-lancamento/POS_LANCAMENTO.md`, `docs/07-lancamento/NF_EMITIDA_A_MAO.md`,
`docs/05-seguranca/R-02_2FA_PAINEL.md`, `docs/07-lancamento/PLANO_DE_EMERGENCIA.md`, `docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md`,
`docs/03-funcionalidades/EMAILS_IDENTIDADE_VISUAL.md`, `docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md`, `docs/03-funcionalidades/PACOTE_FINANCEIRO.md`,
`docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md` e `docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md`. O capítulo 12 segue o [`AVISO_DE_VENDA.md`](../03-funcionalidades/AVISO_DE_VENDA.md).*
