# R-83 a R-86 — evidências

- `before.log`: `tests/db/production-blockers.test.ts` (escrito ANTES, commit `ad6c5e1`) rodando contra o código da `main` `df99680`
  (com o #30) → **9 de 10 falham** (as regras e os gates não existem; o único que passa é "produção com tudo certo → não
  encerra", que já valia).
- `after.log`: o mesmo teste depois da correção → **10/10**.
- `review-fixes.log`: achados 4 e 5 da revisão independente do PR #33 — o teste novo (valor trivial recusado; espaço ou quebra
  de linha nas pontas aceitos, como o app usa) falha no `runtime-env.ts` revisado (`9f660c6`) e passa depois (11/11).
- `boot-proof.log`: prova real com `next build` e depois `next start`, com `NODE_ENV=production` e política de IP válida
  (`x-real-ip`), salvo onde indicado:
  - `AUTH_SECRET` do `.env.example`, o mesmo com sufixo (40 caracteres), `APP_ENCRYPTION_KEY="x"` ou de 16 bytes → o processo
    encerra com código 1 em ~2 s e a mensagem `[R-85]` diz a variável, sem o valor; o `/api/health` nunca responde;
  - sem política de IP e com segredo curto → as duas mensagens (`[R-52]` e `[R-85]`), código 1;
  - segredos fortes → sobe, 200;
  - `APP_ENV=staging-demo` (demonstração local) sem política e com o segredo de exemplo → sobe, 200 (fora de produção nada muda).
  O modo standalone (`node .next/standalone/server.js`, o da imagem Docker) não foi gerado neste Windows: o Next tomou o
  repositório pai como raiz do build, por causa do lockfile dele. O mesmo gancho já foi provado em standalone no R-52, em Linux.
  Segredos fortes gerados na hora (`openssl rand`), nunca escritos no log; caminhos locais trocados por `<repo>`.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a referência.
Comando da prova: `scratchpad/r85-proof.sh` (fora do repositório; o essencial está acima e no log).
