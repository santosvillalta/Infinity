# R-102 — evidências

- `before.log`: `tests/db/r102-quote-accepted-values.test.ts`, escrito ANTES, sobre o código do PR #37 (`5757976`) → **6 de 6
  falham**: no orçamento aceito, preço, quantidade, itens, desconto e frete mudavam; não havia como reabrir um aceito; não
  havia foto do aceite; a conversão usava os valores atuais sem conferir; a aprovação passava com o total visto antigo; a
  action não exigia o total visto.
- `after.log`: depois da implementação → o arquivo do R-102 e as suítes de orçamento (uma por vez, no Windows).
- Capturas (painel do orçamento aceito: valores travados, aviso e "Reabrir para análise"; mensagem ao cliente quando os
  valores mudaram com a página aberta) vão para o dono pela coordenação; não ficam no repositório.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a
referência. Caminhos locais trocados por `<repo>`.
