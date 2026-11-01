# Acompanhamento da revisão do #188 (Arquiteto 18, 31/10/2026)

Revisão: `coordenacao/r188-revisao.md` (APROVADO COM RESSALVAS). Este PR vem DEPOIS do #188.

## O que muda
- **M-1:** migration `20261101130000_backorder_sale_exact_reservation` — `trg_movement_no_negative` só aceita o físico negativo na venda
  de reserva **ativa** e na quantidade **exata** (o que o serviço já faz). Rollback: `docs/rollback/20261101130000_backorder_sale_exact_reservation.down.sql`
  (ensaiado: `docs/evidence/arq18-acompanha-188/rollback-ensaio.log`).
- **B-3:** saída manual que deixaria o físico negativo responde com mensagem para o dono (antes: erro cru → "Erro inesperado"; ou "Só há -2").
- **B-4:** o teste do carrinho misto confere que a recusa é pelo estoque do item de prateleira.
- **B-5(a):** teste de abrir o Checkout Pro com reserva de encomenda vencida (realoca com a marca, prazo inteiro).
- **B-7:** consulta de produção 4 só com reservas ativas. **B-2:** ordem do rollback (deploy antes do `down.sql`) no doc do #188 e nos `down.sql`.
- **M-2 → R-188** registrado, **sem código** (código depois, pelo Arq 21: `docs/03-funcionalidades/R-188_KIT_ENCOMENDA_PECAS.md`): mexe no `cart.service.ts` (#184 do Arq 15). **B-1** (trava de saída em produto sob encomenda):
  decisão de comportamento, fica como está até o dono pedir. B-5(b-d) e B-6: sem ação.

## Cenários de falha
O pagamento (único caminho que grava `sale`) não muda; a migration só recusa vendas que o serviço nunca grava. Saída manual: continua
recusada, agora com mensagem. Nada muda em cobrança, estorno ou reserva.

## Testes
`tests/db/arq18-acompanha-188.test.ts` (5; antes: `before.log` com 3 falhas pelo motivo certo), `arq13f-encomenda-pagamento` 15/15,
`inventory` 14/14.

## Junto: acompanhamento da revisão do #189
Este PR também traz as ressalvas do `coordenacao/r189-revisao.md` (M-1, B-1 a B-4, B-6): ver
`docs/03-funcionalidades/R-180_R-181_RESERVA_VISITANTE_TOTAL_ZERO.md` §8. Base: o #189 já junto com o pacote #193 (#188 + #184).
