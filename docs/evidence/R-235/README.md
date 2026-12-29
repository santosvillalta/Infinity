# R-235 — provas (peso do frete num lugar só)

Dados inventados (banco de teste local, sem dado real).

| Prova | Onde | Resultado |
|---|---|---|
| Testes unitários ANTES do código | `antes-unitarios.txt` | falhavam (função em gramas e regra de 10× não existiam; seção única não existia) |
| Teste de banco ANTES do código (código antigo de `actions.ts`/`weight-input.ts`) | `antes-banco.txt` | 4 falhavam (gramas, aba antiga, decimal, pacote de volta à aba certa); 2 controles passavam |
| Depois do código | `tests/db/r235-peso-um-lugar.test.ts` | 6 de 6 passam |
| Conta do frete, dados gravados, feed e preço idênticos | `tests/db/peso-do-pacote.test.ts` (carrinho, cotação, retirada expressa, "Testar frete", feed do Google) | 15 de 15 passam com o código novo; nenhum desses arquivos foi editado: `git diff origin/main` vazio em `offer-package.ts`, `shipping.service.ts`, `shipping-admin.service.ts`, `merchant-feed.ts`, `pricing`, `pickup-express`, `products.service.ts`, `readiness.ts` e `prisma/` |
| Gravação em gramas = a do serviço de antes | teste "grava a MESMA linha" | mesma linha (peso, altura, largura, comprimento) |
| Aba aberta antes do deploy não apaga o peso | teste "aba aberta ANTES do deploy" | recusa; peso e histórico intactos |
| Telas, computador e celular | `tests/e2e/peso-um-lugar.spec.ts` | 6 de 6 passam (um lugar só; aviso 2 g → 2.000 g; limite 19 × 20; decimal recusado) |
| Testar frete em gramas | `tests/db/r235-peso-um-lugar.test.ts` (4 testes novos falhavam com o código antigo: `antes-testar-frete.txt`) | 250 g = 0,25 kg; 1, 333, 1.500 e 30.000 g batem com o serviço em kg; aba antiga recusada; decimal recusado |
| Telas vizinhas | `opcao-padrao`, `painel-correcoes` (renomear, 1440 e 390), `fluxos-criticos` (passo de medidas e "frete: testar CEP") | passam. O teste "rascunho → publicado" completo falha neste PC, rodando com `next dev`, na linha final (marcador `[CONFIGURAR_DESCRICAO]` na página pública); a CI roda o mesmo teste hermético sobre o build e está verde na main |

Fotos (antes e depois, computador e celular, claro e escuro): `coordenacao/portfolio/2026-12-29-peso-um-lugar/{antes,depois}/` (fora do repositório).

## Revisão r273 (MÉDIA 1)
A confirmação do aviso de 10× passou a valer só para o valor mostrado. `antes-aviso-confirmacao.txt`: o teste novo falha com a trava antiga (aviso continuava aberto depois de mudar o campo). Com a trava nova: 10/10 em `peso-um-lugar.spec.ts` (computador e celular).
