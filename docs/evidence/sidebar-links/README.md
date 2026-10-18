# Evidência — links "Segurança" e "Sair" da barra lateral do painel (achado B-1 do #80)

> [Índice da documentação](../../README.md) · Doc: [`UIUX_MENU_E_LINKS.md`](../../03-funcionalidades/UIUX_MENU_E_LINKS.md) §8

Ordem do rito: doc (impacto, falhas, rollback) e testes que falham → **antes** → a mudança → **depois** → autorrevisão de segurança. Só a classe de dois
itens do rodapé da barra lateral muda (e o teste de varredura passa a enxergar o caso); texto, destino, ordem, altura do alvo, formulário de saída,
regras de acesso e permissões são os de antes. Nada real: banco de capturas fictício.

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | `main` `afc7fb1` + o doc e os testes novos (commit `fed3fab3`), sem a mudança: `link-style.test.ts` com **2 vermelhos de 16** — a constante antiga de `layout.tsx` (`link = "rounded text-slate-600 underline …"`) usada em `className={link}`, e o rodapé sem `ui-link`. Os 14 restantes passam (os 13 que já existiam e o teste do próprio varredor). |
| [`after.log`](after.log) | Com a mudança e os ajustes da autorrevisão: `link-style` **16/16**; as suítes vizinhas (`src/components/admin/__tests__` e `admin-menu`) 12 arquivos, 146 testes. |
| [`checks.log`](checks.log) | `typecheck` (`tsc --noEmit`) e `eslint` nos arquivos tocados, saída bruta, ambos com saída 0. Build e E2E não rodados (pedido da coordenação); o CI roda. |

**Testes não afrouxados.** Nenhuma asserção existente foi removida ou enfraquecida (o diff só acrescenta casos e um fundo ao teste do anel de foco, que ficou mais rígido). Foram **acrescentados** 3 testes
(o varredor, com exemplos sujos e limpos; a varredura real fora de `EXCECOES`; a conferência do rodapé), a função `constantesAntigas`, e **um fundo a mais** no teste do anel
de foco do painel (`--ad-subtle`, o fundo da barra lateral e da gaveta). `EXCECOES` não mudou.

## O que os testes garantem daqui para frente
- Uma constante de texto com o padrão antigo (sublinhado avulso, sublinhado só no hover, azul "sky") usada dentro de qualquer `className={…}` do mesmo
  arquivo (em `<Link>`, `<a>`, `<button>`…), inclusive dentro de um template com outras expressões ou com nome começando por `$`, falha o teste, a não ser
  que o arquivo esteja em `EXCECOES`. Constante de botão `st-btn` é ignorada, como na varredura das tags.
- O rodapé da barra lateral usa `ui-link` nos dois itens e "Sair" segue sendo o `<button type="submit">` do formulário de saída; a constante `link` não volta.
- O anel de foco do painel tem ≥ 3:1 também sobre o fundo da barra lateral (3,9:1 no claro, 6,3:1 no escuro).

## Limites do varredor novo (declarados)
Ele lê **constantes de texto do mesmo arquivo `.tsx`**. Não enxerga classe montada em objeto (como a variante `link` do `Button` em `ui/index.tsx`, hoje só usada em
arquivo que já está em `EXCECOES`), vinda de outro arquivo, de um `.ts`, passada por outra variável ou calculada em tempo de execução. Hoje só o `layout.tsx` tinha esse
padrão em `src` (conferido por varredura de todas as constantes usadas em `className`).

## Autorrevisão de segurança (Opus, somente leitura, 18/10/2026) — APROVADO COM RESSALVAS; nada bloqueador
Revisor: agente Opus (não o autor), seguindo `infinity-security-review` e `infinity-reviewer`; revisou o commit `b9f04230`. Confirmou: nenhuma linha de acesso, sessão,
permissão, redirect, formulário ou ação de saída mudou; o diff do teste só acrescenta; o `before.log` falha pelo motivo certo; sem caminho local nem dado real nos logs.

| Achado | Destino |
|---|---|
| MÉDIO: o doc diz "fotografa" e o repositório não tem capturas; a aprovação visual ainda falta | As capturas ficam fora do repositório (`coordenacao\capturas\barra-lateral-links\`, com `LEIA-ME.md`); o doc agora diz onde. **O "sim" visual do dono continua pendente** |
| BAIXO: menu recolhido já cortava o rodapé (`w-16`) | **Pré-existente**, fotografado antes e depois, fora do alcance; sugestão de PR próprio (só ícones, com nome para leitor de tela) |
| BAIXO: §3 e o comentário do CSS diziam que `.ui-link` não vale para botões/menu | Exceção deliberada registrada na §3, no comentário do CSS (só comentário) e na §8 |
| BAIXO: limites do varredor (template com `${…}` antes do nome, nome com `$`, `st-btn`) | **Tratados** no código e no autoteste (+4 casos); os demais limites estão declarados acima e na §8 |
| SUGESTÃO: anel de foco só conferido sobre página e cartão, não sobre a barra lateral | **Feito**: `--ad-subtle` entrou no teste (3,9:1 claro, 6,3:1 escuro); a §3 corrigida de "≥ 4,1:1" para "≥ 3,9:1" |
| SUGESTÃO: "tamanho do alvo não muda" × "o peso 500 alarga" | Reescrito: a altura não muda; a largura cresce só um pouco |

## Capturas
Na pasta da coordenação `capturas/barra-lateral-links/`, fora do repositório: antes e depois, computador (1280 px) e celular (390 px), claro e
escuro, com um `LEIA-ME.md`. Servidor de desenvolvimento (sem `next build`), banco fictício `link_shots_test`, escala 2.
