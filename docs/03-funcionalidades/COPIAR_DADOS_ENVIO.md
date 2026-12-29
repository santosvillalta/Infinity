# Copiar dados do envio (R-237 P1, 29/12/2026)

> [Índice da documentação](../README.md) › **Funcionalidades**

Desenho **aprovado pelo dono em 29/12/2026**. Estudo: `coordenacao/analises/R-237-etiqueta-melhor-envio.md`; desenho: `coordenacao/analises/R-237-P1-copiar-dados-envio.md`.
Escrito ANTES do código (a tela mexe com dado pessoal). Não há API, compra de etiqueta, migration nem mudança de regra de pedido.

## 1. O que é
Na seção **Expedição** do pedido, um quadro "Dados para a etiqueta do Melhor Envio" com os dados que o dono digita lá à mão: destinatário (nome, CPF/CNPJ, telefone, e-mail),
endereço, itens e valores, pacote (peso e medidas **do cadastro de hoje**, um volume por item, com a QUANTIDADE de pacotes iguais e o peso de CADA pacote; o peso total é a soma de peso × quantidade) e o serviço escolhido/frete cobrado.
Botões: "Copiar tudo", "Copiar" de cada campo e "Abrir o Melhor Envio" (`https://melhorenvio.com.br`, outra aba, `rel="noopener noreferrer"`, nada na URL).

**Aparece só** quando o pedido está pago, em preparação ou enviado, não é retirada (nem a expressa, nem "Retirar na loja", que o pedido grava como `provider: pickup`), a pessoa tem `orders.status` e não há cancelamento em andamento
nem exceção de estoque (as mesmas travas do formulário de expedição). Avisos em âmbar: sem CPF/CNPJ, telefone vazio ou curto, item sem peso e medidas.

## 2. Dado pessoal — regra desta tela
- **Nenhum dado novo é exposto:** a página do pedido já mostra nome, e-mail, telefone, documento e endereço a quem tem `orders.read`. O texto é montado no servidor com o que a página já leu.
- A cópia é feita no navegador (`navigator.clipboard.writeText`, no clique). **Nenhuma chamada ao servidor, nenhum parâmetro de URL, nenhum log, nenhum evento de análise.**
  Teste de varredura do código-fonte do componente: sem `fetch`, `sendBeacon`, `XMLHttpRequest`, `console.*`, analytics, `localStorage`/`sessionStorage`/cookies.
- Não grava "quem copiou" (decisão da coordenação, 28/12).
- Texto limpo antes de copiar: sem quebra de linha nem caractere de controle dentro de um campo (evita colar várias linhas num campo); só texto, nunca HTML.
- Se o navegador negar a área de transferência: o texto aparece numa caixa, selecionado, para copiar à mão. Sem JavaScript: os campos aparecem em texto simples.
- Aviso na tela: os dados ficam na área de transferência até o dono copiar outra coisa.
- Documentos e testes só com dados **inventados** (repositório público).

## 3. De onde vem cada dado
`customerSnapshot` (nome, e-mail, telefone, CPF/CNPJ), `shippingAddress` (destinatário, CEP, rua, número, complemento, bairro, cidade, UF), `shippingSelected`/`shippingCents`,
`o.items` (nome, opção, quantidade, total). **Peso e medidas** não ficam gravados no pedido: a tela lê a opção ATUAL de cada item (`OrderItem.offerId`) e usa a MESMA função
do frete (`offerPackage`) — um volume por pacote do item (`one_volume_per_item`). Por isso o quadro se chama "Pacote — cadastro de hoje" e avisa que pode diferir do que foi cotado.
Leitura nova no servidor: `orderLabelVolumes` (só leitura, exige `orders.read`, só as opções dos itens do próprio pedido).
CPF/CNPJ, telefone e CEP vão só com dígitos. O quadro não diz que o dono pode usar "declaração de conteúdo": "o Melhor Envio define se pede nota fiscal ou outro documento; confirme com o seu contador".

## 4. Impacto
Só leitura e tela. Nenhuma ação de servidor nova, nenhuma gravação, nenhum estado de pedido, pagamento, estoque ou frete muda. O formulário de expedição de hoje fica como está.

## 5. Cenários de falha
| Cenário | Comportamento |
|---|---|
| Clique duplo em "Copiar" | copia de novo; sem efeito colateral |
| Pessoa sem `orders.status` ou pedido de retirada / não pago / cancelado | o quadro nem aparece |
| Cancelamento em andamento ou exceção de estoque | quadro escondido (como o formulário) |
| Pedido de outra pessoa / sem permissão de leitura | a página já recusa (`getOrder`); a leitura de pacotes também exige `orders.read` |
| CPF/CNPJ ausente (opcional no checkout) | aviso "peça ao cliente… se não informar, não compre a etiqueta ainda"; campo mostra "não informado", nunca inventa |
| Telefone vazio ou com menos de 10 dígitos | aviso |
| Item sem peso e medidas (ou opção apagada) | aviso com link ao produto; o volume aparece como "sem peso e medidas" |
| Peso do produto mudou depois da venda | o quadro mostra o de hoje e avisa que pode diferir do cotado |
| Área de transferência bloqueada / navegador antigo | caixa de texto selecionável |
| Sem JavaScript | campos em texto simples |
| Texto com quebra de linha ou caractere de controle (nome, complemento) | limpo antes de copiar |

## 6. Rollback
Reverter o commit: some o quadro. Sem dado, migration ou configuração a desfazer.

## 7. Testes
`src/modules/orders/__tests__/shipment-label-data.test.ts` (regras puras), `src/components/admin/__tests__/shipment-label-panel.test.ts` (varredura: nada de rede/armazenamento; visibilidade),
`tests/db/r237-p1-label-packages.test.ts` (leitura de pacotes e permissão), `tests/e2e/copiar-dados-envio.spec.ts` (computador e celular). Provas e fotos: `docs/evidence/R-237-P1/`.

## Correções da revisão r275 (29/12/2026)
- **Quem recebe vem primeiro.** O nome do quadro é o de `shippingAddress.recipient`; sem recebedor (a loja grava o nome do comprador nesse caso), o do comprador. Se forem pessoas diferentes (comparação sem maiúscula, acento, espaço ou pontuação), aparece o aviso abaixo e CPF/CNPJ, telefone e e-mail ficam marcados "do comprador" (a loja não pede os de quem recebe) — sem o "✓ conferidos". Pedir esses dados do recebedor na compra seria dado pessoal novo: decisão do dono, fora deste PR.
- **Frase proposta (r277, precisa do "sim" do dono; a anterior foi aprovada, esta a substitui):** "O nome de quem recebe está diferente do nome de quem comprou. O CPF/CNPJ, o telefone e o e-mail que aparecerem abaixo são de quem comprou (a loja não pede os de quem recebe). Confira antes de comprar a etiqueta." A loja só sabe que os NOMES diferem, não que são pessoas diferentes. No "Copiar tudo" os três dados saem marcados "CPF/CNPJ (do comprador):", "Telefone (do comprador):" e "E-mail (do comprador):"; o "Copiar" de cada campo leva só o valor.
- **Quantidade:** cada volume mostra e copia "quantidade de pacotes iguais"; o peso é "de cada pacote"; o total = soma (teste: a soma bate com o total e com o peso do frete).
- **Retirar na loja** (`shippingSelected.provider === "pickup"`): sem quadro.
- **Telefone com +55:** o 55 sai só quando sobra telefone válido (10 ou 11 números; DDD 55 de 11 dígitos fica); fora de 10/11 avisa.
- **Testes de tela:** os números dos pedidos vêm do mapa da fixture (`prepare-stage25 --json`), não de números fixos.
