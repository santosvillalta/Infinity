# R-83 a R-86 — evidências

- `before.log`: `tests/db/production-blockers.test.ts` (escrito ANTES, commit `ad6c5e1`) rodando contra o código da `main` `df99680`
  (com o #30) → **9 de 10 falham** (as regras e os gates não existem; o único que passa é "produção com tudo certo → não
  encerra", que já valia).
- `after.log`: o mesmo teste depois da correção → **10/10**.
- `boot-proof.log`: prova real com `next build`, depois `next start` e `node .next/standalone/server.js` (o comando da imagem
  Docker), com `NODE_ENV=production` e política de IP válida (`x-real-ip`):
  - `AUTH_SECRET` de exemplo (`change-me…`), curto, ou `APP_ENCRYPTION_KEY` inválida → o processo encerra com código 1 e a mensagem
    `[R-85]` que diz a variável, sem o valor; o `/api/health` nunca responde;
  - segredos fortes → sobe;
  - `APP_ENV=staging-demo` (demonstração local) com segredo de exemplo → sobe (fora de produção nada muda).
  Segredos fortes gerados na hora (`openssl rand`), nunca escritos no log; caminhos locais trocados por `<repo>`.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a referência.
Comando da prova: `scratchpad/r85-proof.sh` (fora do repositório; o essencial está acima e no log).
