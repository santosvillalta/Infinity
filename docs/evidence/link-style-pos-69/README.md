# Evidência — estilo único de link depois do #69 (2FA)

> [Índice da documentação](../../README.md) · Doc: [`UIUX_MENU_E_LINKS.md`](../../03-funcionalidades/UIUX_MENU_E_LINKS.md) §7

Ordem do rito: doc (impacto, falhas, rollback) e o teste que já falha → **antes** → a mudança → **depois**. Só a classe de 4 `<Link>` e a lista
`EXCECOES` do teste mudam; texto, destino, tamanho, regras, rotas e permissões são os de antes. Nada real: banco de capturas fictício.

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | `main` `d1f95a0` (com o #69) + o doc deste PR, sem a mudança: `link-style.test.ts` com **2 vermelhos de 13** — os 4 links de texto com o padrão antigo (`login-shell`, `login-code-form`, `step-up-field`, `seguranca/ativar`) e a exceção velha `admin/login/page.tsx` (o #69 reescreveu o login e ele não tem mais link antigo). Os 11 restantes passam (regras do `.ui-link`, contraste, botões, "mais de cem links migrados", sem estilo por cima). |
| [`after.log`](after.log) | Com a mudança (commit `0e6b10e8`): `link-style` **13/13**; `step-up-field` 8/8 e `shell-menu` 5/5 (os testes de componente que leem os arquivos tocados passam). |
| [`checks.log`](checks.log) | `typecheck` (`tsc --noEmit`) e `eslint` nos 5 arquivos tocados, saída bruta, ambos com saída 0. Build e E2E não rodados (pedido da coordenação); o CI roda. |

**Teste não afrouxado.** Nenhuma asserção mudou. Só a lista `EXCECOES` encolheu (14 → 13: o login saiu, como o próprio teste manda) e um
comentário do teste deixou de citar o #69 como "PR aberto". Os outros 13 arquivos da lista foram conferidos um a um (codemod em modo de
simulação, sem exceções): **todos continuam com o padrão antigo**, então ficam na lista.

## O que os testes garantem daqui para frente
- Nenhum `<Link>`/`<a>` de texto fora das 13 exceções usa sublinhado avulso, sublinhado só no hover ou azul "sky"; dentro de `ui-link` nada de
  estilo por cima; a lista de exceções não pode ficar velha.
- O contraste do `.ui-link` (≥ 4,5:1 em todos os fundos, claro e escuro) e o anel de foco continuam calculados a partir dos tokens do CSS.

## Fora do alcance desta rodada (declarado)
- **Barra lateral do painel** (`src/app/(admin)/admin/layout.tsx`): os links "Segurança" e "Sair" da base do menu usam uma constante `link`
  com o padrão antigo (cinza + sublinhado + anel azul avulso) passada como `className={link}`. A varredura só lê `className="…"` literal, por
  isso o teste não os pega. Não mexi (o pedido foi "nada além dos 4 links"); fica como sugestão de PR próprio.
- **Alvo de toque** dos 2 links do rodapé do login (`text-xs`): igual ao de antes.
- **Estado do aviso sem 2FA** (`step-up-field`): o painel real não chega a ele (quem tem ação crítica sem 2FA é levado à ativação pelo
  layout); a captura renderiza o componente real no servidor e o coloca dentro da página do painel. Ver o `LEIA-ME.md` das capturas.

## Capturas
Na pasta da coordenação `capturas/link-style-pos-69/`, fora do repositório: antes e depois, computador (1280 px) e celular (390 px), claro e
escuro, das 4 telas afetadas, com um `LEIA-ME.md`. Servidor de desenvolvimento (sem `next build`), banco fictício `link_shots_test`.
