---
name: infinity-windows-dev
description: Use when running, testing, capturing screenshots or managing worktrees of the Infinity Technology repository on the owner's Windows 11 machine (Git Bash/PowerShell, Docker Desktop, several Claude sessions in parallel). Lists the environment traps that already cost sessions time and tokens, and the safe way around each one.
---

# infinity-windows-dev

O PC do dono roda **várias sessões em paralelo**, mais o runner do CI e a demonstração local. Esta skill junta as armadilhas
do ambiente que já custaram tempo e tokens. Ela não muda regra nenhuma do projeto (essas ficam em `CLAUDE.md` e no
START_HERE).

## 1. Isolamento entre sessões (o mais importante)

- **Um worktree por sessão.** Não troque de branch na pasta principal do repositório. Se a branch estiver aberta no worktree
  de outra sessão, trabalhe em HEAD destacado e dê push com `git push origin HEAD:<branch>`, sem forçar.
- **Portas por faixa** (definidas pela coordenação): Arquiteto 3240–3259, IA 3260–3279, UI/UX 3290–3299. No CI do PC (até
  dois runners), o E2E sorteia uma porta livre de 20000 a 29999 e o Postgres do job usa uma livre de 30000 a 31999, na rede do
  host, só em 127.0.0.1 (`docs/00-comece-aqui/CI_LOCAL.md` §5); não use essas faixas. **Armadilha do Docker Desktop:** um contêiner
  `--network host` (o runner) **não** alcança em 127.0.0.1 a porta que o Docker *sorteia* para outro contêiner (`-p 5432`); só a
  fixa (`-p 55432:5432`) ou um serviço na própria rede do host. A demonstração usa a 3000. Antes de subir um servidor, confira quem está na porta e
  encerre **só o PID que você mesmo subiu**.
- **Banco de teste seu**, num container seu, com nome terminado em `_test`. Nunca rode duas suítes, ou suíte e reset do E2E,
  no mesmo banco ao mesmo tempo: isso gera falhas falsas.
- Rode **só as suítes afetadas**. A suíte completa é do CI. Com o Docker cheio, os testes de concorrência estouram o prazo; o
  CI usa `pnpm exec vitest run --testTimeout=30000 --hookTimeout=60000`.
- **Parar uma rodada em segundo plano não para o laço.** No Windows, encerrar a tarefa pode deixar vivo o `bash` do laço (e o
  `vitest` do arquivo atual), que segue para os próximos arquivos e faz `truncateAll` no mesmo banco no meio da rodada nova —
  falha falsa ("não encontrado", chave estrangeira violada no seed). Depois de parar, confira com
  `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*<seu worktree>*' }`, pare só os PIDs do seu worktree e
  encerre as conexões presas do seu banco (`pg_terminate_backend` filtrando pelo nome dele) antes de rodar de novo.

## 2. Git e caminhos

- Caminho longo: use `git -c core.longpaths=true worktree add …` em pasta curta (por exemplo, `~/Downloads/infinity/<x>`).
  A pasta de rascunho da sessão costuma passar de 260 caracteres.
- Git Bash converte caminhos sozinho: use `MSYS_NO_PATHCONV=1` em `git show "origin/main:caminho"` e em `docker … -v /var/...`.
  Com `gh api`, escreva o endpoint sem a barra inicial.
- **Apagar worktree:** se o `node_modules` dele for um atalho (junction), primeiro remova só o atalho (`cmd //c rmdir <pasta>`,
  **sem** `/s`) e depois rode `git worktree remove`. Do contrário, o `node_modules` verdadeiro pode ser apagado.
- Muitos arquivos estão em CRLF, e `sed` ou `node` falham em silêncio. Prefira a ferramenta de edição. Confirme com
  `git diff --check`.
- Não faça commit de `graphify-out/`.

## 3. Ferramentas

- Python não está no PATH. Use o Python instalado pelo `uv`, em
  `%APPDATA%\uv\python\cpython-3.14-windows-x86_64-none\python.exe`, com `-X utf8` (por exemplo, em
  `scripts/dev/check-doc-links.py`).
- `pnpm test --flag` não passa a flag ao Vitest. Use `pnpm exec vitest run --flag`.
- Ao trocar de branch com schema diferente, rode `prisma generate`. Com migration nova, rode `prisma migrate deploy` no banco
  de teste.
- `next build`: o erro `EPERM` de symlink no `standalone` é esperado no Windows, e o build vale. Defina um `DATABASE_URL`, senão
  a coleta da página `/api/health` falha.
- Ao esconder o valor de variáveis de ambiente num filtro (`sed`, `grep`), case o **nome inteiro** (`^PAT=`), nunca um prefixo. Um
  filtro que escondia valores trocou `PATH=` por `PAT=***` e gerou o alarme falso de um token `PAT` no runner (V-49).
- Falhas que só acontecem no Windows (não são defeito): dois testes de `tests/db/ops.test.ts` (regex `\n` × CRLF; `export.sh`
  sem `zip`).

## 4. Playwright e capturas

- No Windows, o `webServer` do Playwright não funciona no `cmd.exe`. Suba o servidor por fora e use `E2E_BASE_URL`, exportando
  `AUTH_SECRET`, `APP_ENCRYPTION_KEY` e `NEXT_PUBLIC_SITE_URL` (o host precisa ser igual ao do teste).
- Use a URL canônica `http://localhost:PORTA`. Com `127.0.0.1`, os formulários com checagem de origem recusam.
- `reset.sh` precisa de `psql`. Se o seed cair com `P1017`, repita.
- Para publicar produto de teste com marca provisória, use `tests/db/helpers/legacy-publish.ts`.
- Tela com mais de um formulário protegido (código do 2FA em Empresa): cada E2E mira o **seu** formulário (`#id`), não um
  `getByLabel` do código, que acha dois campos. O E2E só roda no CI (~45 min): quem acrescenta um campo de código numa tela já
  testada procura o `getByLabel` do código nos specs **antes** do push (V-47). Não afrouxe o teste de segurança para ele passar.
- **E2E de segurança pesado** (várias rodadas de argon2 e cadastro de 2FA, como "23B usuários") passou em 9,6 s e estourou 60 s com o PC
  carregado: dois runners em E2E ao mesmo tempo, mais sessões com banco (V-54). Falso vermelho por carga: espere a fila acalmar e repita a
  rodada; se falhar com o PC calmo, **não é lentidão**: investigue. Não afrouxe a asserção nem aumente o prazo global; `test.slow()` só no
  teste pesado, com a justificativa no código (#106). Com sessão pesada aberta, evite deixar os dois runners em E2E ao mesmo tempo.
- Capturas:
  - no celular, capture só a área visível (a página inteira deixa barras fixas no meio da imagem);
  - use o mesmo `AUTH_SECRET` no preparo e no servidor quando o dado depender de HMAC;
  - salve na pasta que a coordenação indicar;
  - nunca use dado real.

## 5. graphify (opcional)

`graphify-out/` é local, não versionado, e só vale se estiver atualizado. Antes de confiar nele, gere de novo no seu
worktree com `graphify update .` (só AST, sem custo de API). Ele serve para **achar** arquivos; o comportamento se confirma
no código e nos testes (regra do `CLAUDE.md`).
