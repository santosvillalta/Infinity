# Nota fiscal sob pedido — aviso na loja

> [Índice da documentação](../README.md) › **Funcionalidades**

> Pedido do dono (10/10/2026, pela coordenação): "pode colocar o aviso de nota fiscal na loja". Branch
> `claude/fiscal-notice-on-request`. Só texto e tela: nenhuma regra de negócio, pedido, pagamento ou estoque muda.

## Contexto
O dono é MEI e vende para pessoa física. Pela LC 123/2006 art. 26 §1º e pela Resolução CGSN 140/2018 art. 106, o MEI é
dispensado de emitir documento fiscal para consumidor final pessoa física e é obrigado quando o destinatário tem CNPJ. Quando
o cliente pede, o caminho seguro é emitir: o dono emite à mão. A loja não emite nota automática (R-39, Stage 27).

## O que muda
Uma linha curta, que não promete nota automática:

> "Nota fiscal: emitimos quando você solicitar. Precisa? Peça pelo WhatsApp ou na página de Atendimento, informando o número
> do pedido."

- Sem WhatsApp configurado no painel, a linha cita só a página de Atendimento (`/institucional/contato`): nunca um link vazio.
- O contato vem das configurações da loja (`storeContact`, o mesmo do botão flutuante do WhatsApp), agora em
  `src/modules/settings/store-contact.ts` (o catálogo reexporta; nenhum chamador muda).
- Texto único em `src/lib/fiscal-notice.ts`; componente `src/components/store/fiscal-notice.tsx`.

Lugares:
1. revisão final do checkout, na caixa "Valores", abaixo do total;
2. página do pedido (`/pedido/[id]`), abaixo do total;
3. e-mail "Pedido N recebido" (texto e HTML; links absolutos);
4. página de Atendimento (`/institucional/contato`): um bloco "Nota fiscal" que aponta para os canais da própria página.

## O que NÃO muda
A trava `FISCAL` da prontidão (desde 15/10/2026, BLOQUEADA até a declaração da nota emitida à mão — `docs/07-lancamento/NF_EMITIDA_A_MAO.md`), valores, pedidos, pagamentos,
estoque, outros e-mails.

## Impacto e rollback
- **Impacto:** só leitura das configurações já existentes; nenhum dado gravado. Texto novo em 4 telas/e-mail → aprovação visual
  do dono (computador e celular) antes do merge.
- **Rollback:** reverter o PR (sem migration, schema nem dado).

## Testes (antes da implementação)
`src/lib/__tests__/fiscal-notice.test.ts`: com WhatsApp, o texto cita os dois caminhos e o link do WhatsApp; sem WhatsApp, só
a página de Atendimento, sem "WhatsApp" e sem link vazio; o e-mail "Pedido recebido" traz a linha (texto e HTML) e os outros
avisos do pedido não.

## Aprovação visual
O dono viu as capturas (revisão da compra no computador com WhatsApp; página do pedido no celular sem WhatsApp; página de
Atendimento) e respondeu **"sim"** (10/10/2026, registrado no PR #35 pela coordenação). A aprovação cobre a correção MÉDIA-1
abaixo, que não muda o texto visível.

## Revisão independente (10/10/2026, Sonnet 5.5, SHA `a8f417b`)
Veredito: **CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR** (2 MÉDIA; nenhum BLOQUEANTE/ALTA). Comentário no PR #35. Destino de cada
achado:

| # | Sev. | Achado | Destino |
|---|---|---|---|
| 1 | MÉDIA | no checkout, "página de Atendimento" abria na MESMA aba: o cliente perdia o pedido em andamento | **corrigido**: `FiscalNotice` com `newTab` no checkout (`target="_blank" rel="noopener"` + "(abre em nova aba)" para leitor de tela); na página do pedido, mesma aba. Teste do componente (`src/components/store/__tests__/fiscal-notice.test.ts`) e asserção no E2E do checkout |
| 2 | MÉDIA | `storeContact()` fora do `try/catch` do envio: configurações fora do ar calavam o "Pedido recebido" sem rastro | **corrigido**: `storeContact().catch(() => null)` — o e-mail sai sem o WhatsApp, com a página de Atendimento. Teste de banco em `tests/db/orders.test.ts` (configurações lançando → e-mail enviado, sem WhatsApp, `email.sent.order_placed` uma vez) |
| 3 | BAIXA | cobertura: colocação nas telas, fiação do e-mail, `esc` e HTML dos outros avisos sem teste | **parcial**: E2E (aviso na revisão e na página do pedido), teste de banco com o WhatsApp configurado e com as configurações fora do ar, teste do `esc` com `&`, `"` e `<`, HTML dos outros avisos sem a linha. O bloco da página de Atendimento segue sem teste → PR dos baixos |
| 4 | BAIXA | link do WhatsApp sem aviso de nova aba para leitor de tela; dois links próximos no celular | **corrigido** o aviso de nova aba; o espaçamento no celular fica para o PR dos baixos (muda a tela: aprovação do dono) |
| 5 | BAIXA | o texto diz "página de Atendimento" e a página se chama "Contato" | **PR dos baixos** (título da página: aprovação do dono) |
| 6 | BAIXA | bloco do Atendimento escrito à mão (só o final vem da fonte única); sem WhatsApp e sem e-mail, o visitante fica sem canal | **registrado**: no lançamento, ao menos WhatsApp ou e-mail configurado (`LAUNCH_READINESS.md`, G-SUPPORT) |
| 7 | BAIXA | R-39 sem menção ao aviso; o conteúdo jurídico depende do dono/contador | **corrigido**: linha no R-39 (o aviso NÃO fecha o R-39; a trava `FISCAL` continua); a confirmação do Sebrae segue com o dono |
| 8 | BAIXA | `orderEmailBody` no `notifications.service` faz o teste "sem banco" importar o banco; comentário do `seo.service` | comentário **corrigido**; mover o corpo do e-mail para módulo puro fica para o PR dos baixos |

**Conferência do delta `a8f417b..f99cbce` (Sonnet 5.5):** APROVADO COM RISCO RESIDUAL DOCUMENTADO (comentário no PR #35).
3 BAIXA: cobertura do caso com WhatsApp configurado (**corrigido**: teste de banco com o número configurado) e do bloco do
Atendimento (PR dos baixos); a falha de leitura das configurações não deixa rastro (um aviso no log só com o nome do erro →
PR dos baixos); os itens do PR dos baixos entram na fila do `CURRENT_STATE.md` no PR do R-88 (#34, item 11).

Evidência: `docs/evidence/nota-fiscal-sob-pedido/review-before.log` (o teste de banco e o do componente falham no `a8f417b`)
e `review-after.log` (19/19).
