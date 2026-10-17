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
