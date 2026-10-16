# Pós-lançamento — o que fica para depois

> [Índice da documentação](../README.md) › **Lançamento**

> Lista de decisões do dono para **depois** do lançamento. Não é trabalho em andamento: cada item vira um PR próprio quando o
> dono pedir, com o rito do `CLAUDE.md` quando tocar dinheiro, pedido, estoque, acesso ou dados pessoais.

## 0. NF-e automática (Etapa 27)

**Decisão do dono (15/10/2026, "NF sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae):** no lançamento a nota fiscal é **emitida à mão**, sob pedido e sempre para comprador CNPJ
([`NF_EMITIDA_A_MAO.md`](NF_EMITIDA_A_MAO.md)). A NF-e automática (Etapa 27, 27A–27E — `docs/00-comece-aqui/NEXT_STEPS.md`) vem
depois do lançamento — ou **antes**, se um dos gatilhos de reabertura do R-39 acontecer (deixar de ser MEI ou chegar perto do limite,
resposta contrária do Sebrae/contador, emissão à mão sem dar conta).

## 1. Etiqueta de envio e rastreio integrados aos serviços de frete

**Decisão do dono (11/10/2026, "E1"):** no lançamento, a etiqueta de envio é **manual**. O dono compra a etiqueta no site do
Melhor Envio ou dos Correios e registra a transportadora e o código de rastreio na **Expedição** do painel. O dono pediu para
deixar registrada a possibilidade de integrar, no futuro, com vários serviços de frete (Jadlog, Melhor Envio, Loggi,
SEDEX/Correios e outros).

**O que seria feito:**
- **gerar a etiqueta no painel**, a partir do pedido pago, sem sair do sistema;
- **rastreio automático**: os eventos da entrega entram sozinhos no pedido (hoje a equipe registra o código e o rastreio é
  consultado pela porta de logística quando houver provedor real);
- **etiqueta de devolução** (logística reversa) para as devoluções e desistências.

**Onde entra no código (as portas já existem):**
- `ShippingProvider` (`src/modules/shipping/ports/shipping-provider.ts`): hoje só cota (`quote`). A **fase 2** acrescenta a
  compra da etiqueta (`createShipment`), com idempotência e o valor cobrado registrado.
- `LogisticsProvider` (`src/modules/shipping/ports/logistics-provider.ts`): já prevê `track` (rastreio) e `createReturnLabel`
  (etiqueta de devolução), cada provedor declarando o que suporta em `capabilities`. Hoje o adapter do Melhor Envio declara
  `reverseLabel: false`.
- Adapters em `src/integrations/shipping/<provedor>/` (já existem `melhorenvio`, `internal-table`, `pickup` e `fixture`).

**Nota:** o Melhor Envio já agrega Correios, Jadlog, Loggi e outras transportadoras. Integrar com ele primeiro cobre a maioria
dos serviços sem um contrato por transportadora; integrações diretas ficam para quando houver motivo (preço, prazo).

**É trabalho de dinheiro:** comprar a etiqueta é uma **cobrança** na conta do provedor. Quando for feito:
- rito completo do `CLAUDE.md`: documento com impacto, cenários de falha (resposta perdida, clique duplo, provedor fora,
  etiqueta comprada duas vezes) e rollback antes do código; teste antes; revisão independente com a skill
  `infinity-financial-review`;
- **sandbox** do provedor antes de qualquer compra real;
- resultado desconhecido da compra nunca vira "falhou" por suposição: a equipe confere no painel do provedor antes de tentar
  de novo.
- Riscos relacionados: R-105 (d) (etiqueta reversa aberta pela conta) e R-108 (rastreio real).
