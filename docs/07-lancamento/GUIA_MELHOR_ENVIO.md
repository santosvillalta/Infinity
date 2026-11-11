# Guia do dono — ligar a cotação de frete do Melhor Envio

> [Índice da documentação](../README.md) › **Lançamento**

> Para quem: **Eduardo** (dono). Linguagem simples. A parte técnica fica no fim (§5).

## Regra de ouro
**O token não vai para o chat.** Nem para o Claude, nem para a coordenação, nem por foto. Você copia o token no painel do
Melhor Envio e cola **direto no servidor**, com o comando `infinity-segredo`. A tela não mostra o que você colou.

## 1. Antes de começar
- [ ] Sua conta no Melhor Envio está criada e verificada (feito).
- [ ] Na conta do Melhor Envio, ligue a **verificação em duas etapas** (se a tela oferecer). O token só cota frete, mas a
      conta tem carteira, saldo e compra de etiquetas: quem entrar nela gasta o seu dinheiro.
- [ ] Painel da loja → **Frete → Origem e retirada**: o **CEP de origem** está preenchido. Sem ele, nada é cotado.
- [ ] Painel da loja → **Empresa**: o **e-mail de contato** está preenchido. O Melhor Envio exige um e-mail de contato técnico
      em cada pedido de cotação, e a loja usa esse.
- [ ] Os produtos que vão para entrega têm **peso e medidas** (por unidade na aba *Frete e medidas*, ou o pacote inteiro de cada opção na
      aba *Venda*). Sem eles, o carrinho que tiver aquele produto fica sem frete e o pedido não fecha (R-209).

## 2. Gerar o token no Melhor Envio (no computador)
Os nomes dos menus podem mudar um pouco. Se a tela estiver diferente, procure o nome parecido e anote o que viu.
1. Entre em **https://melhorenvio.com.br** com a conta da loja (o site de **verdade**, não o `sandbox.melhorenvio.com.br`).
2. Vá em **Integrações → Permissões de acesso** e clique em **Gerar novo token**.
3. Nome do token: `Loja Infinity`.
4. Escopos (permissões): marque **só** **`shipping-calculate` (cotar fretes)**. Não marque comprar etiqueta, carteira, dados
   pessoais nem os outros. A loja só cota o frete; com só esse escopo, quem pegasse o token não conseguiria comprar etiqueta
   nem mexer no seu saldo.
5. Clique em gerar. O token aparece **uma vez só**. **Ainda não feche a tela**: você vai copiá-lo no passo 3.
6. Se a tela mostrar uma **data de validade**, anote **e ponha um lembrete na agenda** uns dias antes. Quando o token vence, a
   cotação **para sem aviso** (a loja mostra só a tabela própria ou a retirada); é só gerar outro e colar de novo.

## 3. Colar no servidor (PowerShell do seu PC)
Um comando por vez. Em cada um, o servidor pergunta o valor. Você cola com o **botão direito** (não aparece nada) e tecla
**Enter**.

1. O token:
   ```powershell
   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo ME_CLIENT_SECRET
   ```
   Cole o token. Quando perguntar "Reiniciar a loja agora?", responda **n**.
2. Dizer que o token é do Melhor Envio de verdade (não do ambiente de testes):
   ```powershell
   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo ME_SANDBOX
   ```
   Digite `false` (minúsculas) e tecle Enter. Desta vez responda **s** para reiniciar. O comando só aceita `true` ou
   `false`: qualquer outra coisa ele recusa, porque um valor diferente **impede a loja de subir**.
3. Depois de colar, copie qualquer palavra comum (para tirar o token da área de transferência). Se você usa o histórico da área
   de transferência do Windows (**Windows + V**), apague de lá o item do token.

## 4. Conferir
1. Na loja (janela anônima, com a senha da porta): ponha um produto com peso e medidas no carrinho e digite um CEP de entrega.
   Devem aparecer opções de transportadora com preço e prazo.
2. Se não aparecer nada (ou só "Retirar na loja"), chame o técnico. Ele confere a prontidão (`Melhor Envio` e `Frete cotável`
   têm de estar READY) sem ver o token.

**Se algo der errado** (token vazado, colado no lugar errado): no painel do Melhor Envio, apague o token `Loja Infinity`
(**Permissões de acesso**), gere outro e cole com o `infinity-segredo ME_CLIENT_SECRET`. O antigo deixa de valer na hora.

**Para desligar a cotação**, são dois passos:
1. No painel do Melhor Envio, apague o token `Loja Infinity`. A cotação para na hora e a loja volta para a tabela própria e a
   retirada.
2. Peça ao técnico, por escrito, para apagar a linha `ME_CLIENT_SECRET` do servidor e reiniciar a loja. Assim a prontidão
   não mostra um token que já não vale.

Não ponha o `ME_SANDBOX` de volta em `true`: no servidor de verdade a loja recusa o sandbox de propósito.

---

## 5. Parte técnica
- **`infinity-segredo`** (`scripts/deploy/definir-segredo.sh`) aceita `ME_CLIENT_SECRET` (o token, entrada escondida, só o
  tamanho na tela) e `ME_SANDBOX`, este **só com `true` ou `false`** literais, como o `BACKUP_TARGET`. `ME_SANDBOX` não é
  segredo: diz em qual API o token vale. Vem por este comando porque só cota frete e não cobra nada (as chaves de ligar o
  pagamento continuam fora da lista).
- **O app usa o sandbox a menos que `ME_SANDBOX` seja exatamente `false`** (`config/env.ts`). Um token de produção no sandbox
  falha calado (a cotação devolve vazio e o checkout cai na tabela própria ou na retirada).
- **Prontidão:** em runtime de produção, token presente com `ME_SANDBOX` diferente de `false` deixa `MELHOR_ENVIO` **BLOCKED**,
  e o Melhor Envio **não conta** como "Frete cotável". Com `false`, os dois ficam READY (se houver CEP de origem). Fora de
  produção (máquina local), o sandbox continua só aviso.
- **O provider recusa o sandbox em produção** (`melhorenvio-provider.ts`): em runtime de produção (`isProductionRuntime`),
  com sandbox, `isConfigured()` é false e `quote()` devolve vazio **sem chamar a API**. Um token de sandbox colado por engano
  nunca cobra o preço do sandbox de cliente real: o checkout cai na tabela própria ou na retirada, e a prontidão fica BLOCKED.
- **User-Agent:** a documentação oficial exige "nome da aplicação + e-mail de contato técnico", no formato
  `Aplicação (email)` ([Introdução da API](https://docs.melhorenvio.com.br/reference/introducao-api-melhor-envio),
  [FAQ](https://docs.melhorenvio.com.br/reference/faq)). Antes ia só `Infinity Technology Store`. Agora vai
  `Infinity Technology (<e-mail>)`, com o e-mail de contato da loja (`store.email`). Sem ele, vai o remetente do `EMAIL_FROM`.
  Sem nenhum válido, só o nome. O e-mail é conferido: sem espaço, parêntese, aspas nem quebra de linha, o que evita injeção
  de cabeçalho. O e-mail de contato da loja já é público no site.
- **Escopo:** a lista oficial de escopos tem `shipping-calculate` = "cotar fretes"
  ([Fluxo de autorização](https://docs.melhorenvio.com.br/reference/fluxo-de-autorização)). A doc não liga o endpoint
  `POST /api/v2/me/shipment/calculate` a um escopo por escrito; pelo nome, é esse. Se a cotação voltar 401/403 só com esse
  escopo, é o primeiro ponto a conferir. A loja não compra etiqueta (`capabilities` desligadas no adapter de logística).
- **Token vencido ou do ambiente errado** (sandbox com `ME_SANDBOX=false`): a prontidão continua READY (ela vê só a presença
  do token e a chave), a cotação devolve vazio e o checkout cai na tabela própria ou na retirada. É lado seguro (nada cobra),
  mas pode custar venda: daí o lembrete da validade no §2. Ideia para depois: contar as falhas de cotação e avisar o dono.
- **Valor fora de `true`/`false` em `ME_SANDBOX`** (só por edição manual do arquivo, porque o `infinity-segredo` recusa): o
  `config/env.ts` (`z.enum`) **recusa na subida** e derruba app, worker e prontidão. Lado seguro, mas a loja fica fora do ar.
- **Desligar:** revogar o token no painel do Melhor Envio (efeito imediato: a cotação devolve vazio) **e** o técnico, com
  autorização escrita do dono, apagar a linha `ME_CLIENT_SECRET` do `.env.production` e reiniciar
  (`infinity-compose up -d --no-build --no-deps app worker backup`). O `infinity-segredo` não apaga (recusa valor vazio). **Não** usar
  `ME_SANDBOX=true` para desligar: em produção o provider recusa o sandbox e a prontidão fica BLOCKED.
- **Volta do PR:** reverter devolve o User-Agent antigo, o aviso antigo da prontidão e o provider sem a recusa do sandbox.
  Não há migration.
- **Testes:** `tests/db/melhor-envio-readiness.test.ts` (prontidão), `tests/db/shipping.test.ts` (User-Agent, e-mail até 254
  caracteres, URL de produção × sandbox, sandbox recusado em produção) e `config/__tests__/deploy-segredo.test.ts` (lista fechada e valores do `ME_SANDBOX`). Provas em
  `docs/evidence/melhor-envio/`.
