# Evidência — B1 (R-02, R-125): verificação em duas etapas no painel

Documento: [`docs/05-seguranca/R-02_2FA_PAINEL.md`](../../05-seguranca/R-02_2FA_PAINEL.md). Rodado localmente com banco de teste
descartável (`_test`) e relógio injetado nos serviços; nenhum envio real. O CI do PR é a prova oficial (build e E2E completos).

| Arquivo | O que mostra |
|---|---|
| `before.log` / `after.log` | Rodada original do B1: os testes de 2FA, sessão no servidor e reautenticação falham antes e passam depois. |
| `r125-e2e-before.log` + `r125-antes-sessao-antiga-ve-o-painel.png` | R-125: antes do B1, a sessão antiga continuava vendo o painel depois da troca de senha. |
| `qr-leitura-opencv.log` | O QR gerado no servidor é lido por um leitor independente (OpenCV). |

## Revisão completa do PR #69 (16/10; conteúdo `1dcc6f5`, head `6008b57`; adendo no `c43c130`)

Primeiro a `main` **`a662d2f`** foi incorporada (`f8dbfe9`; conflito só no `RISK_REGISTER`), depois o desenho (`13cf27c`,
`R-02_2FA_PAINEL.md` §11), os testes **antes** (`c123540`) e só então a correção.

| Arquivo | O que mostra |
|---|---|
| `revisao-before.log` | (1) Os 3 testes vermelhos do CI do `c43c130`, rodados aqui: `admin-hud` (`/admin/seguranca` fora do mapa de rotas), `r82-ip-followup` (asserção antiga do `authorize`) e `rbac-26a-refunds` ("Sessão do painel inválida" no lugar do erro de permissão). (2) Testes novos e ajustados: 12 de 13 do `admin-2fa-review` falham (passa só o controle "depois de ativar, as permissões voltam") e 6 do `admin-2fa` ajustado. (3) Unidade e estáticos falham: 2FA derivado, chaves e actions críticas, chave escrita e 1ª espera, `stepUpExempt`, conferência por formulário, campo sempre visível, atualização automática e textos. `admin-hud` e `r82` já passam ali porque a correção deles é no próprio teste. |
| `revisao-after.log` | Depois: os mesmos testes passam; typecheck e lint limpos; suítes de banco afetadas, um arquivo por vez. |
| `rollback.log` + `rollback-rehearsal.sh` | B-4: ensaio do `down.sql` da migration num banco `_test` descartável. |

Ajustes de teste feitos **durante** a implementação, sem afrouxar nenhuma regra:
- o teste de valores prometidos troca a lista de papéis (que saiu) pelo `maxFailuresPerSession`;
- a conferência por formulário vale para as actions em que **toda** chave pede o código. As mistas (status do orçamento,
  cancelamento, promoção) seguem com a conferência por arquivo;
- a conferência passou a olhar o elemento inteiro até o fechamento dele (`</OpsAction>`), não só a tag de abertura.
