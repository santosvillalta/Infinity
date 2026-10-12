# Evidência — "Entrar com o Google" (conta do cliente, chave desligada por padrão)

Documento: [`docs/05-seguranca/LOGIN_GOOGLE.md`](../../05-seguranca/LOGIN_GOOGLE.md). Rodado localmente em 11/10/2026, com
banco de teste descartável e o provedor de identidade SIMULADO (nenhuma chamada ao Google). O CI do PR é a prova oficial.

Ordem: documento (`88187a6`, `b8bf30d`) → testes (`9f187e2`) → **antes** → código → **depois**.

| Arquivo | O que mostra |
|---|---|
| `before.log` | No código de `b8bf30d`, os testes novos falham: o módulo puro, o serviço e as rotas não existem. |
| `readiness-before.log` | O teste da prontidão (adaptador de teste do Google acusado) escrito antes da linha na prontidão: falha (`READY` em vez de `BLOCKED`). |
| `after.log` | Depois: typecheck e lint sem erros; build de produção compila. Unidade/estático 16/16 (OIDC puro 8, telas e rotas 2, `env` 3, guarda de quem assina permissões do R-71 3). Banco, um arquivo por vez, **120/122** (o "142/144" anterior estava errado — BAIXA-9 da revisão do PR #58): login com o Google 14, prontidão 1, R-104 12, R-99 20, conta 17, R-88 26, R-87 4, bloqueios de produção 11, `ops` 15/17 — as 2 falhas do `ops` são só deste Windows (regex com `\n` num arquivo CRLF; `zip` ausente), sem script alterado. No fim, o fluxo no navegador. |

**Revisão independente do PR #58 (SHA `b3dad53`, CORREÇÃO OBRIGATÓRIA)** — plano escrito antes (`903c6e8`,
`LOGIN_GOOGLE.md` §6 e §9) → testes (`fb3f949`) → **antes** → correções → **depois**.

| Arquivo | O que mostra |
|---|---|
| `review-before.log` | No código de `903c6e8`, falham: ALTA-1 (a linha não confirmada legada fica com a senha de quem a criou), BAIXA-1 (a marca do R-99 fica), BAIXA-2 (o gancho de teste não recusa em produção), BAIXA-4 (`ON` derruba o parse). Passam por cobertura: o adaptador real com `fetch` simulado (MÉDIA-1), os vetores do `safeBack`, a conta excluída sem sessão e a parte da BAIXA-3. |
| `review-before-baixa5.log` | A BAIXA-5 de `review-before.log` falhava pelo motivo errado (olhava o e-mail de pedido feito, que não traz a linha de acompanhamento); reescrita para o aviso de pós-venda e rodada de novo no código de notificações antes da correção: falha com o link de "Meus pedidos" para quem só entra pelo Google. |
| `review-after.log` | Depois: typecheck e lint sem erros; unidade 26/26; banco, um arquivo por vez, **118/118** (Google 18, prontidão 1, R-87 19 + 4, R-103 7, R-104 12, R-99 20, conta 17, troca de senha 10, pós-venda 10). |

Sem tela nova nesta rodada (nenhuma captura nova).

**Fluxo no navegador** (build de produção, chave ligada só para a captura, `GOOGLE_OAUTH_MODE=fixture`): clicar em "Entrar
com o Google" → volta → "Minha conta" aberta; o cookie da sessão existe e o do `state` foi apagado; a volta repetida sem o
cookie cai em `/entrar?google=erro`; no banco, a conta nasceu comprovada, sem senha, com o nome do Google.

**Guarda do R-71 mantida:** o cookie do `state` é assinado dentro de `customer-auth.service.ts` (`sealGoogleState`), então o
segredo do servidor continua só nos módulos de permissão e de código — a lista da guarda não mudou.

Capturas (botão em "Entrar" e "Criar conta", mensagem de erro, fluxo inteiro; computador e celular): pasta da coordenação
`capturas/google/`.
