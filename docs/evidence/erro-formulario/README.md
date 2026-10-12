# Evidência — erro ao enviar fica à vista (bug da demo no /manutencao)

> [Índice da documentação](../../README.md) · Doc: [`UIUX_ERRO_FORMULARIO_A_VISTA.md`](../../03-funcionalidades/UIUX_ERRO_FORMULARIO_A_VISTA.md)

Ordem do rito: doc (impacto, falhas, rollback) e testes novos → **antes** (falham) → correção → **depois**. Usa o banco
`_test` local e build de produção; nada de produção. Os envios dos testes são interceptados ou cortados no navegador, então
nada é gravado. E-mails só `@exemplo.com`.

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | `main` `f40dc78` com doc e testes, sem a correção. Unidade: 6 falhas (as peças não existem). E2E em 1920×1080 e 390×844: os 8 casos novos falham em `toBeFocused`, porque o erro não recebe o foco e fica longe do botão; os 9 casos antigos passam. |
| [`after.log`](after.log) | Com a correção: typecheck, lint e build ok. Unidade 26/26. E2E dos seis specs que passam pelos assistentes (manutenção, orçamento, acesso e painel do orçamento, fluxos críticos, checkout): **59/59**. Também registra a 1ª rodada (58/59, medida feita durante a rolagem) e o ajuste do teste. |

## O que os testes garantem
- **Manutenção, etapa 4, contato inválido:** o foco e a rolagem vão ao campo com erro. "Confira os campos destacados
  acima." fica junto do botão e some quando o campo é corrigido.
- **Manutenção, etapa 4, recusa do servidor:** o aviso aparece de 0 a 120 px acima do botão, com foco, e o botão continua
  à vista.
- **Manutenção, etapa 1, sem nada marcado:** "Continuar" leva até o aviso, com foco.
- **Orçamento, falha no envio na revisão:** o aviso aparece junto do botão, com foco.
- Tudo vale em tela larga e no celular.

## Capturas
Ficam na pasta da coordenação `capturas/erro-formulario/`, fora do repositório: antes e depois, computador (1920×1080) e
celular (390×844), com um `LEIA-ME.md`.
