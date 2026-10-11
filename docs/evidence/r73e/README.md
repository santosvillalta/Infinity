# R-73(e) — evidências

- `before.log`: `tests/db/r73e-quote-shipping-before-send.test.ts`, escrito ANTES, no código da `main` `a3d563c` → **2 falhas**
  (o envio sem frete passava; apagar o frete depois do envio passava). Os 2 testes de controle (frete 0 ou com valor envia;
  antes do envio, apagar o frete continua possível) já passavam.
- `after.log`: o mesmo arquivo e as 9 suítes de orçamento que enviam orçamento (fixtures passam a definir o frete antes do
  envio) depois da implementação → **110/110**. Suíte completa local: 1596/1602 — as 6 falhas são do ambiente Windows (2 do
  `ops.test.ts`, já conhecidas; 4 testes de rollback de migration que estouram 5 s), nenhuma de orçamento.
- Capturas do painel (computador e celular: dica do campo, "não definido" no resumo, aviso acima do botão e a mensagem do
  servidor ao tentar enviar sem frete) foram para o dono pela coordenação; não ficam no repositório.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a
referência. Caminhos locais trocados por `<repo>`.

## Revisão independente do PR #37 (A1, A5 e a data da validade)
- `review-before.log`: os testes novos rodando no `5ada89d` → **4 falhas**: a corrida das duas abas (o envio passava com o
  frete apagado), a auditoria do frete apagado (registrava o valor anterior) e os 2 da data (helper inexistente; o campo do
  painel usava o dia em UTC).
- `review-after.log`: depois das correções → os 12 arquivos (9 suítes de orçamento + o `r73e-…test.ts` + 2 de data): **117/117**.
