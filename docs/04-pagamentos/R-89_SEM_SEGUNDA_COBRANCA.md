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
- cobrança aprovada mas retida pela conferência (por exemplo, saldo em conta do Mercado Pago: `held_method`, K8).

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
- **o bloco de pagamento mostra** (texto novo, precisa do "sim" do dono):
  > **Já existe um pagamento deste pedido em andamento no Mercado Pago.** Se você já pagou, não pague de novo: a confirmação
  > aparece aqui assim que o Mercado Pago confirmar. Se gerou um Pix e ainda não pagou, use o mesmo código Pix. Se precisar de
  > ajuda, fale conosco.

  Abaixo, o botão **"Verificar agora"**, que já existia e só consulta o Mercado Pago.

Quando a cobrança deixa de estar em andamento (recusada, cancelada ou expirada no Mercado Pago), o link volta, se a sessão
ainda estiver aberta e no prazo, como antes.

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
  - Quando o Pix expira, a cobrança deixa de estar em andamento e o link volta.
  - É o custo aceito pela regra do registro: o lado seguro é não convidar a pagar de novo.
- **Cartão recusado:** a cobrança fica recusada, deixa de estar em andamento e o link volta.
- **Cobrança retida aprovada (K8):** o link nunca volta. A equipe trata pelo painel, onde a cobrança já aparece retida.
- **Clique duplo ou duas abas em "Pagar":** a abertura trava o pedido (`FOR UPDATE`) e confere a cobrança em andamento dentro
  da mesma transação.
- **Cobrança chega entre o carregamento da página e o clique no link:** o link já carregado ainda leva ao Mercado Pago. É um
  limite de qualquer página carregada.
  - Ao voltar ou recarregar, o link some.
  - Se as duas cobranças forem aprovadas, a exceção visível continua sendo a rede de segurança.
  - Registrado como resíduo.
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
  - Pix pendente que depois expira ou é cancelado → o link volta.
- `tests/e2e/checkout-pro.spec.ts` (linhas 71–75 invertidas): com o Pix pendente, nada de "Continuar no Mercado Pago", e sim
  "não pague de novo" e "Verificar agora".
