# Política de reversibilidade das ações administrativas (Etapa 26A.5)

> [Índice da documentação](../README.md) › **Segurança**

Fonte única do catálogo: `config/admin-actions.ts` (lido pelo componente `ImpactPanel` e pelo `OpsAction` via `actionKey`).
Texto é explicação — **quem decide é o servidor** (permissão, validação Zod, lock `FOR UPDATE`, versão otimista, auditoria).

## Classes

| Classe | Significado | Exemplos |
|---|---|---|
| Segura e reversível | Não afeta cliente nem dinheiro; desfaz-se pela própria tela | rascunho de promoção, cancelar agendamento, resolver/elevar atendimento, data no calendário |
| Segura, mas irreversível | Some algo que nunca valeu para o cliente | descartar rascunho de promoção |
| Sensível | Afeta o que o cliente vê ou a operação | publicar/tirar produto, pausar/encerrar promoção, ajustar estoque, expedição, decisão de pós-venda |
| Financeira | Muda receita/margem ou move dinheiro | preço, publicar/alterar/reativar promoção, estorno, cancelamento |
| Estrutural | Muda organização do catálogo | alterar categoria |
| Só consulta ou registro | Não muda nada para cliente, operação ou dinheiro por si (consulta o provedor ou só registra na auditoria) | verificar no Mercado Pago, registrar ciência, registrar análise de estorno, avisar pelo WhatsApp |

## Reversibilidade

- **Reversível** — a própria tela desfaz (ex.: pausar ↔ reativar, publicar ↔ tirar da loja).
- **Reversível até um evento** — desfaz-se o estado, mas não o que já aconteceu no intervalo (ex.: pedidos feitos durante uma promoção ou com um preço mantêm o valor pago; devolução autorizada só até registrar o envio reverso ou receber).
- **Compensável** — não se apaga; corrige-se com outro lançamento (movimento de estoque).
- **Irreversível** — não existe desfazer (estorno, cancelamento, expedição, encerrar promoção, descartar rascunho, aprovar ou recusar solicitação de pós-venda — `AFTER_SALES_TRANSITIONS` não tem volta).
- **Nada a desfazer** — a ação só consulta ou registra; um resultado confirmado pelo provedor segue o fluxo normal (painel de impacto, 11/10/2026: [`PAINEL_IMPACTO_ACOES.md`](../03-funcionalidades/PAINEL_IMPACTO_ACOES.md)).

## Regras

1. Ação irreversível **nunca** ganha botão "desfazer" falso. O texto diz o caminho real (duplicar, compensar, devolução, novo pedido).
2. Ação irreversível exige confirmação extra: além de "Entendi", a caixa **"Sei que esta ação NÃO pode ser desfeita"** (o botão fica desabilitado até marcar).
3. Ação financeira de promoção exige **prévia de impacto no servidor** com fingerprint SHA-256; publicar/reativar só aceita o mesmo fingerprint e todos os avisos (acks) marcados. Bloqueios impedem publicar.
4. Toda mudança gera registro de auditoria (quem, quando, antes/depois quando aplicável). Promoções têm `version` otimista: edição concorrente é recusada.
5. Nenhuma sugestão (promoções, visão geral) altera preço, estoque, anúncio ou promoção sozinha — só pré-preenche um formulário que a pessoa revisa e confirma.
6. Permissão exigida por ação está no catálogo (`permission`) e é checada no serviço, não na tela.

## Onde aparece

- `/admin/promocoes/[id]` — pausar, reativar, encerrar, cancelar agendamento, descartar.
- `/admin/promocoes/nova` e `/editar` — prévia de impacto + acks antes de publicar.
- `/admin/precos/[offerId]` — painel de "Alterar preço".
- `/admin/produtos/[id]` — painel de publicar/tirar da loja.
- `/admin/pos-venda/[id]` — cancelamento e estorno (irreversíveis, confirmação dupla).
