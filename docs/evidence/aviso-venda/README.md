# Evidência — aviso de venda (e de novo pedido de orçamento/manutenção) por e-mail para a loja

Documento: [`docs/03-funcionalidades/AVISO_DE_VENDA.md`](../../03-funcionalidades/AVISO_DE_VENDA.md). Rodado localmente com banco
de teste descartável e e-mail em memória (nenhum envio real). O CI do PR é a prova oficial.

Ordem: documento (`15a7f17`) → testes (`79e3a45`) → **antes** → código → **depois**.

| Arquivo | O que mostra |
|---|---|
| `before.log` | No código de `79e3a45` (só plano e testes), os dois arquivos novos falham: o módulo do aviso não existe. |
| `after.log` | Depois: typecheck e lint sem erros; build compila. Unidade 8/8. Banco, um arquivo por vez, **149/151**: aviso 11 (uma vez por pedido pago; reprocessar não repete; sem e-mail configurado, nada; aguardando/pendente, nada; pago sem estoque, nada até alocar; provedor fora não muda o pedido e o job reenvia uma vez; orçamento e manutenção públicos; opção desligada; orçamento da equipe; seção da tela Empresa; prontidão) + Atendimento, R-37, orçamentos, manutenção, admin-ops, insights e prontidão sem regressão; `ops` 15/17 com as 2 falhas só deste Windows. |

Depois do `before.log`: a manutenção sem foto passou a dizer "sem fotos" (antes "0 fotos"), com asserção no teste puro.

**Incorporação da `main` `2f7b49b` (#59, painel de impacto):** sem conflito. A action nova da tela Empresa
(`empresa/saveOwnerNoticesAction`) entrou no registro `ACTION_IMPACT` com a chave `store.owner_notices` (painel de impacto
compacto na seção, como o `store.company`). Depois: registro 36/36, aviso 5 + 11, templates 3, R-117 (do #59) 4, Atendimento
24 — todos verdes; typecheck limpo; build compila; captura da tela Empresa refeita.

Capturas (e-mails de venda, de orçamento e de manutenção; seção nova da tela Empresa; computador e celular): pasta da
coordenação `capturas/aviso-venda/`.

**Migração para o layout único do #68 (17/10/2026)** — doc `AVISO_DE_VENDA.md` §10 (escrito antes do código):
| Arquivo | O que prova |
|---|---|
| `before-layout-68.log` | ANTES: sobre o #68 `d0ae056`, o `extra` não existe mais e o aviso de venda sai sem os itens; os testes novos (blocos, textos explicativos, sem contatos de Empresa) falham — unitário 5, banco 2. |
| `after-layout-68.log` | DEPOIS: unitário 9, banco 12, layout 33, um-layout-só 3, textos 17, catálogo 23, painel de impacto 38; vizinhas (prontidão, lembrete, estornos sem contatos, orçamento, pedidos). `typecheck` e `eslint` limpos; `ops.test.ts` 15/17 (2 falhas só do Windows). |
Também: `readiness.ts` e `owner-notices.ts` passaram a importar `owner-notices`/`insights.service` de forma tardia (o layout do #68 fecha um ciclo de módulos com `ops/readiness`; sem isso nenhum teste que importa o layout carregava).

**Junção com a `main` `64a0c07` e N-1 (17/10/2026)**
| Arquivo | O que prova |
|---|---|
| `before-n1-stepup.log` | ANTES: com o 2FA do #69 na `main`, o teste estático `admin-step-up.test.ts` (listas de chaves e de actions atualizadas) falha — `store.owner_notices` é chave `store.*` sem `stepUp` nem `stepUpExempt`. |
| `after-n1-stepup.log` | DEPOIS: `stepUp: true` + `await requireStepUp(u, fd, "store.owner_notices")` como primeira espera de `saveOwnerNoticesAction` + `<StepUpField id="su-avisos">` na seção da tela Empresa: estático 12/12, impacto 38, link-style 13, aviso de venda (unitário 9, banco 12), portas laterais 7, `production-blockers` 15, layout/textos, `ops` 15/17 (2 falhas só do Windows). Doc §11 do `AVISO_DE_VENDA.md`. |

**Junção com a `main` `13be590` (#70 já dentro) e M-1 do Revisor (17/10/2026)**
| Arquivo | O que prova |
|---|---|
| `before-m1-reserva.log` | ANTES: `updateOwnerNoticeSettings` esvazia `notifications.owner_email` com o campo de alertas vazio, só com espaços, com marcador `[CONFIGURAR…]` ou inválido — o teste novo ("M-1 do Revisor") falha. |
| `after-m1-reserva.log` | DEPOIS: recusa com mensagem clara (nada gravado, nada auditado); com o campo de alertas válido, esvaziar pode; trocar por outro e-mail válido pode. As suítes do #64 e do #70 juntas verdes (aviso de venda 13, alertas 27 + 7, estático de reautenticação 12, impacto 39, link-style 13, portas laterais 7, bloqueios de produção 15, layout/textos, Falar com o cliente). Doc: `AVISO_DE_VENDA.md` §2. |

**Baixas da conferência do #64 (18/10/2026)** — só teste e uma frase no R-124 (sem código de produção):
| Arquivo | O que prova |
|---|---|
| `sequencia-travas-after.log` | COM as duas travas: o teste novo "sequência das duas travas (M-1 do #64 × A-2 do #70), nas DUAS ordens" passa (junto do "M-1 do Revisor"): esvaziar avisos e depois alertas → recusado; esvaziar alertas e depois avisos → recusado; a recusa não grava nem audita e `alertsDestination()` continua válido. |
| `sequencia-travas-sem-m1.log` | PROVA DE QUE O TESTE DETECTA: sem a trava do M-1 (condição trocada por `false &&`, desfeita depois) o teste FALHA ("promise resolved … instead of rejecting"). |
| `sequencia-travas-sem-a2.log` | Idem para a trava A-2 do #70 (`alerts-settings.service.ts`): sem ela o teste FALHA. |

Como as travas já funcionavam, não há "antes" de código: o teste passa com o código atual e falha quando uma das travas é retirada. A corrida entre os dois
formulários (dois envios simultâneos) ficou descrita no R-124, sem número novo; a melhoria opcional é um `pg_advisory_xact_lock` comum às duas funções.
