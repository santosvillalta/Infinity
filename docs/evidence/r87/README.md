# R-87 — evidências

- `before.log`: `tests/db/r87-guest-orders.test.ts`, escrito ANTES, na `main` `a3d563c` → **11 de 12 falham**: o checkout sem
  login sobrescrevia nome, telefone e documento da conta, gravava o endereço e ligava o carrinho; nada marcava o pedido; a
  sessão da dona do e-mail abria a página pública e o pagamento; a conta recebia endereço, observação e documentos; não havia
  pós-venda pela permissão do pedido, motivo de troca, selo de arrependimento nem a coluna da migration. O 12º (o e-mail da
  conta aponta para "Minha conta") já passava.
- `after.log`: o mesmo arquivo depois da implementação, junto do `hardening.test.ts` (o teste de acesso à página do pedido
  afirmava que a conta dona abria pedido feito SEM login — exatamente o que o R-87 muda; agora: sem login → só a permissão
  do pedido; com a conta → a conta abre) → **23/23**. Suíte completa local: 1603/1610 — as 6 falhas restantes são do
  ambiente Windows (2 do `ops.test.ts`, já conhecidas; 4 testes de rollback de migration que estouram 5 s).
- Capturas (computador e celular: página do pedido sem conta com o formulário e a confirmação; conta com o pedido marcado;
  painel com o selo de arrependimento; texto do checkout) vão para o dono pela coordenação; não ficam no repositório.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a
referência. Caminhos locais trocados por `<repo>`.

## Revisão independente do PR #38 (M-1 a M-5 e BAIXA de código)
- `review-before.log`: os testes reforçados rodando no `e212486` → **7 falhas**: selo (dias do calendário e troca), preenchimento
  (ramo do orçamento e lógica invertida), padrão da coluna (`DEFAULT true`), rollback atômico, "Meus pedidos" redirecionando
  quem está logado, texto "com pagamento, envio e documentos" e a devolução sem conta (etiqueta e e-mail).
- `review-after.log`: depois das correções, suíte por suíte (R-87, `hardening`, pós-venda, conta, pedidos, orçamento → Checkout
  Pro, devoluções, anexos, concorrência, estornos). No Windows, rodar muitas suítes de banco num só processo estoura os 5 s
  dos testes (a máquina fica sem fôlego); uma por vez, todas passam. O CI Linux é a referência.
