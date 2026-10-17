# Menu do painel em 8 grupos e estilo único de link

> [Índice da documentação](../README.md) › **Funcionalidades**

> Pedido do dono (16/10/2026, noite): o menu do painel em 8 grupos, com nomes simples, e um estilo de link único no painel e na
> loja, com foco visível e contraste AA. Branch `claude/uiux-menu-links`, base `main` `708181d`. Escrito ANTES do código.
> Precisa do "sim" do dono (os **nomes dos grupos** e as telas, claro e escuro, computador e celular) e de revisão independente
> (`infinity-reviewer` e `infinity-visual-accessibility-review`). Autor: skills `infinity-secure-change` e
> `infinity-visual-accessibility-review`. Não toca dinheiro, pedido, estoque nem dados pessoais.

## 1. Regra de ouro: só a organização e a aparência mudam
- **Não mudam:** as rotas, as permissões (`routePermissions`, o `middleware`, `visibleNav`), os itens (os mesmos 26 que aparecem
  hoje; "Clientes" continua escondido, `implemented: false`), os contadores (`NavBadge`) e os atalhos do celular.
- **Não são tocados**, por pedido da coordenação (outras sessões trabalham neles em paralelo): `config/admin-actions.ts`, os
  e-mails, o Financeiro e Custos (telas e `finance-ui`) e os arquivos que os PRs abertos mexem (lista na §4.4).
- Esconder um item do menu **continua não sendo autorização**: cada rota tem a sua permissão e cada serviço revalida.

## 2. O menu em 8 grupos
**Nomes propostos** (o dono aprova ou muda ao ver as telas): **Início, Vendas, Clientes, Catálogo, Entregas, Financeiro,
Loja e empresa, Equipe e segurança.** Diferenças da sugestão da coordenação, para o mesmo menu não repetir um nome duas vezes
(o grupo "Visão geral" teria um item "Visão geral", e o grupo "Atendimento" um item "Atendimento"): **Início** no lugar de
"Visão geral" e **Clientes** no lugar de "Atendimento".

| Grupo | Itens (de onde veio cada um) |
|---|---|
| **Início** | Visão geral · Centro de atenção · Insights *(vinha de Inteligência)* |
| **Vendas** | Pedidos · Orçamentos · Funil de compra *(Inteligência)* · Importação *(Canais)* |
| **Clientes** | Atendimento *(Vendas)* · Pós-venda *(Vendas)* · ["Cadastro de clientes": ainda não existe, fica escondido (o rótulo antigo, "Clientes", repetia o nome do grupo)] |
| **Catálogo** | Produtos · Categorias e marcas · Preços · Promoções · Estoque *(Operação)* · Comparar produtos *(Inteligência)* · Busca inteligente *(Inteligência)* |
| **Entregas** | Operação de hoje *(Vendas)* · Frete *(Operação)* |
| **Financeiro** | Relatórios · Custos · Desempenho por canal *(Inteligência)* |
| **Loja e empresa** | Status da loja · Dados da empresa · Políticas *(Administração)* · Integrações *(Canais)* |
| **Equipe e segurança** | Usuários e acessos *(Administração)* |

Os grupos **Operação, Inteligência, Canais e Administração** deixam de existir; o total continua sendo 8 grupos. "Operação de
hoje" (o que despachar) vai para **Entregas** junto com o Frete; o item de segurança entra em **Equipe e segurança**.

- **Lugar previsto:** quando o #69 (2FA, `/admin/seguranca`) entrar, o item "Segurança" é **uma linha a mais** neste grupo (e uma
  em `routePermissions`). O plano de emergência do #72 é uma tela **dentro de Usuários**: não vira item de menu. O item "Infinity AI"
  (PR em pausa) entraria em **Início**.
- **Conflito pequeno:** a estrutura do arquivo é a mesma (um array de grupos). "Equipe e segurança" é o **último** grupo e "Usuários e
  acessos" a última linha, para o acréscimo do #69 não encostar nas linhas que mudaram.
- **Acessibilidade do menu:** cada grupo é uma **lista nomeada** (`aria-labelledby`), com o nome do grupo também no menu recolhido
  (só para leitor de tela); o **divisor entre os grupos do menu recolhido** passa a aparecer (antes era um `<div first:hidden>` que é
  sempre o primeiro filho do seu grupo: nunca aparecia); o item ativo tem `aria-current="page"`; nada essencial depende de hover (a descrição do item continua em
  `title`, como informação extra). Desktop e celular usam a **mesma lista** (no celular, a gaveta, que rola por dentro).

## 3. Estilo único de link
- **Onde vale:** links **de texto** — no meio de frases, "Ver…", "Voltar", paginação, títulos que são links em listas — no painel e
  na loja. **Não vale** para itens de navegação (o menu do painel e o cabeçalho e rodapé da loja têm o seu padrão), botões
  (`Button`, `st-btn`) e cartões clicáveis.
- **O estilo (`.ui-link`, em `globals.css`):** **sublinhado sempre visível** (a cor sozinha não distingue o link: WCAG 1.4.1;
  antes, parte dos links só sublinhava ao passar o mouse, o que deixa o toque sem pista); espessura 1 px, 2 px no hover; a cor é o
  **tom principal de texto da área** (`--ad-ink` no painel, `--st-ink` na loja), peso 500; o **foco** é o anel de foco da área
  (2 px; azul `--ad-focus` no painel, `--st-ink` na loja), que já existia e não é escondido em nenhum caso.
- **Contraste (calculado no teste, WCAG 1.4.3 e 1.4.11), com as cores efetivamente definidas:** texto do link **≥ 14,9:1** no
  painel claro, **≥ 11,8:1** no escuro e **≥ 14,0:1** na loja (claro e escuro), sobre todos os fundos onde o link aparece (página,
  cartão, área suave e as faixas de aviso, perigo, info e sucesso); anel de foco **≥ 4,1:1** (o mínimo exigido é 3:1).
- **Migração:** **125 links de texto** (120 por regra mecânica e 5 de paginação e abas ajustados à mão) que usavam outros padrões
  (sublinhado avulso, sublinhado só no hover, azul "sky") passam a usar `ui-link`; dois botões em forma de link (`st-btn`) perdem o
  sublinhado de link (são botões). As classes de **layout** (`inline-flex min-h-10 items-center gap-1`, `mt-2`, `text-sm`) ficam: o alvo de toque dos links
  isolados continua ≥ 40 px; os links no meio de frase têm a exceção de alvo do WCAG 2.5.8.
- **Mudança que o dono vai ver:** links que só sublinhavam no hover passam a ter sublinhado; os links azuis ficam na cor do texto,
  sublinhados; a paginação e as abas mantêm o item atual em **negrito, sem sublinhado**, e os outros como link.

## 4. Falhas e cenários
### 4.1 Menu
| Cenário | Como fica |
|---|---|
| Papel com poucas permissões (estoque, atendimento) | Grupo sem item permitido some (como antes); nunca fica grupo vazio |
| Só a visão geral (sem nenhuma permissão) | Só "Início" com "Visão geral" |
| Item novo de PR que entra depois | Uma linha no grupo certo e uma em `routePermissions`; o teste de rotas cobra a permissão |
| Celular com 8 grupos | A gaveta rola por dentro; atalhos fixos iguais aos de hoje |
| Menu recolhido (só ícones) | O nome do grupo e do item existe para leitor de tela; o divisor visual separa os grupos |
| Rota fora do menu (`/admin/marcas`, `/admin/indicadores`) | Continua protegida pelo mapa de rotas e sem item |

### 4.2 Link
| Cenário | Como fica |
|---|---|
| Link longo ou endereço | Quebra de linha (`overflow-wrap`), sem estourar a tela |
| Link dentro de aviso colorido, tabela, cartão | Cor do texto principal sobre o fundo: contraste ≥ 11,8:1 |
| Escuro | Os mesmos tokens, com as cores do tema escuro |
| Teclado | Foco visível em todos (anel de 2 px) |
| Toque | Link isolado mantém `min-h-10`/`min-h-11`; no meio de frase vale a exceção do WCAG 2.5.8 |
| Cores forçadas do sistema | O sublinhado se mantém (não depende de cor) |

### 4.3 Menos que o ideal (declarado)
Esta revisão não certifica conformidade WCAG integral; o foco e o teclado são provados pelas regras de CSS e por teste de código,
não por leitor de tela real.

### 4.4 Arquivos que ficam de fora desta rodada (dívida registrada)
**14 arquivos, 29 links.** Arquivos que **PRs abertos** tocam (#64, #69, #70, #72, #71) e o **Financeiro/Custos** mantêm o padrão antigo por
enquanto, para não gerar conflito: a lista exata está em `EXCECOES` no teste `link-style.test.ts`. O teste **falha**
se um arquivo novo usar o padrão antigo e se uma exceção ficar velha (já migrada), então a lista só encolhe. Cada um migra no PR
seguinte, depois de o PR que o toca entrar.

## 5. Rollback
Reverter o PR. Não há migration, dado, configuração nem rota nova; só a organização do menu e o estilo dos links voltam ao que eram.

## 6. Testes (escritos antes)
- `config/__tests__/admin-menu.test.ts` (unidade): os 8 grupos, na ordem; os itens de cada grupo; os 26 destinos **sem perder nenhum**;
  as **permissões idênticas às de antes**; nenhum nome de grupo igual a nome de item; "Equipe e segurança" por último.
- `tests/db/admin-hud.test.ts` (já existia): a lista de grupos do administrador passa para os 8 novos.
- `src/components/admin/__tests__/shell-menu.test.ts`: cada grupo é uma lista nomeada; o nome do grupo existe no menu recolhido.
- `src/components/__tests__/link-style.test.ts` (unidade): as regras de `.ui-link` (sublinhado sempre, foco), o **contraste calculado**
  a partir dos tokens do CSS (claro e escuro, painel e loja), e a **varredura** de todos os `<Link>`/`<a>` (padrão antigo só nas exceções;
  dentro de `ui-link` nada de sublinhado/azul avulso).
- `tests/e2e/fluxos-criticos.spec.ts`: a verificação dos grupos do menu passa para os novos nomes (o CI roda o E2E).
- Evidência: `docs/evidence/menu-e-links/`. Capturas antes/depois em `coordenacao\capturas\menu-e-links\`.
