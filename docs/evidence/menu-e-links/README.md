# Evidência — menu do painel em 8 grupos e estilo único de link

> [Índice da documentação](../../README.md) · Doc: [`UIUX_MENU_E_LINKS.md`](../../03-funcionalidades/UIUX_MENU_E_LINKS.md)

Ordem do rito: doc (impacto, falhas, rollback) e testes novos → **antes** (falham) → a mudança → **depois**. Só a organização do menu e
a aparência dos links mudam: rotas, itens e permissões são os de antes (o teste congela as permissões e os destinos). E-mails só
`@exemplo.com`; nada real.

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | `main` `708181d` com o doc e os testes novos (commit `b645fd0`), sem a mudança: **20 falham** — `admin-menu` 11 de 16 (os 8 grupos, a ordem e o papel do estoque), `shell-menu` 3 de 5 (listas nomeadas, nome do grupo recolhido, ids da lateral e da gaveta) e `link-style` 6 de 13 (a classe `.ui-link`, a cor, o foco, a migração e os botões); as que já passavam são as travas (itens e permissões iguais, contraste dos tokens atuais, exceções ainda com o padrão antigo). |
| [`after.log`](after.log) | Com a mudança (commit `60423fe`): `admin-menu` 16/16, `shell-menu` 5/5, `link-style` 13/13, e as que leem os arquivos tocados (`google-signin-ui` 2, `quote-notice-panel` 8, `orders-list-period` 3, `staff-conversation-safety` 3, `admin-action-impact` 36, `admin-route-guard` 4); banco `admin-hud` 7, `rbac-26a` 5 e `r87-guest-orders` 19. |
| [`checks.log`](checks.log) | typecheck e lint, saída bruta. Build e E2E não rodados (pedido da coordenação); o CI roda, e o `fluxos-criticos` foi atualizado para os 8 nomes de grupo. |

**Ajuste declarado dos testes depois do commit de testes:** só na forma de escrever (a permissão efetiva da rota, pelo prefixo, como o
middleware, em vez de uma entrada exata do mapa; o divisor do menu recolhido, que nunca aparecia; o contraste da faixa escura da loja).
Nenhuma asserção foi removida nem enfraquecida, sem `skip` nem `only`.

## O que os testes garantem daqui para frente
- **8 grupos**, na ordem, com os itens previstos; nenhum destino se perde nem se repete; a permissão de cada item e a do mapa de rotas são as de antes.
- Nenhum nome de grupo repete um nome de item; "Equipe e segurança" fica por último (um item novo entra no FIM do grupo).
- Cada grupo é uma lista nomeada; o nome existe no menu recolhido (só para leitor de tela); lateral e gaveta não repetem ids.
- **`.ui-link`**: sublinhado sempre visível, foco da área sempre visível, cor = o tom principal de texto, e o **contraste calculado** a partir
  dos tokens do CSS (≥ 4,5:1 em todos os fundos, claro e escuro, painel e loja; anel de foco ≥ 3:1).
- **Varredura** de todos os `<Link>`/`<a>`: o padrão antigo só existe nas exceções listadas, e a lista não pode ficar velha.

## Capturas
Na pasta da coordenação `capturas/menu-e-links/`, fora do repositório: antes e depois, computador (1280 px) e celular (390 px), claro e
escuro, com um `LEIA-ME.md` e o "o que conferir". Dados fictícios; o "antes" é da `main` e o "depois" do SHA final, ambos pelo servidor
de desenvolvimento (sem `next build`).
