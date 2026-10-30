# Guia do dono — ligar o Mercado Pago de verdade e fazer a compra-teste (R-06)

> [Índice da documentação](../README.md) › **Lançamento**

> Para quem: **Eduardo** (dono). Linguagem simples, tela por tela. A parte técnica (o que o código faz, riscos e como voltar)
> está no fim, na §12, para a revisão. Trava da prontidão: `PAYMENT_HOMOLOGATION` (R-06). Roteiro completo dos cenários:
> [`HOMOLOGACAO_R06.md`](../04-pagamentos/HOMOLOGACAO_R06.md) §11 (Checkout Pro). Servidor: [`IMPLANTACAO_SERVIDOR.md`](IMPLANTACAO_SERVIDOR.md).

## Regra de ouro

**Nenhuma chave vai para o chat.** Nem para o Claude, nem para a coordenação, nem por foto. Você copia a chave na tela do
Mercado Pago e cola **direto no servidor**, com o comando `infinity-segredo`. A tela não mostra o que você colou, só o tamanho.

## 0. Resumo em 6 linhas

1. Você pega as chaves de **produção** no site de desenvolvedores do Mercado Pago e cadastra o endereço de aviso (webhook).
2. Você cola as chaves no servidor, uma por uma (`infinity-segredo`).
3. Você liga o pagamento no **modo homologação** (`infinity-pagamento homologacao`). A loja continua **fechada pela senha da porta**.
4. Você compra um **produto de teste de R$ 2,00** com o seu próprio Pix e, se quiser, R$ 5,00 com o seu cartão.
5. Você confere o pedido, o e-mail, o estoque e o financeiro. Depois **devolve o dinheiro pelo painel do Mercado Pago** e confere de novo.
6. Você desliga o pagamento (`infinity-pagamento desligar`) e manda as anotações para a coordenação.

**Por que "modo homologação" e não "produção" direto?** A loja tem uma trava de segurança: no modo produção ela **não abre**
o pagamento até um técnico provar, com uma compra de verdade, dois detalhes de como o Mercado Pago responde (K1 e K6, em
[`CHECKOUT_PRO.md`](../04-pagamentos/CHECKOUT_PRO.md) §5). A compra-teste deste guia é essa prova. Depois dela vem um ajuste
pequeno no código, revisado, e só então o modo produção.

**Quanto custa:** o valor da compra-teste (R$ 2 a R$ 5), que volta no estorno. A taxa do Mercado Pago costuma voltar no
estorno total. Confira no extrato e anote.

## 1. Antes de começar (o técnico confirma com você)

- [x] O PR deste guia foi integrado e o servidor foi atualizado. **Feito em 25/10/2026** (main `714b6ac`; prova:
      [`docs/evidence/deploy-714b6ac/servidor.log`](../evidence/deploy-714b6ac/servidor.log)). O técnico reinstala os comandos e roda o `05-proxy.sh`
      (§11, "Dia de aplicar"). Sem isso o aviso do Mercado Pago não passa pela senha da porta.
- [ ] Painel da loja → **Empresa** preenchido (nome, CNPJ, endereço, e-mails) e **Frete → Origem e retirada** com o endereço
      de retirada. Assim a compra-teste pode ser "Retirada" e não paga frete.
- [ ] Os e-mails da loja já chegam (Resend ligado). ✔ desde 24/10/2026.
- [ ] Sua conta do Mercado Pago **da loja** (a que vai receber o dinheiro) tem a verificação em duas etapas ligada.
- [ ] Para receber Pix, a conta da loja precisa ter uma **chave Pix** cadastrada no Mercado Pago (no app: Seu perfil → Pix →
      Minhas chaves, ou o equivalente). Sem ela, a página de pagamento pode não mostrar o Pix.
- [ ] Você escreveu no chat do técnico a **autorização da compra-teste** (§1.1).

### 1.1 Autorização da compra-teste (frase pronta)

A compra-teste mexe com dinheiro de verdade. Por isso ela precisa de uma autorização sua, com limites
([`HOMOLOGACAO_R06.md`](../04-pagamentos/HOMOLOGACAO_R06.md) §7.2, "Trilha B").

**Uma decisão sua está dentro dela.** O roteiro original pedia um servidor e um banco **só para o teste**. Este guia usa o
**servidor de produção**, que ainda está fechado pela senha da porta e não tem cliente. É mais rápido e não custa outro
servidor. Em troca, os pedidos de teste **ficam para sempre** no banco da loja: aparecem no histórico e no financeiro, marcados
como teste. A alternativa é um servidor separado, que leva dias e custa mais. Recomendação técnica: usar o servidor de produção
fechado.

Cole isto no chat do técnico, ajustando o que quiser:

> Autorizo a compra-teste real do Mercado Pago no servidor de produção, com a loja fechada pela senha da porta e o banco da
> loja (os pedidos de teste ficam registrados): no máximo 2 compras, até R$ 5,00 cada, pagas por mim (Pix e cartão de crédito
> meus), entre 25/10/2026 e 29/10/2026. Só eu ligo o modo homologação; o técnico pode desligá-lo e ler o banco só para
> conferir (sem alterar nada).

## 2. Parte A — no site do Mercado Pago (no computador)

Os nomes dos menus podem mudar um pouco. Se a tela estiver diferente, procure o nome parecido e **anote o que viu**.

### A1. Entrar
1. Abra **https://www.mercadopago.com.br/developers** e clique em **Entrar**.
2. Entre com a conta **da loja** (a que recebe as vendas). Não use uma conta pessoal.

### A2. Criar ou abrir a aplicação
1. Clique em **Suas integrações** (no alto, à direita).
2. Se já existe uma aplicação da loja, clique nela. Se não existe, clique em **Criar aplicação**:
   - Nome: `Infinity Loja`.
   - Tipo de pagamento: **Pagamentos online**.
   - Se perguntar se usa plataforma de e-commerce: **Não** (desenvolvimento próprio).
   - Produto: **Checkout Pro**.
   - Conclua.
3. Na tela da aplicação, em **Dados da integração**, procure **User ID** (um número). **Anote esse número num papel.** Ele não
   é segredo e é o "número da conta" que a loja confere antes de cada pagamento. Se não achar, pare e chame o técnico.

### A3. Ativar as credenciais de produção
1. Na aplicação, procure **Credenciais** (à direita) → **Produção**, ou no menu da esquerda **Produção → Credenciais de
   produção**.
2. Se pedir para ativar: escolha o ramo (**Indústria**: eletrônicos ou o mais parecido), o site `https://infinityled.com.br`,
   leia e aceite os termos (**quem aceita é você**), faça o "não sou robô" e clique em **Ativar credenciais de produção**.
3. Vão aparecer a **Public Key** e o **Access Token** (o Access Token começa com `APP_USR-`). **Ainda não copie.** Você vai
   copiar um de cada vez na Parte C. Se aparecerem também Client ID e Client Secret, a loja não usa esses dois.
4. **Não use as "credenciais de teste"**: elas não servem para este guia.

### A4. Cadastrar o aviso de pagamento (webhook)
1. No menu da esquerda da aplicação: **Webhooks → Configurar notificações**.
2. Clique na aba **Modo produtivo** (não a de teste).
3. Em URL, escreva exatamente:
   ```
   https://infinityled.com.br/api/webhooks/mercadopago
   ```
4. Eventos: marque **Pagamentos**. Se aparecer **Ordens comerciais** (ou "Merchant orders"), marque também. Não marque os
   outros.
5. Clique em **Salvar configuração**.
6. Na mesma tela aparece a **assinatura secreta** (às vezes escondida, com um botão de olho para revelar). **Ainda não copie.**
   Você copia na Parte C. Não clique em **Restabelecer**: isso troca a assinatura.
7. **Ainda não** clique em **Simular**. Isso fica para a Parte D.

## 3. Parte B — no Cloudflare (no computador)

O Cloudflare protege o site contra robôs. O aviso do Mercado Pago vem de um servidor, sem navegador, e pode ser barrado.
1. Entre no Cloudflare → site `infinityled.com.br` → **Segurança → WAF → Regras personalizadas → Criar regra**.
2. Nome: `Mercado Pago webhook`.
3. Em **Campo** escolha **URI Path**, **Operador** "é igual a", **Valor** `/api/webhooks/mercadopago`. Clique em **E** e
   adicione **Método da solicitação** "é igual a" `POST`.
4. Em **Ação** escolha **Ignorar** (*Skip*) e marque: **todas as regras gerenciadas**, **Verificação de integridade do
   navegador** e **Nível de segurança**. Salve.
   - **Nunca** crie uma regra de "Permitir" por endereço IP. A regra vale só para esse caminho e para POST.
5. **Bot Fight Mode** (Segurança → Bots): no plano grátis ele não pode ser pulado por regra. Deixe ligado. Se o teste da Parte
   D falhar com bloqueio, o técnico vê em **Segurança → Eventos** e você decide se desliga durante a homologação. Se desligar,
   anote a data para religar.

## 4. Parte C — colar as chaves no servidor (PowerShell do seu PC)

Faça **um comando por vez**. Em cada um: o servidor pede o valor → você vai na tela do Mercado Pago → copia **só aquele** →
volta ao PowerShell → clica com o **botão direito** para colar (não aparece nada) → **Enter**. A tela diz só "definido (N
caracteres)". Quando perguntar "Reiniciar a loja agora?", responda **n** nos três primeiros.

```powershell
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo MP_ACCESS_TOKEN
```
```powershell
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo MP_PUBLIC_KEY
```
```powershell
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo MP_WEBHOOK_SECRET
```
```powershell
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo MP_EXPECTED_ACCOUNT_ID
```
- No último, digite o **User ID** que você anotou no papel (só números). Aqui pode responder **s** para reiniciar.
- Depois de colar o último, copie qualquer palavra comum (para tirar a chave da área de transferência). Se você usa o
  histórico da área de transferência do Windows (**Windows + V**), apague de lá os itens das chaves.
- `<IP do servidor>` é o mesmo número que você já usa nos outros comandos.

Agora ligue o modo homologação:
```powershell
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-pagamento homologacao
```
- O comando confere se as chaves estão lá e se a **senha da porta está ligada** (com a loja aberta ele nunca liga). Depois
  explica o que vai fazer e pede para você digitar **HOMOLOGAR** (letras maiúsculas). Digitou outra coisa? Nada muda.
- Ele reinicia a loja sozinho e no fim mostra `No arquivo: HOMOLOGAÇÃO` e `Na loja rodando: igual ao arquivo`, com cada
  chave como `definido`.
- Enquanto estiver ligado, aparece um **ALERTA** ("pagamento online em HOMOLOGAÇÃO") ao entrar no servidor e nos comandos de
  atualizar e de prontidão. Ele some quando você desligar.
- Se ele recusar, a mensagem diz o que falta (por exemplo, "falta MP_WEBHOOK_SECRET"). Corrija e rode de novo.

Para ver como está, a qualquer momento (não muda nada):
```powershell
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-pagamento estado
```

## 5. Parte D — testar o aviso (webhook), sem dinheiro

1. No Mercado Pago, em **Webhooks → Configurar notificações**, clique em **Simular**.
2. Escolha a URL **de produção**, o evento **Pagamentos** (`payment`), e no **Data ID** digite `123`. Clique em **Enviar teste**.
3. Resultado esperado: resposta **200**. O pagamento `123` não existe, e a loja responde "sem efeito" (CP-19).
   - **401**: a assinatura não bate. Confira se colou a assinatura da aba **Modo produtivo**. Não clique em Restabelecer:
     chame o técnico.
   - **403**, ou uma página do Cloudflare: a regra da Parte B não pegou. Chame o técnico.
   - **401 com "Authorization Required"**: o servidor ainda pede a senha da porta. O passo do técnico (§11) não foi feito.
4. Anote o resultado (número e horário).

## 6. Parte E — o produto de teste

**Nunca mexa em produto de verdade** (preço, estoque ou foto) para fazer o teste.
1. Painel da loja → **Produtos → Novo produto**. Ele nasce como **Rascunho** (não aparece na loja).
2. Na tela do produto, preencha o que a lista **"para publicar"** pede (cada item diz em que aba fica):
   - **Informações:** nome `TESTE R-06 — não comprar`, um texto curto "Produto de teste. Não comprar." e desmarque
     **"precisa de revisão"** depois de conferir.
   - **Venda:** ative **uma opção de venda** (1 unidade) com preço no site de **R$ 2,00**.
   - **Fotos:** a loja exige uma foto. Use uma foto **sua**, sem marca e sem produto real: por exemplo, uma folha de papel
     com a palavra **TESTE** escrita.
   - **Medidas:** peso e medidas pequenos (por exemplo, 100 g e 10 × 10 × 10 cm). Sem isso o frete não é calculado.
   - **Estoque:** lance **2 unidades** na aba **Estoque**.
   - Categoria: qualquer uma.
3. Não copie nada de um produto de verdade (nem foto, nem texto, nem medidas).
4. Clique em **Publicar na loja** só na hora da compra. A loja está fechada pela senha da porta: só quem tem a senha vê.

## 7. Parte F — compra 1: Pix de R$ 2,00

1. Abra uma **janela anônima** (Ctrl + Shift + N) e entre em `https://infinityled.com.br` com a senha da porta.
2. Ponha o produto de teste no carrinho → **Finalizar**.
3. E-mail do comprador: um e-mail **seu, pessoal** (não o e-mail da loja). Frete: **Retirada**.
4. No pagamento, clique para pagar no Mercado Pago. **Antes de pagar, olhe a página do Mercado Pago e anote quais formas de
   pagamento aparecem.** Use só **cartão de crédito** ou **Pix** (CP-06/K8). Pode aparecer também "saldo em conta", débito,
   pré-pago ou Linha de Crédito: anote e **não use** — a loja não aceita esses (o dinheiro fica retido e precisa ser devolvido
   pelo painel do Mercado Pago).
   - Se der erro ao abrir a página do Mercado Pago, **pare**. Não tente de novo várias vezes. Anote o horário e chame o técnico.
   - Se a página do pedido disser **"Estamos confirmando o pagamento"** sem levar ao Mercado Pago, **pare**: o Mercado Pago recusou
     criar o pagamento (aconteceu em 25/10/2026, [`CP06_PREFERENCIA_400.md`](../04-pagamentos/CP06_PREFERENCIA_400.md)). Não pague, não
     faça outro pedido, não cancele: o técnico lê o motivo e desliga a homologação.
5. Escolha **Pix**. **Não entre com a conta da loja** no Mercado Pago: ninguém consegue pagar a si mesmo. Pague com o app do
   seu banco pessoal, lendo o QR Code.
6. Depois de pagar, volte para a loja (o Mercado Pago oferece um botão de voltar).
7. O link de pagamento vale **30 minutos** (é o tempo em que o estoque fica guardado). Se passar disso, **não pague**: chame o
   técnico.

**Confira e anote (com horário):**
- [ ] A página do pedido diz que **recebemos o pagamento**. Pode levar alguns minutos.
- [ ] Chegou no seu e-mail pessoal o e-mail de **pagamento aprovado** (e antes o de pedido recebido).
- [ ] Painel → **Pedidos**: o pedido está **Pago**.
- [ ] Painel → produto de teste: o estoque caiu de 2 para **1**.
- [ ] Painel → **Financeiro**: a venda aparece.
- [ ] No Mercado Pago (app ou site, conta da loja) → **Atividade**: o pagamento aparece como aprovado. Anote o **número da
      operação**. Ele não é segredo.
- Quanto tempo levou do "pagar" até o pedido ficar **Pago**?

Se o pedido **não** ficar Pago em 15 minutos, **não faça nada no pedido** (não cancele, não pague de novo). Anote e chame o técnico.

## 8. Parte G — devolver o dinheiro (estorno) da compra 1

**O estorno do Checkout Pro é feito só no painel do Mercado Pago.** O painel da loja **não** estorna esses pagamentos, só
mostra o que aconteceu (decisão A-10, [`CHECKOUT_PRO.md`](../04-pagamentos/CHECKOUT_PRO.md) §16).
1. No Mercado Pago (conta da loja) → **Atividade** (ou **Vendas**) → abra o pagamento da compra 1.
2. Clique em **Devolver dinheiro** (ou **Reembolsar**) → devolução **total** → confirme.
3. **Clique uma vez só.** Se a tela demorar, espere e recarregue a **Atividade** antes de tentar de novo. Devolver duas vezes
   não acontece pelo mesmo pagamento, mas confira sempre antes de repetir.

**Confira e anote (com horário):**
- [ ] No Mercado Pago, o pagamento aparece **devolvido**.
- [ ] Painel → **Pedidos**: o pedido fica **Estornado**. Pode levar alguns minutos: a loja consulta o Mercado Pago sozinha.
- [ ] O estoque do produto de teste voltou para **2** (o pedido não foi enviado).
- [ ] Chegou no seu e-mail pessoal o e-mail de **pedido estornado**.
- [ ] Painel → **Financeiro**: o estorno aparece.
- [ ] O Pix voltou para a sua conta do banco.

Isto ainda **não foi provado** com o Mercado Pago de verdade (CP-14b). Se o pedido não mudar em 30 minutos, **não mexa no
pedido**. Anote e chame o técnico. O dinheiro já foi devolvido pelo Mercado Pago, então não devolva de novo.

## 9. Parte H — compra 2 (recomendada): cartão de crédito de R$ 5,00

Ela prova o cartão, que é outra forma de pagamento.
1. Painel → produto de teste → preço **R$ 5,00** (é produto de teste, pode mexer).
2. Repita a Parte F escolhendo **cartão de crédito**, **à vista (1x)**, com o **seu** cartão.
3. Confira a mesma lista da Parte F.
4. Estorno em duas partes, no Mercado Pago:
   - **devolução parcial de R$ 1,00**. Confira: o pedido continua **Pago**, aparece uma linha "Estorno de R$ 1,00 feito no
     Mercado Pago" e o estoque **não** volta;
   - depois, **devolução do resto** (R$ 4,00). Confira a mesma lista da Parte G.

## 10. Parte I — terminar

1. Painel → produto de teste → mude para **Arquivado** ("fora de linha; mantido pelo histórico"). Os pedidos de teste
   **ficam** no sistema: são registro de dinheiro e não se apagam. Se o pedido tiver campo de observação interna, escreva
   "TESTE R-06".
2. Desligue o pagamento até o ajuste do código:
   ```powershell
   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-pagamento desligar
   ```
   Digite **DESLIGAR**. No fim tem de aparecer `No arquivo: DESLIGADO` e `Na loja rodando: igual ao arquivo`. A partir daí
   nenhum link de pagamento **novo** é aberto. Um link aberto há menos de 30 minutos ainda aparece e pode ser pago. Por isso,
   desligue só depois de terminar as compras. As chaves continuam no servidor, então a loja segue acompanhando qualquer
   pagamento que ainda estivesse em andamento.
   - Se aparecer **"o pagamento CONTINUA LIGADO"** ou **ATENÇÃO**, o desligamento não valeu. Chame o técnico (§11).
3. Nota fiscal: pergunte ao seu contador se a compra-teste devolvida no mesmo dia precisa de nota. Anote a resposta.
4. Mande para a coordenação **as anotações, sem nenhuma chave**: data e hora de cada passo, número do pedido, número da
   operação do Mercado Pago, as formas de pagamento que apareceram, os tempos, o que chegou por e-mail e o que não chegou.
   Fotos só sem CPF, sem e-mail e sem número de cartão (corte ou cubra antes).

### O que acontece depois (técnico + coordenação)
- O técnico lê o banco **sem alterar nada** (consultas do [`HOMOLOGACAO_R06.md`](../04-pagamentos/HOMOLOGACAO_R06.md) §11.3) e
  anota os valores que o Mercado Pago mandou (`live_mode` e `is_test`).
- Um PR pequeno grava esses valores e marca K1/K6 como provados, com revisão independente.
- Aí vem o comando de **modo produção** (passo próprio, revisado). Só depois disso, e com o relatório assinado por você, entra
  a data da homologação (`MP_HOMOLOGATED_AT`). **Não preencha essa data antes.**
- **Feito em 25/10/2026:** K1/K6 comprovados (PR #151) e o comando `infinity-pagamento producao` (digita `PRODUCAO-TESTE` enquanto `MP_HOMOLOGATED_AT` estiver vazio; `PRODUCAO` depois):
  1. Ele só aceita partir do pagamento **desligado**.
  2. Antes de pedir a palavra, roda e IMPRIME a prontidão com o modo produção simulado (Checkout Pro, homologação R-06 e resultado geral) e só segue se o "Checkout Pro" estiver READY.
  3. Sem `MP_HOMOLOGATED_AT`, exige a **senha da porta** ligada e deixa o `ALERTA-pagamento-producao-teste`: é a compra-teste
     com Pix (roteiro `roteiro-pix-modo-producao.md`, na pasta da coordenação).
  4. Volta: `infinity-pagamento desligar`.
- **Depois da compra com Pix: como e quando o `MP_HOMOLOGATED_AT` é gravado** (sem ele a loja não abre, §12.4):
  1. A compra com Pix é feita, o dono estorna pelo painel e roda `infinity-pagamento desligar`. O ALERTA de compra-teste
     some.
  2. O técnico confere só lendo: cobrança Pix ligada, pedido pago, webhook válido, estorno visto. Grava a evidência num PR
     de docs.
  3. A coordenação escreve o relatório da homologação (Pix, cartão de crédito, saldo, webhook, estorno pelo painel; K5,
     a conciliação por relatório, segue pendente e anotada), e o dono o aprova por escrito.
  4. Com a autorização escrita do dono no chat do técnico, o técnico grava `MP_HOMOLOGATED_AT='AAAA-MM-DD'` (a data da
     aprovação) no `.env.production`, à mão, na linha que já existe.
     - Não vai pelo `infinity-segredo`: não é segredo, e a lista dele é fechada.
     - **Como o usuário `infinity`, sem `sudo`** (com `sudo` + editor ou `sed -i` o arquivo pode virar do root ou perder o 600, e a
       loja e o `infinity-pagamento` deixam de lê-lo): `cd /opt/infinity/app && sed -i "s/^MP_HOMOLOGATED_AT=.*/MP_HOMOLOGATED_AT='AAAA-MM-DD'/" .env.production`.
     - Ao gravar: conferir que a linha ficou uma só, no formato `NOME='valor'` e com a data em **AAAA-MM-DD** (outro formato o
       `infinity-pagamento` recusa — conferência do #152, M-4): `grep -n '^MP_HOMOLOGATED_AT=' .env.production`; e `ls -l
       .env.production` (`-rw-------`, dono `infinity`); `infinity-pagamento estado` sem o aviso "fora do formato".
     - Não precisa reiniciar aqui: o `producao` do passo 5 reinicia.
  5. `infinity-pagamento producao`, agora com a palavra `PRODUCAO`: sem exigir a senha da porta e sem ALERTA.
     `infinity-pagamento estado` deve dizer PRODUÇÃO sem o aviso "NÃO pode ser aberta".
  6. Só então a abertura (`IMPLANTACAO_SERVIDOR.md` §10). O `05-proxy.sh` confere tudo isso sozinho e recusa o site aberto se
     faltar algo.
- Na prontidão (`infinity-prontidao`), até lá é **normal** ver `PAYMENT_HOMOLOGATION` como BLOCKED, e `RUNTIME` também
  enquanto a homologação estiver ligada. `CHECKOUT_PRO` e `MP_CREDENTIALS` também aparecem BLOCKED. O `MP_CREDENTIALS` fala em
  "credencial de conta de TESTE" mesmo com a conta real, porque o ambiente esperado continua `homologation` depois do
  `desligar`, de propósito (§12.1). É esperado até o modo produção. `MP_WEBHOOK_SECRET` e `MP_WEBHOOK_URL` têm de estar READY.

## 11. Plano de volta (se algo der errado)

| Situação | O que fazer |
|---|---|
| Qualquer coisa estranha durante o teste | `infinity-pagamento desligar` (digita DESLIGAR). Nenhum link novo é aberto. Link aberto há menos de 30 minutos ainda pode ser pago. O que estava em andamento continua acompanhado. Depois chame o técnico. |
| O `desligar` diz "o pagamento CONTINUA LIGADO" (atualização em andamento ou loja que não reiniciou) | Espere um minuto e rode de novo. Se repetir, o técnico **para o site** (`infinity-compose stop app`): sem o site no ar ninguém abre pagamento, e o trabalhador continua conferindo os pagamentos em andamento. O Mercado Pago reenvia os avisos quando o site voltar. |
| Pedido não fica Pago | **Não** pague de novo e **não** cancele. O pagamento é conferido de novo sozinho (a cada 5 minutos na primeira hora). Chame o técnico. |
| Pagou duas vezes o mesmo pedido | O **primeiro** pagamento aprovado paga o pedido. O segundo aparece no pedido como **pendência** (pagamento sem vínculo), com o número da operação, e não é devolvido sozinho. Devolva **só o pagamento cujo número aparece na pendência**. Confira o número no Mercado Pago antes: se devolver o outro, o pedido fica estornado e a pendência continua. |
| Suspeita de que uma chave vazou (colou no lugar errado, foto, chat) | 1) `infinity-pagamento desligar`. 2) No Mercado Pago, renove as credenciais de produção e, nos Webhooks, clique em **Restabelecer** na assinatura. 3) Ponha as novas com `infinity-segredo` (Parte C). As antigas deixam de valer. Ver [`PLANO_DE_EMERGENCIA.md`](PLANO_DE_EMERGENCIA.md). |
| A loja não voltou depois do comando | O próprio comando avisa. Rode `infinity-pagamento desligar` e chame o técnico. |
| O aviso do Mercado Pago chega errado ou alguém insiste no endereço do aviso | Não precisa fazer nada: sem a assinatura certa a loja recusa, e ela sempre consulta o Mercado Pago antes de mudar qualquer pedido. Para fechar a porta, o técnico volta o bloco do `05-proxy.sh` por PR e roda o script. |

**Nunca:** apagar pedido, marcar pedido como pago "na mão", devolver de novo sem olhar o Mercado Pago, preencher
`MP_HOMOLOGATED_AT` antes do relatório, mandar chave pelo chat.

---

## 12. Parte técnica — o que este PR muda, impacto, falhas e volta

### 12.1 O que o PR muda
1. `scripts/deploy/05-proxy.sh`: o bloco `location = /api/webhooks/mercadopago` (que já existia, comentado) passa a valer. Ele
   aceita **só POST** (`limit_except POST { deny all; }` → 403 para GET/HEAD/PUT), tem `auth_basic off`, `limit_req` (zona
   geral, rajada 20), corpo de no máximo 64 KB (o app tem o próprio teto de 16 KB) e `proxy_pass` para a **URI fixa** com os
   parâmetros (`$is_args$args`; o app só lê `data.id`, `id`, `type` e `topic`). O cabeçalho `Authorization` é apagado (snippet).
2. O comentário novo do bloco segue a regra dos heredocs sem aspas (sem crase nem `$(`), conferida para todos os
   `scripts/deploy/*.sh` pelo `config/__tests__/deploy-heredocs.test.ts` (#117/#118; a mesma armadilha apareceu na prova do
   nginx deste PR, gerando o site da `main` antiga: `nginx-teste.log`).
3. `scripts/deploy/pagamento.sh` → comando `infinity-pagamento estado|homologacao|producao|desligar`, mais `abertura <site>`
   (chamado pelo `05-proxy.sh`), instalado e conferido por sha256
   pelo `instalar-comandos.sh`):
   - `homologacao`: põe `CHECKOUT_PRO_ENABLED='true'`, `MP_EXPECTED_ENVIRONMENT='homologation'` e `APP_ENV='homologation'`.
     Exige `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` e `MP_EXPECTED_ACCOUNT_ID` numérico. Recusa se já estiver em produção, com
     `MP_HOMOLOGATED_AT` preenchido, com `APP_ENV` diferente de vazio/`homologation`, com `PAYMENT_DIRECT_CHARGE_ENABLED`
     diferente de `'false'`, com atualização incompleta (conferida de novo **depois** da trava) ou se o site do nginx
     (`/etc/nginx/sites-available/infinity`) não tiver `auth_basic "…"` **dentro de todo `location / {`** (ao menos um;
     `auth_basic` em outro bloco não vale; bloco aninhado ou arquivo ilegível recusam): com a loja aberta (fase 3) a
     homologação nunca liga. Grava o `/opt/infinity/alertas/ALERTA-pagamento-homologacao` (login, `infinity-atualizar`,
     prontidão) **antes** de trocar o arquivo; se não conseguir gravá-lo, não troca nada.
   - `desligar`: `CHECKOUT_PRO_ENABLED='false'`, `PAYMENT_DIRECT_CHARGE_ENABLED='false'` e `APP_ENV=''`. Token, conta e
     `MP_EXPECTED_ENVIRONMENT` ficam, porque a observação de sessões e cobranças existentes depende do token
     (`checkoutProGatewayFor`, que não olha `APP_ENV`) e o webhook de cobrança ainda não vista ou de `merchant_order` usa
     `MP_EXPECTED_ENVIRONMENT` (`configuredEnvironment`). Com a flag desligada nenhuma sessão **nova** abre
     (`checkoutProSetup`). Mas `getCheckoutProPublicState`/`deliverableUrl` não olham a flag: um link `open` continua na tela
     até `termEndsAt` (≤ 30 min) e a preferência pode seguir pagável (K2 não provado; Pix até prazo + 30 min). O dinheiro que
     entrar é observado. O ALERTA só some depois do reinício que deu certo. Se o arquivo já diz desligado mas a loja
     rodando não, o `desligar` não sai com "já está desligado": pede a palavra, **regrava** DESLIGADO sob a trava (desfaz
     uma homologação ligada por outra sessão enquanto esperava) e reinicia; o ALERTA só some com o arquivo relido E a loja rodando
     desligados. Se a loja rodando não responde (parada de propósito), não a sobe: diz que não leu e sai.
   - `estado` (e o fim de cada ação) compara o arquivo com a **loja rodando** (`docker compose exec -T app printenv` das 4
     chaves sem segredo): arquivo trocado sem reinício ⇒ "ATENÇÃO — na loja RODANDO: …".
   - Falha FECHADA: cada linha tem de existir **uma vez**, no formato `NOME='valor'` (as outras formas que o compose lê —
     `NOME: v`, `export NOME=`, `NOME` sozinho, repetida, espaço, comentário no fim, CRLF — recusam); argumento a mais
     recusa; com `sudo` (root) recusa; sem terminal recusa; a palavra (`HOMOLOGAR`/`PRODUCAO-TESTE`/`PRODUCAO`/`DESLIGAR`)
     tem de bater; a troca é feita num arquivo 600 novo, com o mesmo número de linhas, **conferida** e só então substitui
     (Ctrl+C e queda do SSH apagam o temporário); mesma trava (`flock`) do `infinity-atualizar` e do **reinício** do
     `infinity-segredo`; registro em `/opt/infinity/pagamento.log` (data, ação, usuário, sem valor); reinício de
     `app worker backup` e espera do `/api/health`. Recusa ou falha no `desligar` diz "o pagamento CONTINUA LIGADO".
   - `producao` (PR #152, depois do K1/K6 do #151):
     - só parte do DESLIGADO e recusa um `ALERTA-pagamento-homologacao` sobrando;
     - exige `APP_USR-` e roda e imprime a prontidão com o modo produção simulado, exigindo "Checkout Pro READY — ligado em
       production (conta <a esperada>)";
     - grava `APP_ENV` vazio;
     - sem `MP_HOMOLOGATED_AT`: exige a senha de porta, a palavra `PRODUCAO-TESTE` e grava o `ALERTA-pagamento-producao-teste`;
     - "já está em produção" só com o arquivo E a loja rodando em produção.
4. Documentos: este guia, `IMPLANTACAO_SERVIDOR.md` §5, §8, §10 e §12.

**O que NÃO muda:** nenhum código da loja, schema, migration, regra de pagamento, estorno ou estoque. O app já recusava
webhook sem `MP_WEBHOOK_SECRET` (`mercadopago-gateway.ts`, "webhook secret não configurado"), já conferia o HMAC
(`id:<data.id>;request-id:<x-request-id>;ts:<ts>;`, comparação de tempo constante) e já consultava o pagamento por id antes
de qualquer efeito (o corpo nunca decide).

### 12.2 URLs que o app usa
- **Retorno do navegador** (`back_urls`): `https://infinityled.com.br/pedido/<id>/retorno-mp` (`checkoutReturnUrl`, a partir
  do `NEXT_PUBLIC_SITE_URL`). Fica atrás da senha de porta. No teste, o navegador do dono já passou por ela. A página só
  dispara consulta e nunca confirma nada sozinha.
- **Aviso (webhook):** `https://infinityled.com.br/api/webhooks/mercadopago`, **cadastrado no painel do Mercado Pago**. A
  preferência **não** envia `notification_url` (`preferenceBody`; K3). Se um dia enviar, ela tem prioridade sobre a do painel
  (documentação oficial).

### 12.3 Cenários de falha (regra do dono)
| Cenário | O que acontece | Prova |
|---|---|---|
| Resposta perdida na criação do link | sessão `unknown`, sem segundo POST; a descoberta procura pela referência (R-37) | `tests/db/checkout-pro-sessions.test.ts` (já na `main`) |
| Duplicidade / clique duplo / duas abas | uma sessão; a 2ª aba recebe o mesmo link; com cobrança em andamento, nenhum link novo (R-89) | testes do Checkout Pro (já na `main`); CP-09 na compra |
| Webhook repetido, fora de ordem ou forjado | dedupe por evento, sempre reconsulta o MP; sem assinatura válida → 401 sem gravar nada | `mp-checkout-pro.test.ts`, `payments.service` (já na `main`); Parte D |
| Atraso / aviso barrado (Cloudflare) / webhook perdido | o job `checkout-pro` consulta sozinho (5 min na 1ª hora; CP-12) | já na `main` |
| Provedor fora | criação: `unknown` ou `failed` só com prova de que nada saiu; consulta: 500 e o MP reenvia | já na `main` |
| Acesso de outra pessoa ao endereço do aviso | só POST no caminho exato; o resto continua com a senha de porta (prova do nginx); limite por IP; sem segredo o app recusa | `docs/evidence/mercadopago-homologacao/nginx-teste.log` |
| Comando rodado por engano, sem terminal ou com arquivo estranho | nada muda (falha fechada) | `config/__tests__/deploy-pagamento.test.ts` |
| Reinício no meio de uma atualização | `homologacao` recusa antes de mexer; `desligar` grava e **não** reinicia, e avisa | idem |
| Desligar com pagamento em andamento | nenhum link novo; link `open` ainda visível ≤ 30 min (pagável, K2); token, conta e ambiente ficam → acompanhamento continua | idem + leitura de `checkout-charges.service.ts` |
| `desligar` com trava ocupada, reinício que falha ou atualização incompleta | diz "o pagamento CONTINUA LIGADO"; `estado` mostra a loja rodando diferente do arquivo; ALERTA fica | idem |
| Venda real sem K1/K6 provados (R-84) | só com `APP_ENV=homologation` declarado **e** senha de porta ativa no nginx (o comando confere), durante a janela autorizada; ALERTA visível enquanto ligado; o modo produção continua bloqueado no código | `checkout-sessions.service.ts` `productionBlockers`; teste "loja ABERTA" |

### 12.4 Riscos que ficam (para a coordenação)
- **Desvio do roteiro aprovado, por decisão do dono (§1.1):** `HOMOLOGACAO_R06.md` §2.1/§7.2 pede servidor e banco
  **isolados** para a Trilha B, e o R-84 / `R-83_R-86_BLOQUEIOS_PRODUCAO.md` dizem "`homologation` só no servidor de
  homologação". Aqui o servidor de **produção** se declara de homologação, com a conta real, durante a janela. As travas
  técnicas são a senha de porta conferida pelo comando, o ALERTA, o `desligar` e a palavra digitada. Prazo, limite de valor e
  de quantidade **não** têm trava técnica: ficam na autorização e na disciplina. Os pedidos, cobranças e estornos de teste ficam
  no banco de produção (histórico, financeiro, indicadores). Registrado como **R-145** no `RISK_REGISTER` (número
  reservado pela coordenação em 24/10).
- **Abrir a loja (fase 3) só com o pagamento DESLIGADO, ou em PRODUÇÃO com `MP_HOMOLOGATED_AT` preenchido, e sem nenhum
  `ALERTA-pagamento-*`** (revisão do #152, A-1).
  - Escrito no `IMPLANTACAO_SERVIDOR.md` §10.
  - **Barrado no código:** o `05-proxy.sh` chama `infinity-pagamento abertura` com o site gerado, antes do `nginx -t`. Site sem
    a senha de porta e pagamento em homologação, ou em produção sem a data, ou com ALERTA ⇒ recusa e volta os arquivos
    anteriores.
  - O `homologacao` e o `producao` sem a data recusam ligar com o site aberto, e o caminho inverso também está barrado.
- `infinity-segredo` grava o `.env.production` **sem** a trava (ela só cobre o reinício dele). Rodá-lo ao mesmo tempo que o
  `infinity-pagamento` pode perder uma das gravações (o último `mv` vence). O guia manda um comando por vez; travar o
  `definir-segredo.sh` antes do `mktemp` é um acompanhamento.
- O webhook fica fora da senha de porta **de forma permanente** (também com o pagamento desligado). Isso é aceitável porque o
  app recusa sem segredo, confere o HMAC e reconsulta o MP. Mas é uma porta a mais: o limite por IP e a regra do Cloudflare só
  valem para este caminho.
- Não há verificação de "idade" do `ts` da assinatura (repetição de um aviso válido). O efeito é nulo (dedupe + reconsulta),
  mas consome uma consulta ao MP por repetição (limitada pelo nginx).
- `MP_HOMOLOGATED_AT` ainda é uma variável declarada, sem registro conferido (padrão antigo; a skill `infinity-secure-change`
  pede registro). Fica para o passo do modo produção.

### 12.5 Volta (rollback)
- **Pagamento:** `infinity-pagamento desligar` (segundos). Desligar de vez (apagar token e segredo) é passo do técnico, depois
  de conferir no painel que não há sessão `open`, `unknown` ou `term_elapsed` nem cobrança pendente.
- **nginx:** reverter o bloco num PR e rodar `sudo bash /opt/infinity/bin/05-proxy.sh infinityled.com.br` (ele volta os
  arquivos anteriores se o `nginx -t` recusar). Até lá, para fechar na hora: remover o cadastro do webhook no painel do MP (a
  loja segue pela consulta periódica).
- **Comando:** reinstalar os comandos de um commit anterior não é aceito pelo instalador (trava de commit mais velho). Para
  tirar o `infinity-pagamento`, um PR que o remova e a reinstalação da `main`.
- **Cloudflare:** apagar a regra "Mercado Pago webhook"; religar o Bot Fight Mode se tiver sido desligado.

### 12.6 Dia de aplicar no servidor (técnico, com o OK escrito do dono)
1. Reinstalar os comandos da `main` (`IMPLANTACAO_SERVIDOR.md` §8) e rodar `sudo bash /opt/infinity/bin/05-proxy.sh infinityled.com.br`.
2. Conferir de fora:
   `curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' https://infinityled.com.br/api/webhooks/mercadopago`
   → **400 ou 401** do **app** (sem assinatura); `curl -s -o /dev/null -w '%{http_code}' https://infinityled.com.br/api/webhooks/mercadopago`
   → 403; `curl -I https://infinityled.com.br/` → 401.
3. `infinity-pagamento estado` → DESLIGADO (nada muda até o dono pôr as chaves).
4. Seguir o guia a partir da Parte A com o dono.
