# Evidência — lembrete de pagamento por e-mail

Documento: [`docs/04-pagamentos/LEMBRETE_PAGAMENTO.md`](../../04-pagamentos/LEMBRETE_PAGAMENTO.md). Rodado localmente em
12/10/2026, com banco de teste descartável, Mercado Pago SIMULADO e e-mail em memória (nenhum envio real). O CI do PR é a
prova oficial.

Ordem: documento (`92efc50`) → testes (`ce988b3`) → **antes** → código → **depois**.

| Arquivo | O que mostra |
|---|---|
| `before.log` | No código de `ce988b3` (só plano e testes), os testes novos falham: o módulo da decisão e o serviço não existem; no `ops`, o job novo não está na lista do worker. As outras 2 falhas do `ops` são só deste Windows (regex com `\n` num arquivo CRLF; `zip` ausente), sem script alterado. |
| `after.log` | Depois: typecheck e lint sem erros (3 avisos antigos do `payments.service`, fora deste PR); build de produção compila. Unidade 25/25 (lembrete 14, aviso fiscal 4, `env` 3, chaves do Google 4). Banco, um arquivo por vez, **118/120**: lembrete 16, R-89 15, R-87 19 + 4, pós-venda 10, login com o Google 18, R-103 7, estoque 14, `ops` 15/17 (as mesmas 2 falhas só deste Windows; o teste do job novo passa). |

**Depois do `before.log`, só o preparo de três testes de banco mudou** (nenhuma regra, nenhuma expectativa de "envia/não
envia"): a sessão do Checkout Pro tem de nascer em `creating` (trigger da migration `20261016120000`); o id da cobrança
observada é numérico (CHECK da `20261017120000`); e o caso "sem meio de pagamento" desliga também a cobrança direta, que o
ambiente de teste liga. Entraram contraprovas (Pix recusado, retida recusada, meio de pagamento religado → o lembrete sai) e a
conferência de que nenhuma marca é gravada quando não envia.

Captura do e-mail (com conta e sem conta; computador e celular): pasta da coordenação `capturas/lembrete-pagamento/`.
