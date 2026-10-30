# R-89 — a página do pedido não convida a pagar de novo com uma cobrança em andamento

> [Índice da documentação](../README.md) › **Pagamentos**

> Risco R-89 (MEDIUM), achado na revisão do sistema inteiro (10/10/2026). Fila da coordenação (11/10): antes da homologação
> real. Branch `claude/r89-no-second-charge`, empilhada no #38 (que reescreveu a página do pedido). Escrito ANTES da
> implementação (regra do `CLAUDE.md`: pagamento).

## Problema
O link do Mercado Pago é entregue (`deliverableUrl`) olhando só o estado e o prazo da sessão. Com uma cobrança já em andamento,
a página continua mostrando "Continuar no Mercado Pago… é o mesmo pagamento, não gera outro". Isso vale para:
- Pix gerado e pendente;
- cartão em análise (`in_process`);
- cobrança aprovada mas retida pela conferência (por exemplo, cartão pré-pago: `held_method`, K8; o saldo do Mercado Pago paga o pedido desde o CP-07, `CP07_SALDO_E_DEBITO.md`).

Se o cliente pagar de novo e as duas cobranças forem aprovadas, a segunda vira a exceção `order_already_paid`: é cobrança em
dobro, e o estorno é só pelo painel do Mercado Pago (A-10). Se o Mercado Pago deixa pagar de novo a mesma preferência é algo que
depende da homologação (CP-05). Por isso a loja não pode contar com isso.

## Regra nova
**Cobrança em andamento** do pedido é qualquer uma destas:
1. pagamento do pedido **vivo** (`LIVE_ATTEMPT`, a mesma regra que já impede uma segunda tentativa):
   - em criação ou com resultado desconhecido;
   - ou criado com situação pendente, em análise ou aprovada.

   Isso inclui o Pix pendente e o cartão em análise ligados à sessão.
2. cobrança vista no Mercado Pago e **retida** pela conferência (`held_*`: identidade, conta, ambiente, moeda, valor, meio,
   conflito), a não ser que o Mercado Pago a dê como recusada ou cancelada. Situação desconhecida conta como em andamento
   (lado seguro).

Enquanto houver cobrança em andamento:
- **a página não entrega o link**: nem "Continuar no Mercado Pago", nem "Pagar com Mercado Pago";
- **abrir o pagamento de novo não entrega o link**:
  - o reaproveitamento da sessão existente devolve a sessão sem link;
  - uma sessão nova é recusada, inclusive quando a anterior foi encerrada com prova e ficou uma cobrança retida;
- **o bloco de pagamento mostra** um de dois textos novos, que precisam do "sim" do dono (corrigidos na revisão do PR #49, M-1):
  - **cobrança viva** (Pix gerado, cartão em análise; o Mercado Pago confirma sozinho):
    > **Já existe um pagamento deste pedido em andamento no Mercado Pago.** Se você já pagou, não pague de novo: a confirmação
    > aparece aqui assim que o Mercado Pago confirmar. Se gerou um Pix e ainda está com o código, pode pagar por ele; se não
    > tiver mais o código ou precisar de ajuda, fale conosco.

    Abaixo, o botão **"Verificar agora"**, que já existia e só consulta o Mercado Pago.
  - **cobrança retida pela conferência** (só a equipe resolve; ela não vira confirmada sozinha):
    > **Identificamos um pagamento deste pedido que a nossa equipe precisa conferir.** Não pague de novo. Se tiver dúvida, fale
    > conosco.

    Aqui não aparecem "Verificar agora", porque consultar não muda nada, nem o aviso de volta do Mercado Pago ("a confirmação
    aparece aqui"). O texto não promete contato ativo, porque o procedimento do §9.2 do `CHECKOUT_PRO.md` não o prevê (conferência
    do delta, N-3/N-4).
  - **Com as duas ao mesmo tempo** (Pix pendente e cobrança retida), vale a **retida**: o dinheiro pode já ter saído, e só a
    equipe resolve (conferência do delta, N-1).

  A loja não guarda o código Pix do Checkout Pro: ele fica com o cliente e com o Mercado Pago. Por isso o texto não promete
  mostrá-lo.

Quando a cobrança deixa de estar em andamento (recusada ou cancelada no Mercado Pago) e a sessão ainda está aberta e no prazo,
o link volta, como antes. **Pix gerado e não pago** não segue esse caminho na prática (revisão do PR #49, M-2):
- o Pix vence 30 min DEPOIS do fim do prazo da sessão (prazo **pedido** ao Mercado Pago; se o Checkout Pro o respeita é o K2,
  DEPENDÊNCIA DE HOMOLOGAÇÃO — baixos parte 3, N-5);
- o link só é entregue dentro do prazo;
- quando o Pix vence, a sessão já está com o prazo vencido, e o pedido segue o caminho do R-90: a equipe cancela e refaz, sem
  link de pagar de novo.

## O que NÃO muda
- A confirmação do pagamento: webhook, retorno, descoberta periódica e "Verificar agora".
- A liquidação e a exceção `order_already_paid`, que continua como rede de segurança.
- Estorno, estoque, reserva e prazo da sessão.
- O acesso: navegador que criou o pedido ou conta dona.
- O painel.

## Impacto
- **Tela:** o bloco de pagamento da página do pedido ganha um estado novo, com texto novo. Vai para o "sim" do dono, com
  capturas.
- **Serviço:** uma consulta a mais, só no banco local (pagamentos e observações do pedido), em `getCheckoutProPublicState` e em
  `openCheckoutSession`. Não há chamada externa nova.
- **Sem migration.** Rollback: reverter o PR. O link volta a ser entregue como antes, com o risco R-89 de volta.

## Cenários de falha (regra do dono)
- **Pix gerado e não pago:** o cliente não recebe o link de novo.
  - Ele paga pelo mesmo código Pix, se ainda o tiver, ou fala conosco.
  - Quando o Pix vence, o prazo da sessão já passou, e o pedido segue o R-90: a equipe cancela e refaz.
  - É o custo aceito pela regra do registro: o lado seguro é não convidar a pagar de novo.
- **Cartão recusado:** a cobrança fica recusada, deixa de estar em andamento e o link volta, se a sessão ainda estiver no
  prazo. Recusado depois do fim do prazo, o pedido segue o R-90 (a equipe cancela e refaz), como o Pix (baixos parte 3, N-5).
- **Cobrança retida aprovada (K8):** o link nunca volta, e o cliente lê que a equipe precisa conferir. A equipe trata pelo
  painel, onde a cobrança já aparece retida. **Não há alerta ativo** (R-23): a equipe só vê a retida se abrir o painel ou a
  prontidão (baixos parte 3, D-4). Acrescentar "Se a situação não mudar, fale conosco." ao texto do cliente fica para o dono.
  - Se a equipe estornar a cobrança retida no painel do Mercado Pago, ela continua "em andamento" aqui até ser recusada ou
    cancelada no provedor. A saída é cancelar e refazer o pedido. É um resíduo baixo, revisão do PR #49 B-3, que vai para o
    PR dos baixos.
- **Clique duplo ou duas abas em "Pagar":** a abertura trava o pedido (`FOR UPDATE`) e confere a cobrança em andamento dentro
  da mesma transação.
- **Cobrança chega entre o carregamento da página e o clique no link:** o link já carregado ainda leva ao Mercado Pago. É um
  limite de qualquer página carregada.
  - Ao voltar ou recarregar, o link some. Uma tentativa de abrir de novo que é recusada também atualiza a página.
  - Se as duas cobranças forem aprovadas, a exceção visível continua sendo a rede de segurança.
  - Registrado como resíduo na linha do R-89 do `RISK_REGISTER.md`. Passar o "Continuar" por uma ação do servidor vai para o
    PR dos baixos.
- **Resposta perdida ou provedor fora:** a regra só lê o banco local. Se o Mercado Pago não respondeu, a cobrança não foi
  observada e nada muda em relação a hoje; a sessão incerta já não entrega link.
- **Acesso de outra pessoa:** sem mudança. A página e as ações exigem a permissão do pedido.

## Testes (antes da implementação)
- `src/components/store/__tests__/checkout-pro-box.test.ts`: com cobrança em andamento, sem "Continuar" e sem "Pagar"; com o
  texto "não pague de novo", "Verificar agora" e o contato.
- `tests/db/r89-no-second-charge.test.ts`, com o Mercado Pago simulado:
  - Pix pendente → a página e a reabertura não entregam o link;
  - cartão em análise → idem;
  - cobrança aprovada retida (`held_method`) → idem;
  - sessão encerrada com prova e cobrança retida → sessão nova recusada;
  - cartão recusado → o link continua;
  - retida e recusada no provedor → o link continua;
  - Pix pendente que depois é cancelado no Mercado Pago, dentro do prazo da sessão → o link volta.
- `tests/e2e/checkout-pro.spec.ts` (linhas 71–75 invertidas): com o Pix pendente, nada de "Continuar no Mercado Pago", e sim
  "não pague de novo" e "Verificar agora".

## Revisões independentes (PR #49)
- **Revisão (`03ae6cb`): PODE SEGUIR.**
  - M-1: textos separados para cobrança viva e retida.
  - M-2: a expiração do Pix ficou documentada.
  - B-1, B-2 e B-6: corrigidas.
  - B-3: resíduo registrado.
- **Conferência do delta (`2218eac`): PODE SEGUIR.**
  - N-1 (MÉDIA): com cobrança viva e retida ao mesmo tempo, vale a retida (teste).
  - N-2: sem o aviso de volta do Mercado Pago ao lado da retida (teste).
  - N-4: "Identificamos", em vez de "Recebemos".
  - N-3: o texto não promete contato ativo.
- **Baixos, parte 3 (`BAIXOS_PARTE_3.md`):**
  - B-4: testes de guarda em `r89-no-second-charge.test.ts` (retida `in_mediation`, `charged_back`, `authorized`, `refunded`
    e nula; cobrança direta viva; sessão `failed` cobrada, que chega pelo aviso do Mercado Pago). Ficou sem teste direto a
    "cobrança ligada que depois vira retida" (o pedido já pago não mostra o bloco de pagamento).
  - B-5: **resíduo aceito como legado.** "Verificar agora" não consulta nada quando a cobrança viva é direta (pedido antigo,
    sem sessão). A cobrança direta está desligada por decisão do dono; se for religada, rever antes.
  - N-5: as ressalvas acima (cartão recusado depois do prazo; prazo do Pix pedido, K2) e o teste do Pix cancelado simulando
    cancelamento (`by_collector`), não expiração.
  - D-3: o teste da caixa trava o texto "Identificamos…" e recusa o antigo. D-4: a nota do alerta, acima.
- **Para o PR dos baixos (BAIXAs) — lista original:**
  - B-4: testes de retida com situação nula, `in_mediation`, `charged_back` e `refunded`; de cobrança direta viva; de cobrança
    ligada que fica retida; de sessão `failed` cobrada.
  - B-5: "Verificar agora" sem sessão, em pedido antigo da cobrança direta.
  - N-5: ressalva do prazo em "cartão recusado → o link volta", ressalva do K2 sobre o Pix e evidência de lint por rodada.
  - Passar o "Continuar" por uma ação do servidor (resíduo da página já carregada).

## Extensão — conta do cliente (Arquiteto 15, PR #160)

A regra de "cobrança retida" também é lida pela área do cliente (`minha-conta`: lista, visão geral e detalhe do pedido) para nunca
oferecer "Ver e pagar" / "Pagar este pedido" com cobrança retida. **Dois pontos de leitura, uma regra:** `chargeInProgress` (um pedido)
e `orderIdsWithHeldCharge` (vários, uma consulta) usam a MESMA cláusula `heldChargeWhere` em `checkout-sessions.service.ts` —
alterar a regra de retida é alterar essa função. Na conta, o pedido retido aparece como "Pagamento em conferência" com o texto
aprovado da página do pedido ("Identificamos um pagamento deste pedido que a nossa equipe precisa conferir. Não pague de novo.") —
nunca "estamos confirmando" (retida por meio não vira pagamento do pedido, R-101). Só leitura; sem migration. O resíduo do R-112 (retida
já devolvida no Mercado Pago continua retida) vale também para essas telas.
