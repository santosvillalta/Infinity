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

## Revisão do delta `c8b077b..0ce6c26` (achado 1, ALTA, e testes pedidos) e conferência `0ce6c26..db71aa4`
- `delta-before.log`: o arquivo de teste ATUAL (com as asserções do desbloqueio e os testes pedidos na conferência) rodando
  sobre o código do serviço do `0ce6c26` → **4 falhas**, todas de asserções do delta:
  - "sem oráculo nos logins seguintes": alvo `[novo, novo, novo, limited]` × controle `[novo, reaproveitou, …]`;
  - "tetos separados" e a asserção nova do "sem oráculo de orçamento pelo login": códigos de consulta travavam o código de
    confirmação;
  - "desbloqueio antecipado": operador igual a uma finalidade era aceito.
  Os demais testes novos já passavam (comportamento correto; agora provam o que dizem).
- `delta-after.log`: depois das correções → **26/26**.
- **Mutação** (conferência, achado 3): sem a trava por endereço na emissão (`lockIssueScope` em `issueCode`), o teste
  "finalidades DIFERENTES ao mesmo tempo na fronteira" falhou nas 3 rodadas (21 códigos em vez de 20); com a trava, passa.
  O teste antigo da fronteira (uma finalidade só) passava mesmo sem ela.
