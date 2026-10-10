# Invariantes financeiras — Infinity Technology

> Referência da skill `infinity-financial-review`. Resume o comportamento pretendido (WHAT SHOULD BE) segundo
> `PROJECT_CONTEXT.md`, `docs/08-historico/HANDOFF_26C.md` e as decisões aprovadas. O código atual mostra o que foi implementado
> (WHAT IS) e pode conter o bug procurado. Nenhuma fonte vence automaticamente: divergências seguem a regra de
> `infinity-reviewer/references/project-invariants.md` §0.

## 1. Efeito único

- **Uma operação lógica: no máximo um efeito financeiro.**
- Cobrança e estorno só existem uma vez por intenção, mesmo com retry, refresh, duplo clique, crash ou concorrência.

## 2. Falha não é prova de não execução

- Timeout, network error, 5xx e perda de resposta **não significam automaticamente** que o provedor não executou.
- Erro HTTP de uma chamada que cria efeito não prova, sozinho, que o efeito não ocorreu.
- Só conta como falha definitiva o que prova não execução: não enviado, recusado antes do envio, ou o próprio
  recurso do provedor (identificado por id) em estado terminal de falha.
- Tempo decorrido e busca vazia **não** provam falha.

## 3. UNKNOWN

- `UNKNOWN` = **efeito externo possível**.
- Enquanto `UNKNOWN`, o valor continua reservado/contado, e nenhuma nova operação que possa duplicar o efeito é
  criada.
- Sair de `UNKNOWN` exige evidência (consulta ao provedor por identidade comprovada) ou decisão humana registrada.

## 4. Reconciliação

- **Reconciliation consulta estado; não cria nova operação.**
- Não vincula recurso do provedor à linha local por valor, data ou proximidade — só por identidade comprovada.

## 5. Identidade e idempotência

A mesma tentativa, passando por:

- refresh;
- retry técnico;
- timeout;
- crash;
- webhook;
- reconciliation;

deve preservar a **mesma identidade/idempotency key** quando aplicável.

**Nova tentativa legítima**: somente depois de término definitivo da anterior **e** como nova operação válida
(nova key, nova autorização, novo registro de auditoria).

## 6. Teto de estorno

- **Refund não pode exceder o dinheiro realmente pago.**
- O teto considera o que está ativo/pendente/desconhecido localmente **e** o que o provedor já estornou fora do
  sistema.
- A verificação do teto precisa ser atômica sob concorrência (lock ou constraint), não check-then-act.
- Estorno mira o pagamento que financia o pedido — nunca uma cobrança duplicada sem política explícita.

## 7. Pagamento e estoque

`Payment`, `Order`, `Reservation`, `InventoryMovement` e `Shipment` são domínios separados.

Pagamento confirmado sem estoque:

- preservar a verdade financeira (pagamento continua aprovado);
- não criar estoque negativo;
- bloquear fulfillment;
- criar exceção operacional;
- **não fazer auto-refund sem política explícita.**

**Refund financeiro não implica automaticamente retorno físico de estoque** (isso é `Return` + `InventoryMovement`).

## 8. Webhooks

- Autenticidade verificada antes de qualquer efeito.
- Idempotentes: evento duplicado não produz segundo efeito.
- Tolerantes a ordem: evento antigo não regride estado terminal.
- Webhook é gatilho para consultar o provedor, não fonte de verdade do payload.

## 9. Auditoria e dados

- Toda ação financeira administrativa é autorizada por RBAC, auditada e, quando exposta, limitada por taxa.
- Log e auditoria sem PAN, CVV, token de cartão, segredo ou PII desnecessária.
- Dinheiro em centavos inteiros.
