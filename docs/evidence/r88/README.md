# R-88 — evidências

- `before.log`: `tests/db/r88-code-attempt-cap.test.ts` (escrito ANTES, commit `c815c6d`) na `main` `f7c6f5a` → **13/13 falham**
  (código certo ainda vale depois de 10 erradas; e-mail que não é o dono nunca chega ao teto; 25 códigos/dia por endereço;
  login emite código a cada vez; a tabela da contagem não existe).
- `after.log`: o mesmo arquivo depois da correção → **14/14** (o 14º caso, desbloqueio antecipado auditado, veio com a
  implementação).
- Capturas da mensagem (computador e celular, "Meus pedidos" e "Esqueci minha senha") foram para o dono pela coordenação; não
  ficam no repositório.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a
referência. Caminhos locais trocados por `<repo>`.

## Revisão independente do PR #34 (achado 1, ALTA, e testes pedidos)
- `review-before.log`: o arquivo de teste atualizado rodando no código revisado (`c8b077b`) → **4 falhas**: os dois testes
  "sem oráculo pelo login" (A1/A2 da sonda do revisor: `limited` × `unverified`) e os dois do desbloqueio (operador/cliente
  na auditoria; liberar o teto de envio). Os outros 5 testes novos já passavam (comportamento correto, sem prova antes).
- `review-after.log`: depois da correção → **21/21**.

## Revisão do delta `c8b077b..0ce6c26` (achado 1, ALTA, e testes pedidos)
- `delta-before.log`: o arquivo de teste atualizado rodando no `0ce6c26` → **2 falhas**: "sem oráculo nos logins seguintes"
  (4 logins carregando o bilhete devolvido; o alvo troca o bilhete a cada login) e "tetos separados" (códigos de consulta
  travavam o código de confirmação). Os testes reescritos do achado 6 ("bilhete vencido", "fronteira") já passavam
  (comportamento correto; agora provam o que dizem).
- `delta-after.log`: depois da correção (tetos separados) e dos BAIXA 2 e 3 (desbloqueio) → **24/24**.
