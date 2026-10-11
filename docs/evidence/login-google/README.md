# Evidência — "Entrar com o Google" (conta do cliente, chave desligada por padrão)

Documento: [`docs/05-seguranca/LOGIN_GOOGLE.md`](../../05-seguranca/LOGIN_GOOGLE.md). Rodado localmente em 11/10/2026, com
banco de teste descartável e o provedor de identidade SIMULADO (nenhuma chamada ao Google). O CI do PR é a prova oficial.

Ordem: documento (`88187a6`, `b8bf30d`) → testes (`9f187e2`) → **antes** → código → **depois**.

| Arquivo | O que mostra |
|---|---|
| `before.log` | No código de `b8bf30d`, os testes novos falham: o módulo puro, o serviço e as rotas não existem. |
| `readiness-before.log` | O teste da prontidão (adaptador de teste do Google acusado) escrito antes da linha na prontidão: falha (`READY` em vez de `BLOCKED`). |
| `after.log` | Depois: typecheck e lint sem erros; build de produção compila. Unidade/estático 16/16 (OIDC puro 8, telas e rotas 2, `env` 3, guarda de quem assina permissões do R-71 3). Banco, um arquivo por vez, **142/144**: login com o Google 14, prontidão 1, R-104 12, R-99 20, conta 17, R-88 26, R-87 4, bloqueios de produção 11, `ops` 15/17 — as 2 falhas do `ops` são só deste Windows (regex com `\n` num arquivo CRLF; `zip` ausente), sem script alterado. No fim, o fluxo no navegador. |

**Fluxo no navegador** (build de produção, chave ligada só para a captura, `GOOGLE_OAUTH_MODE=fixture`): clicar em "Entrar
com o Google" → volta → "Minha conta" aberta; o cookie da sessão existe e o do `state` foi apagado; a volta repetida sem o
cookie cai em `/entrar?google=erro`; no banco, a conta nasceu comprovada, sem senha, com o nome do Google.

**Guarda do R-71 mantida:** o cookie do `state` é assinado dentro de `customer-auth.service.ts` (`sealGoogleState`), então o
segredo do servidor continua só nos módulos de permissão e de código — a lista da guarda não mudou.

Capturas (botão em "Entrar" e "Criar conta", mensagem de erro, fluxo inteiro; computador e celular): pasta da coordenação
`capturas/google/`.
