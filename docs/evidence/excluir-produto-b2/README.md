# R-227 B2 — botão Excluir — evidência (30/12/2026)

Dados inventados, ambiente local com provedores de teste. Plano, impacto e volta (escritos antes do código):
[`PRODUTOS_ARQUIVADOS.md`](../../03-funcionalidades/PRODUTOS_ARQUIVADOS.md) §3.3 e §3.4.

## Testes

| Cenário | Antes | Depois |
|---|---|---|
| `tests/db/r227-excluir.test.ts` (permissão, cada motivo, o que sai e fica, corridas, desfazer) | o arquivo não passava (não havia exclusão) | 25 passam |
| Sem a trava da linha, o caso "vínculo que chega enquanto a exclusão espera" | — | falha (conferido de propósito) |
| Navegador, 390 e 1366: confirmar, cancelar, motivo, excluir; Estoque sem o botão | não havia botão | 4 passam |
| Configuração, permissões e testes do R-227 (47 arquivos) | — | 415 passam, 100 pulados |

As fotos da tela ficam fora do repositório, para o "sim" do dono.
