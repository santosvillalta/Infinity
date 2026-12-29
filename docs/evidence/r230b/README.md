# R-230b — espera máxima por uma conexão com o banco

Complemento do R-230. Sem migration, sem dependência nova, sem mudança de tela, texto, preço ou regra.

## O que muda
- `src/lib/db.ts`: quem pede uma conexão desiste depois de 8 s (antes esperava sem limite). Só a espera: consulta e transação em
  andamento não são interrompidas. Vale para o conjunto ocupado e para abrir conexão nova.
- `/api/health`: responde em até 3 s. Banco sem responder = 503 com o mesmo corpo de antes, sem detalhe interno.
- Estorno pelo sistema: se a gravação da resposta do provedor falhar, repete **só a gravação** (até 4 vezes). A mudança é
  condicional à linha ainda `processing`; o provedor nunca é chamado de novo.

## Impacto
| Caminho | Sem conexão logo depois da resposta do provedor | Quem resolve |
|---|---|---|
| Sessão do Checkout Pro | fica `creating` | conciliação, pela referência |
| Cobrança direta (desligada) | fica `requesting` | conciliação, pela referência |
| Estorno | repete a gravação; esgotadas, fica `processing` com o valor reservado | conferência humana (R-38) |
| Webhook | rota responde 500, evento sem marca de tratado | reenvio do Mercado Pago |
| Renovação do Mercado Livre | o provedor nem é chamado | próxima tentativa |
| Tarefa automática | termina com o erro e o aviso que já existem | próxima rodada |

Nada disso vira "falhou" nem "estornado" por falta de conexão.

**Aceito:** o e-mail de pagamento aprovado e o aviso de venda saem depois da gravação e não são reenviados; com o banco sem
conexão livre por mais de 8 s nesse instante, eles não saem.

**Novo:** `/api/health` pode responder 503 com o banco muito lento (antes a resposta demorava). Os scripts de instalação tratam
503 como loja fora do ar.

## Volta
Reverter o PR. Não há dado nem estrutura a desfazer.

## Provas
`tests/db/r230b-espera-conexao.test.ts` (banco de teste, provedor simulado) · [`before.log`](before.log) · [`after.log`](after.log).
