# R-102 — evidências

- `before.log`: `tests/db/r102-quote-accepted-values.test.ts`, escrito ANTES, sobre o código do PR #37 (`5757976`) → **6 de 6
  falham**: no orçamento aceito, preço, quantidade, itens, desconto e frete mudavam; não havia como reabrir um aceito; não
  havia foto do aceite; a conversão usava os valores atuais sem conferir; a aprovação passava com o total visto antigo; a
  action não exigia o total visto.
- `after.log`: o teste do A2 falhando ANTES da correção; depois, o arquivo do R-102 (**7/7**) e as suítes de orçamento, uma por
  vez (admin-flow 8, checkout-pro 2, review-fixes 11, quotes 9, sec01 25 + 30, email-lookup 13, R-73(e) 6, R-72 4,
  checkout 13, ações 2, validade 2); E2E de orçamento **7/7**. `typecheck` e `lint` sem erros; `build` compila (só o `EPERM`
  de link simbólico do Windows na etapa `standalone`).
- Capturas (painel do orçamento aceito: valores travados, aviso e "Reabrir para análise"; mensagem ao cliente quando os
  valores mudaram com a página aberta) vão para o dono pela coordenação; não ficam no repositório.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a
referência. Caminhos locais trocados por `<repo>`.
