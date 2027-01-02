# R-232 — carrinho montado pela loja e enviado por link

Desenho aprovado pelo dono em 28/12; imagem de prévia, telas e regras aprovadas em 29/12. Escrito antes do código.

## O que é
1. **Painel** (aba "Carrinho para cliente", em Orçamentos; permissão `shared_carts.write`, só Administrador): montar, dar um nome interno,
   escolher a validade (1, 3, 7, 15 ou 30 dias; padrão 7), copiar o link, abrir o WhatsApp com a mensagem pronta, duplicar e desligar.
2. **Página** `/separado/<código>`: itens, total de hoje e o botão "Colocar no meu carrinho".
3. **Imagem de prévia** `/separado/<código>/imagem/<versão>`: 1200×630, sem preço, sem total e sem nome.

Fora desta versão: desconto, editar um link já enviado, envio automático de mensagem.

## Regras
- Abrir o link (GET, robô, prévia) **não grava nada**. Só o botão, por server action.
- Preço, estoque e regras são sempre os da loja na hora. O link guarda só oferta e quantidade. Não reserva estoque.
- Ao montar, valem o mínimo, o passo, o pacote, o estoque e o teto de linhas da loja.
- "Colocar no meu carrinho": primeiro a conferência de cada item (só leitura), depois uma gravação curta, numa transação com a trava do
  carrinho; os produtos são tomados de uma vez, na mesma ordem da compra (R-245). Fica a **maior** quantidade entre a do carrinho e a do
  link: clicar duas vezes ou reenviar não dobra. O que já estava no carrinho fica.
- Item indisponível (excluído, desativado, sem preço, sem estoque para a quantidade) ou sem lugar no carrinho: fica de fora, o resto
  entra e o carrinho diz quantos ficaram de fora, separando os dois motivos (textos aprovados pelo dono). A quantidade nunca muda sozinha.
- Quantidade por linha: o mesmo teto do carrinho da loja. "Duplicar" diz quantos produtos saíram da loja e não foram copiados.
- A lista do painel mostra todos os links que valem e, depois, os vencidos e desligados mais recentes.
- Link vencido, desligado ou inexistente: a mesma resposta.
- O botão conta como **uma** alteração no limite de alterações seguidas do carrinho (R-236).

## Dados e acesso
- Tabelas `shared_carts`, `shared_cart_items` e `shared_cart_cards` (migration aditiva) e a permissão nova.
- Código: 128 bits aleatórios. É guardado como está, para poder ser copiado de novo; atrás dele há só produtos e quantidades.
- Nome interno: nunca sai do painel. A tela pede para não escrever dado pessoal.
- Endereço com o código: a estatística da loja não guarda caminho de página; a etiqueta do Google não carrega nesta página (lista fechada);
  a página sai com `referrer: no-referrer` e `noindex`, fora do sitemap.
- Limite por IP folgado na página e na imagem (vários clientes e o robô do WhatsApp dividem IP); apertado no código que nunca existiu
  (abrir de novo um link vencido ou desligado não conta; a resposta é a mesma nos três casos) e no botão.
- A página e o botão leem os itens em lote, com as mesmas regras de preço e estoque de um item (um teste compara item a item); o número de
  consultas não cresce com os itens nem com os links. O endereço da imagem pronta lê só o registro guardado.

## A imagem de prévia
Requisito do dono: **o que aparece na prévia do painel é o que o WhatsApp recebe, também depois de reiniciar a loja.**

**Desenho "B" (dono, 30/12).** O WhatsApp do celular corta o quadrado do meio (630×630 de 1200×630) e reduz a cerca de 110 px; o desenho
anterior (três cartões com nome e quantidade) virava borrão e saía cortado. Agora, com fotos: só as fotos, com a borda branca aparada —
1 grande; 2 lado a lado; 3 = uma larga em cima e duas embaixo; 4 em grade; 5 ou mais (ou alguma sem foto boa): até três fotos e "+N".
Sem nome, quantidade ou preço. Nas laterais (só aparecem com a imagem inteira), a marca e "Separamos para você". A imagem fixa
também cabe no quadrado do meio. Conferência com fotos inventadas: `scripts/dev/share-card-shots.ts <pasta>`.

**Links já criados:** a versão guardada leva a marca do desenho (`v2-`). A guardada no desenho anterior conta como inexistente: é refeita
na próxima abertura, com endereço novo (senão o WhatsApp continuaria com a antiga); o código do link não muda. Uma prévia já mostrada
numa conversa do WhatsApp fica como está. Impacto: sem migration, sem mudança de preço, carrinho ou acesso. Rollback: reverter o commit;
as imagens já refeitas continuam sendo servidas até "Montar imagem de novo".

- A imagem nasce com o link e fica **guardada pronta** (`shared_cart_cards`, JPEG abaixo de 300 KB). O painel e o endereço público leem
  o mesmo registro. O endereço leva a versão da imagem (resumo dos bytes): imagem nova, endereço novo.
- Só na memória não garantia o requisito: depois de reiniciar, uma foto trocada ou apagada geraria outra imagem.
- Reservas, na ordem (aprovadas pelo dono): foto tentada duas vezes e, sem ela, outro produto do link com foto boa; sem nenhuma foto,
  ou sem conseguir montar, a imagem fixa da marca `public/brand/separado-reserva.jpg`.
- A imagem fixa usada por demora **não é guardada**: a montagem termina sozinha e guarda a certa. Se a montagem falhar de vez, a fixa é
  guardada e a tela do link tenta de novo ao abrir (o mesmo vale para o link sem foto: se a foto for cadastrada depois, a próxima
  abertura da tela troca a imagem). Há o botão "Montar imagem de novo". A tela não mostra aviso de erro.
- Peso: uma montagem por link de cada vez, duas ao mesmo tempo no total. Quem pede espera até 8 segundos; a montagem que passa de 30
  segundos desiste e libera a vaga. Visita comum só lê o registro.
- A montagem não busca nada fora: a imagem não escreve nome de produto, só o nome da loja e a frase fixa.
- Limpeza: apagada ao desligar o link; a de link vencido sai no job de hora em hora (`shared-cart-cards`), também ao criar e ao listar.
- Tetos: 300 KB por imagem (acima disso comprime mais; ainda acima, entra a reserva seguinte; o banco recusa) e **100 links valendo ao
  mesmo tempo**. Pior caso: 100 × 300 KB = **30 MB** no banco.
- Backup: a tabela entra como as outras (o backup não muda). Pior caso, cada cópia guardada cresce 30 MB.

## Link sem nenhuma foto: imagem fixa da marca (item 7, dono, 31/12; resolve B1 e O1 da r316)
- **O que muda:** a lista de nomes deixa de existir (e a função que a desenhava). Sem foto boa, o link usa a imagem fixa, já aprovada.
- **Endereços:** a marca do desenho passa a `v3-`, então toda imagem guardada é refeita na próxima abertura (inclusive a com lista de
  nomes). A imagem da loja para link vencido ou desligado passa de `.../imagem/loja` para `.../imagem/v3-loja`: o WhatsApp guarda a prévia
  por endereço e continuaria com a antiga.
- **Falhas:** foto que falha uma vez é tentada de novo; montagem que falha ou demora entrega a fixa, como antes. Prévia já enviada numa
  conversa não muda.
- **Impacto:** só a imagem de prévia; sem migration (o tipo `nomes` continua aceito no banco, só não é mais gravado), sem preço, estoque,
  pedido ou acesso.
- **Volta:** reverter o commit; a marca `v2-` volta a valer e as imagens são refeitas na abertura seguinte.

## Impacto
| Parte | Efeito |
|---|---|
| Carrinho e compra | nenhuma regra muda; entra uma função a mais de gravação, com as mesmas conferências |
| Banco | três tabelas novas e uma permissão; nada muda nas existentes além das relações |
| Backup | nada muda no processo; as cópias crescem no máximo 30 MB cada |
| Jobs | um job novo, só apaga imagens de links vencidos ou desligados |
| Painel | uma aba nova, visível só ao Administrador |
| Loja pública | rota nova; nenhuma página existente muda |

## Volta
Caminho preferido, sem parar a loja: um commit novo que desfaz o código e **mantém** a migration; as tabelas ficam sem uso.

Para voltar a um commit antigo, nesta ordem (a loja fica fora do ar até a construção terminar):
1. conferir que a atualização **recusa** o commit antigo e lista só `20261229120000_shared_carts`;
2. cópia do banco, conferida;
3. parar `app`, `worker` e `backup` (o banco continua ligado);
4. rodar `docs/rollback/20261229120000_shared_carts.down.sql` com `ON_ERROR_STOP=1`, **antes** de trocar o código (o arquivo só existe no
   commit novo); apaga as três tabelas e a permissão — perdem-se só os links;
5. conferir de novo (deve passar);
6. atualizar para o commit antigo. A versão antiga também não conhece a tarefa `shared-cart-cards`: com ela no ar, as imagens de links vencidos apenas
ficam guardadas (até o teto de 30 MB) e saem na primeira rodada depois de voltar a versão nova. O alerta de tarefa parada é do executor
inteiro e o de tarefa com erro usa o nome dela: nenhum dos dois precisa de ajuste.

## Não coberto por teste local
A prévia no WhatsApp de verdade (só depois de instalar). Com a indexação fechada o `robots.txt` bloqueia tudo: conferir na instalação se o
WhatsApp busca a imagem mesmo assim.
