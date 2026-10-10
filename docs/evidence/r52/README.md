# R-52 — evidências

- `before.log`: `src/lib/__tests__/r52-production-ip-policy.test.ts` no código da `main` `a401ea6` → falha (a regra e o gancho não existem).
- `after.log`: o mesmo teste depois da correção → 10/10.
- `boot-proof.log`: prova real com `next build`, depois `next start` e `node .next/standalone/server.js` (o comando da imagem
  Docker), com `NODE_ENV=production`:
  - **antes** (`main` `a401ea6`), sem `APP_ENV` e sem `CLIENT_IP_SOURCE` → sobe, `/api/health` 200;
  - **depois**, sem política (ausente ou `none`) → o processo encerra com código 1 em ~1 s, com a mensagem, e o `/api/health` nunca
    responde (`next start` e standalone);
  - **depois**, com `x-forwarded-for` (`next start`) ou `x-real-ip` (standalone) → sobe, 200;
  - **depois**, `APP_ENV=staging-demo` (demonstração local) ou `APP_ENV=e2e` sem política → sobe, 200.
  Segredos gerados na hora (`openssl rand`), nunca escritos no log; caminhos locais trocados por `<scratch>`/`<repo>`.

Comando: `scratchpad/r52-proof.sh` (fora do repositório; o essencial está acima e no log).
