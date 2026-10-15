# Aviso de venda por e-mail para o dono (e de novo pedido de orçamento/manutenção)

Pedido do dono (15/10/2026), inspirado no e-mail "Prepare o pacote e imprima a etiqueta" do Mercado Livre. Toca o **evento de
pagamento** (o aviso sai no mesmo ponto em que o pedido vira pago) → rito completo: este documento (impacto, falhas e rollback)
vem **antes** do código; teste antes; revisão independente; capturas do e-mail em `coordenacao/capturas/aviso-venda/`.

## 1. O que o dono recebe

- **Venda** — assunto `Nova venda nº N — prepare o pacote e despache até DD/MM` (sem prazo configurado: `Nova venda nº N —
  prepare o pacote`). Corpo:
  - cada item com **foto** (a mesma regra de foto do painel e da loja — `PRODUCT_THUMB_SELECT`/`toThumb`; endereço público do
    site; sem foto, um quadro "sem foto"), nome, opção/pacote, quantidade, preço unitário e total da linha;
  - total do pedido; frete escolhido (serviço/transportadora, como gravado no pedido);
  - destino **só cidade/UF** (nome, endereço, telefone, e-mail e documento do cliente ficam no painel);
  - botão **"Ver pedido no painel"** → `/admin/pedidos/[id]` (exige login).
  - Prazo de despacho: a MESMA regra do painel (`shipDeadline` do `insights.service`, exportada — sem duplicar): data do
    pagamento + o maior prazo de despacho dos produtos (ou o padrão da loja), em dias úteis.
- **Novo pedido de orçamento / manutenção** (opção ligada por padrão) — assunto `Novo pedido de orçamento nº N` ou `Novo
  pedido de manutenção nº N`. Resumo SEM dado sensível: itens do catálogo com quantidade; item descrito pelo cliente aparece
  como "item descrito pelo cliente" (o texto livre não vai); manutenção: os grupos de defeito marcados e quantas fotos;
  nunca nome, e-mail, telefone, documento ou mensagem. Botão "Ver no painel" → `/admin/orcamentos/[id]`.
- Layout: `renderEmail` (a UI/UX vai trocar o layout de todos os e-mails para a identidade da loja; este herda).

## 2. Configuração (painel → Empresa)

- **"E-mail para avisos de venda"** (`notifications.owner_email`): vazio = **não envia** nada; a prontidão avisa (WARNING).
- **"Avisar também novos pedidos de orçamento e manutenção"** (`notifications.owner_quote_requests`): ligado por padrão.
- As duas chaves entram no seed (bancos novos) e são criadas na primeira gravação se faltarem (bancos existentes: o seed só
  cria o que falta, nunca sobrescreve).

## 3. Quando sai (e quando não)

| Situação | Aviso de venda? |
|---|---|
| Pagamento aprovado e liquidado com estoque (`applyPaymentStatus` → `settlement.moved`, sem falta de estoque) | **sim** — no mesmo ponto em que sai o "pagamento aprovado" ao cliente |
| Pago, mas faltou estoque (exceção "pago sem estoque") | **não** (o caso aparece no Centro de atenção); sai quando a exceção é resolvida com o estoque alocado — de novo o mesmo ponto do e-mail ao cliente |
| Aguardando pagamento, cobrança pendente/em análise, cancelado | não |
| Reprocessamento do mesmo pagamento (webhook repetido, job, reparo) | não sai outra vez (uma vez por pedido) |
| E-mail do dono vazio no momento da venda | não (nada fica na fila) |

Pedido de orçamento/manutenção: só os pedidos PÚBLICOS (site: orçamento e manutenção), uma vez por orçamento; o que a equipe
cria pelo painel não gera aviso.

## 4. Como funciona

- Reaproveita a **fila de avisos** que já existe (`notification_deliveries`, Etapa 26): `event_key` ÚNICO (`owner.sale:<pedido>`,
  `owner.quote_request:<orçamento>`) → no máximo um aviso por evento; envio com "claim" atômico; falha recuperável
  (`send_failed`, `not_configured`) volta pelo job `retry-notifications` (até 4 tentativas, sem duplicar o que já saiu).
- O aviso entra na fila **depois do commit** do pagamento (junto da chamada do e-mail ao cliente), em `try/catch`: **falha no
  aviso nunca afeta o pedido, o pagamento ou o estoque**. Nada muda na transação do pagamento.
- O conteúdo é montado na hora do envio, lendo o estado do pedido (nada de dado pessoal guardado na fila).

## 5. Impacto

- **Código:** `src/modules/notifications/owner-notices.ts` (enfileirar + montar), `deliveries.service.ts` (a entrega passa a
  montar também estes modelos), `payments.service.ts` e `payment-exceptions.service.ts` (uma linha, junto do e-mail ao
  cliente), `quotes.service.ts` (`requestPublicQuote`) e `maintenance.service.ts` (uma linha depois de criar),
  `store-settings.service.ts` + tela Empresa (os dois campos), `prisma/seed/seed.ts` (as duas chaves), `ops/readiness.ts`
  (item da prontidão), `insights.service.ts` (`shipDeadline` exportada).
- **Sem migration.** Sem mudança em pedido, pagamento, estoque ou na tela do cliente.
- **Telas:** Empresa (dois campos novos) e os e-mails (capturas).

## 6. Cenários de falha

| Cenário | Resultado |
|---|---|
| Webhook duplicado / job + webhook ao mesmo tempo | só um processo liquida (lock do pedido); e mesmo chamado duas vezes, a chave única deixa um aviso |
| Provedor de e-mail fora | aviso `failed/send_failed`; o job tenta de novo; o pedido segue normal |
| Queda entre o commit do pagamento e o enfileiramento | o aviso daquela venda não sai (o pedido aparece em "Operação de hoje" do mesmo jeito) — aceitável para um aviso; nada é perdido do pedido |
| E-mail do dono apagado depois de a venda entrar na fila | a entrega falha `no_recipient` (não repete) |
| Pedido estornado/cancelado depois do aviso | sem e-mail extra (o painel mostra) |
| Dado pessoal | só cidade/UF; nome, endereço, contato e documento ficam no painel |
| Texto livre do cliente no orçamento | nunca vai no e-mail |

## 7. Rollback

- **Sem deploy:** apagar o campo "E-mail para avisos de venda" (nada mais entra na fila); desligar a opção de orçamentos.
- **Com deploy:** reverter o PR (sem migration; as linhas de entrega antigas ficam inertes).

## 8. Testes (escritos antes do código)

- **Puros:** assunto com e sem prazo; corpo com foto/sem foto, opção, quantidade, preços, total, frete, só cidade/UF (sem nome,
  endereço, telefone, e-mail, documento); link do painel; resumo do orçamento sem texto livre e sem contato.
- **Banco:** venda paga → UM aviso para o e-mail configurado (com o prazo da regra do painel); reprocessar o pagamento → nenhum
  segundo; sem e-mail configurado → nada; pedido aguardando pagamento / pagamento pendente → nada; pago sem estoque → nada, e
  sai ao resolver a exceção; **provedor fora → o pagamento e o pedido ficam iguais** e a entrega fica `failed` (o job tenta
  de novo); pedido público de orçamento e de manutenção → um aviso cada; opção desligada → nada; orçamento criado pela equipe →
  nada; a tela Empresa salva os dois campos (e cria a chave se faltar); prontidão avisa sem o e-mail.

## 9. Implementação e evidência

- Ordem: este documento (`15a7f17`) → testes (`79e3a45`) → **antes** → código → **depois**
  ([`docs/evidence/aviso-venda/`](../evidence/aviso-venda/README.md)).
- `renderEmail` ganhou dois parâmetros opcionais — `footer` (o mesmo do PR #62) e `extra` (bloco já escapado, aqui os itens com
  foto) — sem mudar os e-mails que já existem.
- Manutenção sem foto: "sem fotos".
