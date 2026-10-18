# Evidência — rodapé do menu recolhido do painel (achado do #85)

> [Índice da documentação](../../README.md) · Doc: [`UIUX_MENU_E_LINKS.md`](../../03-funcionalidades/UIUX_MENU_E_LINKS.md) §9

Ordem do rito: doc (impacto, falhas, rollback) e testes que falham → **antes** → a mudança → **depois** → autorrevisão de segurança (Opus) → ajuste → **depois** de novo.
Muda só o rodapé da barra lateral com o menu **recolhido** (coluna de 64 px): o texto cortado vira dois ícones de 40 px com nome acessível e rótulo no foco e no hover. O menu expandido, a gaveta do
celular, a ação de sair, as regras de acesso e as permissões são os de antes. Nada real: banco de capturas fictício.

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | **Rodada 1:** base `claude/sidebar-links` `d1eec4b` + doc e teste novo (commit `6f231219`), sem a mudança: 3 vermelhos pelo motivo certo (a casca não tem `signOutCompact`, a coluna não tem `z-20`, o layout não monta o componente) e 6 de renderização pulados (o componente não existia). **Rodada 2:** o teste revisado (WCAG 1.4.13) contra o código da rodada 1: o componente de cliente não existe e 11 testes ficam bloqueados. |
| [`after.log`](after.log) | Código final (`3c35a11f`): `shell-rodape` **14/14**, `link-style` **16/16**, suítes vizinhas (`src/components/admin/__tests__` e `admin-menu`) 13 arquivos, 160 testes. |
| [`checks.log`](checks.log) | `typecheck` (`tsc --noEmit`) e `eslint` nos 6 arquivos tocados, saída bruta, ambos com saída 0. Build e E2E não rodados (pedido da coordenação); o CI roda. |

**Testes não afrouxados.** Nenhuma asserção existente foi removida ou enfraquecida. O teste do #85 sobre o rodapé (`link-style.test.ts`) só troca o arquivo que lê (o markup mora agora em
`account-actions.tsx`), com as mesmas expressões, e ganha a conferência de que o layout usa o componente. O teste novo `shell-rodape.test.ts` renderiza o componente nos dois modos, testa o estado do rótulo como
função pura e lê a casca e o layout.

## O que os testes garantem daqui para frente
- Recolhido: dois alvos de 40 × 40 px, a 8 px um do outro, com `aria-label`, ícones `aria-hidden`, nenhum texto visível enquanto o rótulo está fechado; expandido igual ao do #85; um formulário de saída em cada modo.
- Contraste ≥ 4,5:1, claro e escuro: ícone (`text-ad-ink-2`) sobre a barra (`--ad-subtle`) e rótulo (`text-ad-ink` sobre `bg-ad-raised`).
- **Rótulo conforme a WCAG 1.4.13:** abre com mouse ou foco de teclado (só `:focus-visible`), fica enquanto um dos dois ficar, **Esc** o fecha sem mover foco nem ponteiro e só volta numa nova entrada, e o rótulo mora dentro do
  invólucro que escuta o mouse, sem vão e sem `pointer-events-none` (dá para levar o ponteiro até ele).
- A casca usa `signOutCompact` só no recolhido, a coluna recolhida é `z-20`, o layout monta os dois nós do mesmo componente e da mesma `signOutAction`.

## Autorrevisão de segurança (Opus, somente leitura, 18/10/2026) — APROVADO COM RESSALVAS; nada bloqueador
Revisor: agente Opus (não o autor), com `infinity-security-review`, `infinity-reviewer` e `infinity-visual-accessibility-review`; revisou o commit `542c474d`. Confirmou: nenhuma linha de acesso, sessão, permissão, redirect, formulário
ou ação de saída mudou; `signOutCompact` é opcional (cai no rodapé antigo); a ação do servidor vai por referência (não duplica nem expõe nada); sem id duplicado no DOM; sem caminho local nem dado real nos logs.

| Achado | Destino |
|---|---|
| MÉDIO: o rótulo não cumpria a WCAG 1.4.13 (não dava para levar o ponteiro até ele; Esc não o fechava) | **Corrigido** (commit `3c35a11f`): componente de cliente `AccountActionsCompact`, rótulo sobrevoável, dispensável com Esc e persistente; estado em função pura testada; verificado no navegador (capturas 6 e 8) |
| BAIXO: "Sair" pode ser tocado por engano (alvos a 4 px) | **Corrigido**: 8 px entre os dois ícones; "Sair" não pede confirmação (também não pedia antes): pergunta ao dono no LEIA-ME |
| BAIXO: testes que afirmam mais do que provam (toque; `z-50` limitado ao `z-20`; contraste do rótulo) | Título do teste do toque corrigido, contraste do rótulo e do ícone testados, o `z-20` descrito como é (a coluna cria o contexto de empilhamento; o conteúdo chega a `z-10`) |
| BAIXO: doc imprecisa (zoom 200 % vira gaveta; `z-50` efetivo; "falham" × 6 pulados; "40 px úteis") | **Corrigida** na §9 |
| SUGESTÃO: coluna de 64 px tem borda de 1 px (39 px úteis) | Registrado na §9 ("cerca de 39 px úteis"); o alvo de 40 px passa 0,5 px de cada lado sem aparecer na tela |
| Limitação: leitor de tela e tablet com toque não verificados | Declarado no LEIA-ME e na §9 |

## Capturas
Na pasta da coordenação `capturas/menu-recolhido-rodape/`, fora do repositório: antes e depois, computador (1280 px) e celular (390 px), claro e escuro, com um `LEIA-ME.md`. Servidor de
desenvolvimento (sem `next build`), banco fictício `link_shots_test`, escala 2.
**Achado fora do alcance:** os itens do **corpo** do menu recolhido (Pedidos, Produtos…) mostram o nome só pelo `title` (mouse) e para leitor de tela; sugestão de PR próprio (o mesmo rótulo sobrevoável e dispensável).
