# Handoff da sessão UI/UX (11/10/2026)

> [Índice da documentação](../../README.md) › **Histórico** › Coordenação

> **Registro histórico (sanitizado em 16/10/2026).** Estado dos PRs de interface e armadilhas do ambiente Windows. Cópia de um documento de trabalho da coordenação: ids de sessão, links de artefatos do claude.ai e caminhos locais foram removidos (`<local>`, `<sessão>`); o conteúdo técnico e as decisões ficam. Não se reescreve — o estado vivo está em [`CURRENT_STATE.md`](../../00-comece-aqui/CURRENT_STATE.md) e [`NEXT_STEPS.md`](../../00-comece-aqui/NEXT_STEPS.md).

Handoff da sessão de UI/UX. O #44 e o #45 já estavam incorporados e com push, então não comecei nada novo nesta rodada. Não fiz merge de nenhum PR.

**Estado dos PRs**

| PR | SHA | Branch | Estado |
|---|---|---|---|
| #44 | `b0c6e5e535091cb98d1579db0d0264ae4364f916` | `claude/block-placeholder-publish` | Aberto, com a `main` `9f5b0d1` incorporada. Conflito no `produtos/page.tsx` resolvido mantendo o #40, o #41 e o #44. Banco 166 de 166, navegador 51 de 51. Falta o CI. |
| #45 | `d8131bccb7402989120b934dd76e5a6f1367b2e5` | `claude/placeholder-brand-offer` | Aberto, base no #44, com o #44 já mesclado dentro (sem conflito). Banco 105 de 105. Quando o #44 entrar, falta trocar a base para `main`. |
| #54 | `350f6069bbd60d1240245dd7a5e0853c640661f5` | `claude/uiux-account-photos-next-action` | Aberto: itens 1 e 2 já feitos, a partir da `main` `9f5b0d1`. Capturas antes/depois em <link de artefato removido> Faltam o "sim" do dono por item e a revisão independente. |

**Sem push:** nada. Apaguei a branch local `claude/r88-unlock-codes-button` (`65d9228`), que tinha ficado obsoleta depois que o #50 entrou. Pelo git, não há mais nenhum commit sem push.

**O que ainda existe da minha parte**
- **Servidores:** todos parados; as portas 3290 a 3299 estão livres.
- **Container `infinity-uiux-pg`** (porta 5441): bancos `infinity_store_test` (testes de banco e E2E) e `uiux_shots_test` (capturas, dados fictícios). Pode ficar para a sessão nova ou ser removido.
- **Worktree `.claude/worktrees/quirky-hugle-10bdcb`**, parada na branch do #54, com pastas geradas: `.next`, `e2e-artifacts`, `storage/uploads-e2e`.
- **Scratchpad desta sessão:** scripts `run-one.sh` e `run-suite.sh`, `bin/psql`, e `shots/` com os scripts de servidor, de captura e de preparo do banco, mais as imagens.

**O que falta da prévia**
1. Itens 1 e 2: feitos no #54. Falta só a aprovação do dono, a revisão e o merge.
2. Atalhos de data na lista de pedidos. Precisa do #42 na `main`; o `civilDayBounds` e o `endOfStoreDay` dele já aparecem no `src/lib/dates.ts` da `main` atual, mas confira o estado do #42. Reaproveitar `src/components/admin/date-shortcuts.ts`, que veio no #41.
3. Item 6, estilo único de link no painel: são 251 ocorrências em 38 arquivos. Vai num PR próprio e por último, depois que o resto entrar.

**Armadilhas**
- **Playwright no Windows:** o `webServer` não roda no `cmd.exe`. Use servidor externo com `E2E_BASE_URL` (por exemplo, o `run-one.sh` do scratchpad).
  - Exporte `AUTH_SECRET`, `APP_ENCRYPTION_KEY` e `NEXT_PUBLIC_SITE_URL` (o host precisa bater com o do teste); sem eles, falha tudo.
  - Suba com `-H "::"`, confira o PID dono da porta antes de cada suíte e mate só o seu.
- **Build:** precisa de `DATABASE_URL` definido, senão falha ao coletar a página `/api/health`. No fim, o erro `EPERM` de symlink no standalone é esperado no Windows; o build vale.
- **`reset.sh`:** precisa de `psql` no PATH. Às vezes o Postgres fecha a conexão no meio do seed (`P1017`); repetir resolve.
- **Prisma:** rode `prisma generate` ao trocar de branch com schema diferente, senão o typecheck acusa erro. Rode `prisma migrate deploy` no banco de testes quando entrar migration nova.
- **Testes de banco:** com muitos arquivos juntos, o `beforeAll` estoura 10 s; use `--hookTimeout=60000`. Nunca rode teste de banco ao mesmo tempo que o reset do E2E, porque o banco é o mesmo.
- **Fixtures:** produtos com marca provisória quebram a regra de publicação do #44. Para publicar dado legado, use `tests/db/helpers/legacy-publish.ts`; o `prepare-preview` publica sem a marca.
- **Capturas:**
  - Em celular, capture só a área visível: a captura de página inteira deixa o cabeçalho e a barra fixos no meio da imagem.
  - Use o mesmo `AUTH_SECRET` no preparo do banco e no servidor quando o dado depender de HMAC (como o teto de tentativas do R-88).
  - Os pedidos 16 e 17 do fixture têm cancelamento pedido.
- **Edição:** vários arquivos são CRLF; substituição com `node`/`sed` falha em silêncio, então prefira a ferramenta de edição. Desfaça a mudança que o servidor de desenvolvimento faz no `tsconfig.json` antes de cada commit.
- **Caminhos:** o Node não lê o `/tmp` do Git Bash; use caminhos do Windows (`cygpath -w`).
- **Worktree de outra sessão:** uma branch aberta em outro worktree não dá checkout. Trabalhe em HEAD destacado a partir do remoto e dê push com `HEAD:branch`, sem forçar.
- **Conflitos no `docs/README.md`:** são frequentes; mantenha as duas linhas.

Parei aqui.
