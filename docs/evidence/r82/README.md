# R-82 — evidências
- `before.log`: `tests/db/r82-ip-followup.test.ts` no código da `main` `a401ea6` → 4 falhas: `adminLoginContext` não existe; o
  `authorize` monta o contexto à mão; a auditoria de login barrado grava `after.limit = "203.0.113.70"` (o IP da cauda, com
  `ip: null`) e `"admin-login-conta"`. Passam já antes, por serem cobertura nova de comportamento correto: o guarda por nome
  literal (o teste prova que o guarda antigo deixava passar os 6 desvios) e os 4 testes de limite do checkout.
- `after.log`: o mesmo arquivo depois da correção → 10/10.
