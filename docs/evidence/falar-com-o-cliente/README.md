# Evidência — "Falar com o cliente", parte 1 (orçamento e pedido)

Documento: [`docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md`](../../03-funcionalidades/FALAR_COM_O_CLIENTE.md). Rodado localmente
com banco de teste descartável e e-mail em memória (nenhum envio real). O CI do PR é a prova oficial.

Ordem: documento (`ab19837`) → testes (`4f7dd98`) → **antes** → código → **depois**.

| Arquivo | O que mostra |
|---|---|
| `before.log` | No código de `4f7dd98` (só plano e testes), os 26 testes novos falham: a regra do aviso, o e-mail por vínculo e o serviço (abrir/reaproveitar a conversa, acesso pela entidade, fila separada) não existem. |
| `after.log` | Depois: typecheck e lint sem erros; build compila. Unidade 29/29. Banco, um arquivo por vez, **201/201**: conversa da loja 18 (abrir/reaproveitar, corrida, limite de e-mails, e-mail sem conteúdo, acesso sem código recusado, R-87, nada muda no orçamento/pedido, bloqueios, permissão, abas da fila) + Atendimento, R-87, R-71, SEC-01, R-72, orçamentos, B-10, hardening e visão geral sem regressão. |

**Depois do `before.log`, só o preparo do teste de banco mudou** (nenhuma regra, nenhuma expectativa): a equipe do teste passou
a ser criada no banco (`staffUser`) porque a mensagem guarda o autor (chave estrangeira), e a recusa sem permissão passou a
conferir o motivo (`support.reply`).

Capturas (painel do orçamento e do pedido, Atendimento com as abas e o vínculo, e-mails, telas do cliente pelo código;
computador e celular): pasta da coordenação `capturas/conversa-orcamento/`.
