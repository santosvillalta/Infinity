# Aviso de venda por e-mail para o dono (e de novo pedido de orçamento/manutenção)

Pedido do dono (15/10/2026), inspirado no e-mail "Prepare o pacote e imprima a etiqueta" do Mercado Livre. Toca o **evento de
pagamento** (o aviso sai no mesmo ponto em que o pedido vira pago) → rito completo: este documento (impacto, falhas e rollback)
vem **antes** do código; teste antes; revisão independente; capturas do e-mail em `coordenacao/capturas/aviso-venda/`.

> **Fila de envio (R-241):** o aviso que já saiu não sai de novo quando a gravação de "enviado" falha, o provedor recebe uma chave de idempotência, e o aviso de venda (junto com o "pagamento aprovado" do cliente) é gravado logo DEPOIS do commit do pagamento (um problema no aviso nunca segura nem desfaz o pagamento) — se a gravação ou o envio falharem, ou o processo cair, o job grava o que faltou e cumpre por até 48 h. Ver `AVISOS_FILA_DE_ENVIO.md`.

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

- **"E-mail para avisos de venda"** (`notifications.owner_email`): vazio = **não envia** nada; a prontidão avisa (WARNING). **Destino de reserva dos alertas de segurança (#70):** enquanto o campo "E-mail para alertas de segurança" estiver vazio, com marcador ou inválido, é este e-mail que recebe os alertas. Por isso (M-1 do Revisor) `updateOwnerNoticeSettings` **recusa esvaziar** este e-mail quando o campo de alertas não tem um e-mail válido — a mesma regra, espelhada, que o #70 já aplica ao campo de alertas. Trocar por OUTRO e-mail válido pode. Teste: `tests/db/owner-sale-notice.test.ts` ("M-1 do Revisor"); `before-m1-reserva.log` falha, `after-m1-reserva.log` passa. **Rollback:** reverter o commit (volta a poder esvaziar).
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

## 10. Migração para o layout único do #68 (17/10/2026) — escrito antes do código
**O que muda.** O #68 (identidade da Infinity em todos os e-mails) **retirou o `extra`** (HTML cru) do `renderEmail`: nenhum arquivo de
`src/modules` monta `<p>`/`<table>` à mão (teste `email-single-layout.test.ts`). Por isso o aviso de venda e o de novo pedido
de orçamento/manutenção passam a descrever o conteúdo em **blocos** (`items` com foto, valor unitário e total; `facts`; `totals`; botão),
no layout e com os **textos explicativos** do #68. O assunto, o gatilho, a fila, a regra do prazo e os dados que vão (ou não) no e-mail
**não mudam**.

**Textos (nada inventado).** Cada aviso diz: o que aconteceu ("Pagamento confirmado"), o que fazer agora (separar, embalar e registrar o
envio no painel; o cliente só recebe o aviso de envio quando o pedido for marcado como enviado), de onde vem o prazo (o prazo de despacho
do produto, ou o padrão da loja, em dias úteis a partir do pagamento — a frase some quando não há prazo), por que não vêm os dados do cliente
(ficam no painel) e onde ver (o botão). Nenhum número digitado à mão.

**Segurança.** O destinatário é o dono: o e-mail sai **sem os contatos de Empresa** no rodapé (`loadEmailBrand({ contacts: false })`, a mesma
regra do R-121 e dos alertas do #70: o WhatsApp/e-mail de Empresa não têm o que fazer num aviso interno e um atacante que os troque não os
faz aparecer ali). Foto só do próprio site ou da origem pública de imagens configurada (S3/R2); botão só do próprio site; tudo escapado pelo
layout. O texto livre do cliente (orçamento) continua fora.

**Impacto e falhas.** Só apresentação de dois e-mails internos; sem migration, sem mudança em pedido, pagamento, estoque ou tela do cliente. Falha
de montagem = a entrega fica `failed` (código, sem destinatário) e o job de reenvio tenta de novo; nunca toca o pedido. Os testes que comparavam
o HTML cru de `extra` passam a comparar o texto e o HTML escapado; os que usavam um domínio fixo (`loja.exemplo.com`) passam a usar
`env.NEXT_PUBLIC_SITE_URL` (o layout descarta botão e imagem de outra origem — regra, não bug).

**Rollback.** Reverter o commit desta migração devolve o `extra`, que só existe antes do #68; com o #68 na `main` o rollback é voltar o PR inteiro (sem migration).

## 11. Reautenticação do e-mail dos avisos (N-1 da revisão do #64, na junção com a `main` `64a0c07` — 2FA do #69)
O "E-mail para avisos de venda" recebe **cada venda paga** (itens, total, frete, cidade/UF): quem o trocar lê os pedidos. Por isso
`store.owner_notices` tem `stepUp: true` em `config/admin-actions.ts`, `saveOwnerNoticesAction` chama `await requireStepUp(u, fd, "store.owner_notices")`
como **primeira espera** e a seção da tela Empresa mostra o campo do código (`<StepUpField id="su-avisos">`); as duas listas do
`admin-step-up.test.ts` (chaves e actions críticas) incluem a chave e a action — o teste estático reprova toda chave `store.*` sem `stepUp`
ou `stepUpExempt`. Sem 2FA ativo na conta o campo manda ativar em Segurança. **Rollback:** reverter o commit (volta a salvar sem o código).
Teste antes/depois: `docs/evidence/aviso-venda/before-n1-stepup.log` (3 falhas) e `after-n1-stepup.log`.
