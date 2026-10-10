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
A trava `FISCAL` da prontidão (fica BLOQUEADA até a confirmação do Sebrae e o Stage 27), valores, pedidos, pagamentos,
estoque, outros e-mails.

## Impacto e rollback
- **Impacto:** só leitura das configurações já existentes; nenhum dado gravado. Texto novo em 4 telas/e-mail → aprovação visual
  do dono (computador e celular) antes do merge.
- **Rollback:** reverter o PR (sem migration, schema nem dado).

## Testes (antes da implementação)
`src/lib/__tests__/fiscal-notice.test.ts`: com WhatsApp, o texto cita os dois caminhos e o link do WhatsApp; sem WhatsApp, só
a página de Atendimento, sem "WhatsApp" e sem link vazio; o e-mail "Pedido recebido" traz a linha (texto e HTML) e os outros
avisos do pedido não.
