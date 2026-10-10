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
