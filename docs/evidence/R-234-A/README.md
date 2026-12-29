# Evidência R-234 parte A — telas de erro

| O que | Onde | Resultado |
|---|---|---|
| Testes escritos ANTES do código | `antes-unitarios.txt` | 37 falhas (arquivos e módulo inexistentes) |
| Regras puras e leitura de código | `src/lib/__tests__/error-screen.test.ts`, `src/components/errors/__tests__/error-pages.test.ts` | passam: sem banco/serviço/sessão, sem `error.message`, sem "12 horas", texto certo por endereço |
| Erro de verdade, celular e computador | `tests/e2e/pagina-de-erro.spec.ts` | 6/6 no servidor de desenvolvimento e no build de produção (ver abaixo) |
| Fotos antes e depois | `coordenacao/portfolio/2026-12-29-pagina-de-erro/` (fora do repositório) | build de produção, dados inventados |

Não testado: Safari/Firefox, leitor de tela, aparelho real, a página estática do servidor (parte C), erro no layout raiz em produção real.

## Revisão r278
`antes-r278.txt`: 6 testes novos falhavam (o teste existente "toda página do painel tem permissão declarada" reproduz a verificação vermelha da rota de teste). Fotos novas: `coordenacao/portfolio/2026-12-29-pagina-de-erro/depois-r278/` (último recurso e pedidos da conta com erro; computador e celular, claro e escuro).
