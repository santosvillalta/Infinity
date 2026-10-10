# Rodar a loja no seu computador (demonstração local)

> [Índice da documentação](../README.md) › **Comece aqui**

> Para o dono do projeto e para o Claude do computador dele. Sobe a loja, o painel e as tarefas automáticas com **dados
> fictícios**, em `http://localhost:3000`, usando o Docker. Nada aqui toca dado real. O pagamento usa as **contas de TESTE**
> do Mercado Pago **desde que** o `.env.demo` tenha o token da conta VENDEDORA DE TESTE: a loja não consegue distinguir token
> de teste de token real (§7). Com o token da sua conta real, a cobrança seria de verdade.

## 1. O jeito mais fácil: peça ao Claude do seu computador

Abra o Claude no seu computador, na pasta do projeto Infinity, e cole este texto:

```text
Quero rodar a demonstração local da loja Infinity, seguindo docs/00-comece-aqui/RODAR_LOCAL.md.
1. Confira que o Docker Desktop está aberto e atualizado (4.27 ou mais novo). Atualize o projeto: git checkout main && git pull.
2. Se não existir o arquivo .env.demo, copie .env.demo.example para .env.demo. NÃO preencha as credenciais
   do Mercado Pago: eu mesmo coloco no arquivo.
3. Rode: docker compose -f docker-compose.demo.yml up --build -d
   Espere o serviço "setup" terminar (docker compose -f docker-compose.demo.yml logs -f setup) e confira
   http://localhost:3000/api/health.
4. Me passe os links da loja, do painel e da caixa de e-mails de teste, com as contas de demonstração.
Não altere código nem dados. Se algo falhar, me mostre o erro e a causa provável antes de mudar qualquer coisa.
```

Na primeira vez o Docker baixa e monta tudo: leva de 5 a 15 minutos. Nas próximas, menos de 1 minuto.

## 2. Endereços e contas da demonstração (todas FICTÍCIAS)

| O quê | Endereço | Acesso |
|---|---|---|
| Loja | http://localhost:3000 | — |
| Painel | http://localhost:3000/admin | `admin@infinity.local` / `dev-only-change-me` |
| Painel (só estoque) | http://localhost:3000/admin | `estoque@e2e.local` / `e2e-estoque-123` |
| Clientes de teste | http://localhost:3000/entrar | `ana.teste@exemplo.com` / `Previa-Conta-Ana-01` · `bruno.teste@exemplo.com` / `Previa-Conta-Bruno-02` · `carla.teste@exemplo.com` / `Previa-Conta-Carla-03` |
| E-mails que a loja "enviou" | http://localhost:3000/dev/caixa-de-saida | códigos de confirmação, avisos de pedido |

Os e-mails não saem de verdade: ficam na caixa de saída de teste acima. Ao criar uma conta nova, o código de confirmação
aparece lá.

**Use sempre `http://localhost:3000`, nunca `http://127.0.0.1:3000`.** A loja confere de que endereço vêm os formulários
(proteção contra envio forjado por outro site) e recusa um endereço diferente do configurado: com `127.0.0.1`, o pedido de
orçamento e o acompanhamento de orçamento são recusados ("Não foi possível confirmar a origem do pedido").

## 3. Contas de teste do Mercado Pago (para testar o pagamento)

Sem isto a loja funciona, mas a página do pedido diz que o pagamento online **ainda não está ativo**. Você faz uma vez,
sem gastar nada.

1. Entre em [Mercado Pago Developers](https://www.mercadopago.com.br/developers/panel/app) com a sua conta do Mercado Pago e
   crie uma aplicação (tipo **Checkout Pro**).
2. Dentro da aplicação, abra **Contas de teste** e crie duas: uma **Vendedor** e uma **Comprador** (país Brasil). Anote o
   usuário e a senha de cada uma. O código de 6 dígitos pedido no login fica nessa mesma tela.
3. Numa **janela anônima**, entre no Mercado Pago Developers com a conta de teste **Vendedor**, crie uma aplicação nela e copie:
   - o **Access Token** das credenciais (começa com `APP_USR-`). Ele é **segredo**: não mande para ninguém nem cole em chat;
   - o **User ID** da conta vendedora de teste (só números).

   **Nunca use o token da sua conta REAL do Mercado Pago.** O token de teste e o real começam do mesmo jeito (`APP_USR-`), e a
   loja não tem como saber qual é qual: com o token real, a compra cobraria um cartão de verdade.
4. Abra o arquivo `.env.demo` na pasta do projeto (Bloco de Notas serve) e preencha **sem aspas**:
   ```text
   CHECKOUT_PRO_ENABLED=true
   MP_ACCESS_TOKEN=APP_USR-...o token da conta VENDEDORA de teste...
   MP_EXPECTED_ACCOUNT_ID=...o User ID da conta VENDEDORA de teste...
   ```
   No Windows, o Explorador de Arquivos costuma esconder as extensões: o `.env.demo.example` pode aparecer como `.env.demo`.
   Abra pelo Bloco de Notas → Arquivo → Abrir → "Todos os arquivos" e confira o nome exato `.env.demo` (sem `.txt` no fim).
5. Reinicie a loja: `docker compose -f docker-compose.demo.yml up -d` (ou peça ao Claude do seu computador). Para conferir,
   `docker compose -f docker-compose.demo.yml logs setup` mostra uma destas linhas (o token nunca aparece):
   - "Mercado Pago com credenciais da conta …": confira se o número é o da conta VENDEDORA DE TESTE;
   - "Mercado Pago SEM credenciais": o `.env.demo` não foi lido ou está vazio;
   - "FORMATO inválido": token sem `APP_USR-` no começo, ou User ID com algo além de números (aspas, espaços).

Referência oficial: [Compras de teste no Checkout Pro](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/integration-test/test-purchases)
· [Cartões de teste](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/additional-content/your-integrations/test/cards).

## 4. Roteiro de teste do pagamento

Faça as compras numa **janela anônima** e, na página do Mercado Pago, entre com a conta de teste **Comprador**. Use os
cartões da página oficial de [cartões de teste](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/additional-content/your-integrations/test/cards):
o **nome do titular** escolhe o resultado (por exemplo `APRO` = aprovado; a lista completa está na página).

| # | Faça | Deve acontecer |
|---|---|---|
| 1 | Compre um produto, finalize e clique em **Pagar com Mercado Pago**. Pague com cartão de teste **aprovado** | Volte à aba da loja e clique em **Verificar agora** na página do pedido: ele aparece como **pago**. Sem clicar, a confirmação automática chega em até ~7 minutos. No painel, o pedido está pago e o estoque baixou **uma vez** |
| 2 | Num pedido novo, pague com cartão de teste **recusado** | O pedido continua **aguardando pagamento** e dá para tentar de novo. Nada é cobrado |
| 3 | Num pedido novo, abra o Mercado Pago e **feche sem pagar** | O pedido continua aguardando. Depois de 30 minutos a reserva do estoque é liberada. Se você voltar depois que o link venceu, a loja **não** cria um link novo: mostra "Estamos confirmando o pagamento deste pedido" e orienta falar com a equipe, que resolve. Isso é esperado (regra de segurança para nunca abrir dois pagamentos), não é defeito |
| 4 | Clique em "Pagar" duas vezes seguidas, ou abra o pedido em duas abas | Só **um** link de pagamento é aberto: a segunda aba recebe o mesmo link |
| 5 | Copie o link do pedido e abra numa outra janela anônima, sem entrar na conta | A loja **não mostra** o pedido e pede para comprovar o e-mail (proteção R-71) |
| 6 | No painel do Mercado Pago, entre como **Vendedor** de teste e devolva **parte** de um pagamento aprovado (faça nas primeiras 2 horas depois de abrir o link) | Em alguns minutos o painel da loja mostra o estorno parcial. O pedido não muda sozinho para "estornado" |
| 7 | No painel da loja, abra um pedido pago pelo Mercado Pago e procure como estornar | Não há botão de estorno: aparece a orientação para estornar no painel do Mercado Pago. Mesmo forçando, o servidor recusa |
| 8 | Num pedido novo em que você **nunca clicou em Pagar**, espere mais de 30 minutos (a reserva do estoque vence) e só então clique em **Pagar com Mercado Pago** | A loja separa o estoque de novo, por mais 30 minutos, e abre o pagamento. Se o item tiver acabado nesse meio-tempo, ela avisa que não há mais estoque e nada é cobrado |
| 9 | **Orçamento → pedido → pagamento.** Na loja, peça um orçamento de um produto em `/orcamento` com o e-mail de uma cliente de teste. No painel (**Orçamentos**): abra, passe para "Em análise", dê preço aos itens, **defina o frete** (0 se for retirada ou por conta do cliente) e envie. Na loja, em "Acompanhar solicitação", use o código da caixa de e-mails de teste e **aprove**. No painel, **Converter em pedido**. Na loja, em **Meus pedidos** (número do pedido + e-mail + código), abra o pedido e pague com o cartão aprovado | O pedido nasce com o valor do orçamento **mais o frete** e é pago uma vez. O orçamento fica "Virou pedido". Sem o frete definido, o painel **não** converte: proteção R-73, para nunca cobrar só a mercadoria |

O estorno de pagamento do Checkout Pro é feito **no painel do Mercado Pago**, e a loja só lê e mostra o que aconteceu
(decisão A-10, `docs/04-pagamentos/CHECKOUT_PRO.md`). Assim nenhum estorno sai da loja por engano, e o valor devolvido entra na conta.

Anote qualquer resultado diferente da coluna "Deve acontecer" e mande para o arquiteto do projeto.

**Por que a confirmação não é instantânea:** em `localhost` o Mercado Pago não consegue avisar a loja (ele não alcança o seu
computador) nem trazer o comprador de volta automaticamente (ele não aceita `localhost` como endereço de retorno). A loja então
consulta o Mercado Pago sozinha: a tarefa automática `checkout-pro` roda a cada 2 minutos e consulta cada pagamento a cada 5
minutos nas primeiras 2 horas; depois, a cada 30 minutos, e a cada 6 horas depois de 1 dia. O botão **Verificar agora**, na
página do pedido, consulta na hora. Os avisos em tempo real (webhook) são testados na homologação final, com o domínio público.

## 5. Parar, recomeçar e apagar

| Para | Comando |
|---|---|
| Parar (mantém os dados) | `docker compose -f docker-compose.demo.yml down` |
| Subir de novo | `docker compose -f docker-compose.demo.yml up -d` |
| Atualizar depois de baixar código novo | `docker compose -f docker-compose.demo.yml up --build -d` |
| Apagar tudo e recomeçar do zero | `docker compose -f docker-compose.demo.yml down -v` |
| Ver o que está acontecendo | `docker compose -f docker-compose.demo.yml logs -f app worker` |

## 6. Problemas comuns

| Sintoma | Causa provável e solução |
|---|---|
| "O pagamento online ainda não está ativo nesta loja" na página do pedido | `.env.demo` sem `MP_ACCESS_TOKEN` ou `MP_EXPECTED_ACCOUNT_ID`, ou com aspas. Corrija e rode `up -d` de novo |
| "O pagamento pelo Mercado Pago não está disponível agora" ao clicar em Pagar (e, ao recarregar, "Não foi possível abrir o pagamento antes e nada foi cobrado") | O token não é da conta cujo User ID está em `MP_EXPECTED_ACCOUNT_ID`: a loja confere a conta antes de criar o pagamento. Use o token e o User ID da MESMA conta VENDEDORA DE TESTE e confira em `docker compose -f docker-compose.demo.yml logs setup` |
| A página não abre | Docker Desktop fechado, ou o `setup` ainda não terminou: `docker compose -f docker-compose.demo.yml logs setup` |
| Porta 3000 ocupada | Feche o outro programa que usa a porta 3000 (outro projeto rodando) |
| Orçamento recusado com "Não foi possível confirmar a origem do pedido" | O navegador está em `127.0.0.1`: use `http://localhost:3000` |
| "Defina o frete do orçamento antes de converter" no painel | O orçamento está com frete "a combinar". Defina o valor (0 se for retirada ou por conta do cliente) e converta de novo |
| Quero os dados de demonstração originais de volta | `down -v` e depois `up --build -d` |
| O `setup` parou com "a preparação anterior não terminou" | A primeira subida foi interrompida no meio. Apague e suba de novo: `down -v` e depois `up --build -d` |
| Erro sobre `env_file` ou `required` ao subir | Docker Desktop antigo: atualize para 4.27 ou mais novo |
| `set: pipefail` ou `\r` nos logs do `setup` | Arquivo com quebra de linha do Windows num clone antigo. Rode `git pull`, depois `git add --renormalize .` (ou clone o projeto de novo) |

## 7. Segurança desta demonstração
- Banco próprio (`infinity_demo_test`). Os scripts de dados fictícios **recusam** qualquer banco cujo nome não termine em `_test`.
- Os segredos do servidor são gerados na primeira subida e ficam só no volume do Docker. `.env.demo` nunca vai para o GitHub.
- `APP_ENV=staging-demo`: o sistema sabe que **não** é produção (dados fictícios e caixa de e-mails de teste liberados).
- **A loja não distingue token de teste de token real** (o Mercado Pago marca até pagamentos de contas de teste como
  "live"). A única proteção contra cobrança de verdade é usar no `.env.demo` o token da conta VENDEDORA DE TESTE. A cobrança
  direta fica desligada à força nesta demonstração. Risco registrado no `RISK_REGISTER.md`.
- Os produtos de demonstração usam uma foto identificada ("FOTO DE DEMONSTRAÇÃO"), que fica no volume do Docker e não no
  banco.
- As portas abrem só para o seu próprio computador (`127.0.0.1`).
- **Nunca** use este arquivo, estas senhas ou credenciais de teste no site de verdade.
