# Menu do painel em 8 grupos e estilo único de link

> [Índice da documentação](../README.md) › **Funcionalidades**

> **Atenção:** o menu em 8 grupos descrito aqui foi **substituído** pelo menu de 11 linhas com abas e busca: [`PAINEL_MENU.md`](PAINEL_MENU.md).
> Continua valendo a parte do estilo único de link.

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
| **Catálogo** | Produtos · Categorias e marcas · Preços · Promoções · Estoque *(Operação)* · Comparar produtos *(Inteligência)* · Busca inteligente *(Inteligência)* · Cupons *(08/11, Arq 34; só Administrador)* |
| **Entregas** | Operação de hoje *(Vendas)* · Frete *(Operação)* |
| **Financeiro** | Relatórios · Custos · Desempenho por canal *(Inteligência)* |
| **Loja e empresa** | Status da loja · Dados da empresa · Políticas *(Administração)* · Integrações *(Canais)* |
| **Equipe e segurança** | Usuários e acessos *(Administração)* |

Os grupos **Operação, Inteligência, Canais e Administração** deixam de existir; o total continua sendo 8 grupos. "Operação de
hoje" (o que despachar) vai para **Entregas** junto com o Frete; **Equipe e segurança** tem "Usuários e acessos".

- **Como ficou "Segurança" (o #69 entrou; revisão do #76, N-2):** o plano era o item "Segurança" (`/admin/seguranca`) virar uma linha
  a mais neste grupo, mas ele **fica no rodapé do shell**, ao lado de "Sair" (`src/app/(admin)/admin/layout.tsx`), **não** no
  grupo — é a segurança da **própria conta** (2 etapas, códigos de recuperação, sessões), para qualquer papel, e não uma área de
  administração. O grupo "Equipe e segurança" continua só com "Usuários e acessos". Os dois links do rodapé ainda usam o estilo
  antigo (sublinhado): registrado em [`link-style-pos-69/README.md`](../evidence/link-style-pos-69/README.md). (O comentário no topo
  de `config/admin-menu.ts` ainda fala do item no fim do grupo — fica para o próximo PR que mexer no menu.) O plano de emergência do
  #72 é uma tela **dentro de Usuários**: não vira item de menu. O item "Infinity AI" (PR em pausa) entraria em **Início**.
- **Conflito pequeno:** a estrutura do arquivo é a mesma (um array de grupos). "Equipe e segurança" é o **último** grupo e "Usuários e
  acessos" a última linha, para o acréscimo do #69 não encostar nas linhas que mudaram.
- **Acessibilidade do menu:** cada grupo é uma **lista nomeada** (`aria-labelledby`), com o nome do grupo também no menu recolhido
  (só para leitor de tela); o **divisor entre os grupos do menu recolhido** passa a aparecer (antes era um `<div first:hidden>` que é
  sempre o primeiro filho do seu grupo: nunca aparecia); o item ativo tem `aria-current="page"`; nada essencial depende de hover (a descrição do item continua em
  `title`, como informação extra). Desktop e celular usam a **mesma lista** (no celular, a gaveta, que rola por dentro).

## 3. Estilo único de link
- **Onde vale:** links **de texto** — no meio de frases, "Ver…", "Voltar", paginação, títulos que são links em listas — no painel e
  na loja. **Não vale** para itens de navegação (o menu do painel e o cabeçalho e rodapé da loja têm o seu padrão), botões
  (`Button`, `st-btn`) e cartões clicáveis. **Exceção deliberada (§8):** "Segurança" e "Sair" no rodapé da barra lateral do painel são links
  de texto da conta, não itens de navegação do menu, e usam `ui-link` ("Sair" continua sendo o botão do formulário de saída, só com a aparência de link).
- **O estilo (`.ui-link`, em `globals.css`):** **sublinhado sempre visível** (a cor sozinha não distingue o link: WCAG 1.4.1;
  antes, parte dos links só sublinhava ao passar o mouse, o que deixa o toque sem pista); espessura 1 px, 2 px no hover; a cor é o
  **tom principal de texto da área** (`--ad-ink` no painel, `--st-ink` na loja), peso 500; o **foco** é o anel de foco da área
  (2 px; azul `--ad-focus` no painel, `--st-ink` na loja), que já existia e não é escondido em nenhum caso.
- **Contraste (calculado no teste, WCAG 1.4.3 e 1.4.11), com as cores efetivamente definidas:** texto do link **≥ 14,9:1** no
  painel claro, **≥ 11,8:1** no escuro e **≥ 14,0:1** na loja (claro e escuro), sobre todos os fundos onde o link aparece (página,
  cartão, área suave e as faixas de aviso, perigo, info e sucesso); anel de foco **≥ 3,9:1** (o mínimo exigido é 3:1; o valor mais baixo é sobre o fundo da barra lateral, no tema claro, que o teste passou a conferir no §8; sobre a página e o cartão é ≥ 4,1:1).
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
**14 arquivos, 29 links** (na entrega do #76; hoje são 13: o login saiu da lista e as telas novas do 2FA foram migradas no §7). Arquivos que **PRs abertos** tocam (#64, #69, #70, #72, #71) e o **Financeiro/Custos** mantêm o padrão antigo por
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

## 7. Rodada pós-#69 (2FA): 4 links das telas novas e o login saem da lista
**Por quê.** O #69 (verificação em duas etapas) entrou na `main` (`d1f95a0`) depois do #76 e trouxe **4 links de texto com o padrão
antigo** (sublinhado avulso, `hover:text-ad-ink`) em telas que não existiam quando a varredura foi escrita, e **reescreveu o login**
(`admin/login/page.tsx` não tem mais link com padrão antigo). O teste `link-style.test.ts` faz o seu trabalho e **falha na `main`**:
(a) "nenhum link fora das exceções usa o padrão antigo" (os 4 links) e (b) "cada exceção ainda tem o padrão antigo" (o login já migrou).

**O que muda (só a aparência de 4 links e a lista do teste):**
| Arquivo | Link (texto e destino não mudam) | Antes → depois |
|---|---|---|
| `src/components/admin/login-shell.tsx` | "Voltar para a loja" → `/` | sublinhado avulso + cinza que escurece no hover → `ui-link` |
| `src/components/admin/login-code-form.tsx` | "Entrar com outra conta" → `/admin/login` | igual ao anterior → `ui-link` |
| `src/components/admin/step-up-field.tsx` | "Ative em Segurança" → `/admin/seguranca` | negrito + sublinhado avulso → `ui-link` (peso 500 do estilo) |
| `src/app/(admin)/admin/seguranca/ativar/page.tsx` | "Segurança" → `/admin/seguranca` | sublinhado avulso → `ui-link` |

`EXCECOES` perde `src/app/(admin)/admin/login/page.tsx` (agora **13 arquivos**; os outros 13 foram conferidos um a um e **continuam com o
padrão antigo**, então ficam). **Nada além disso:** nenhuma regra, rota, permissão, texto, ordem, tamanho de alvo, migration ou
dado muda. O estilo é o `.ui-link` já aprovado pelo dono (§3); o CSS não é tocado.

**Impacto.** Tocam telas de **acesso** (login com código, verificação em duas etapas), mas só o atributo `className` de `<Link>`; nada de
lógica de autenticação, sessão, código, permissão ou dado pessoal. O dono vai ver: os dois links do rodapé do login ficam na cor do texto
principal e sublinhados o tempo todo (antes cinza, e só escureciam ao passar o mouse); o aviso âmbar do "passo extra" mostra o link
em cor de texto principal, sublinhado (contraste ≥ 4,5:1 sobre o fundo âmbar, calculado pelo teste).

| Cenário | Como fica |
|---|---|
| Celular/toque (sem hover) | O sublinhado está sempre lá; a pista do link não depende de hover (antes, nos 2 links do login, dependia da cor cinza) |
| Escuro | Mesmos tokens do tema escuro (`--ad-ink`); contraste calculado no teste, inclusive sobre o fundo de aviso |
| Teclado | Anel de foco de 2 px do painel (`.adm :focus-visible`), que o `.ui-link` nunca esconde |
| Alvo de toque | Igual ao de antes (não mudei `padding`/`min-h`): link isolado em `text-xs` continua pequeno; **sugestão fora desta rodada** (decisão do dono): `inline-flex min-h-10 items-center` nos 2 links do login |
| Outro PR aberto trouxer link antigo depois | O mesmo teste falha no PR dele (não na `main`); migra-se com `codemod-links.cjs` |
| Tela de login com resposta lenta, 2FA indisponível, código errado, bloqueio | **Não tocados**: nada de lógica muda, só a classe do link |

**Teste (antes e depois).** O teste já existe e **reproduz o problema**: contra a `main` `d1f95a0` falha com 2 testes vermelhos
(`docs/evidence/link-style-pos-69/before.log`); depois da migração e da retirada do login de `EXCECOES`, os 13 testes passam
(`after.log`). Não afrouxei nenhum teste: só `EXCECOES` encolheu (de 14 para 13 arquivos), como o próprio teste manda.

**Rollback.** Reverter o PR (4 `className` e uma linha de lista). Sem migration, dado, configuração nem rota. Reverter **deixa a `main`
vermelha de novo** no `link-style.test.ts`; se for preciso reverter só a aparência e manter o CI verde, o caminho é pôr os 4 arquivos
em `EXCECOES` (dívida visível), não afrouxar o teste.

## 8. Barra lateral do painel: "Segurança" e "Sair" (achado B-1 do #80)
**Por quê.** Os dois itens do rodapé da barra lateral (e da gaveta no celular) saem de `src/app/(admin)/admin/layout.tsx`, que monta a classe
numa constante (`const link = "… underline … text-slate-600 … ring-sky-600"`) e a passa como `className={link}`. O varredor do
`link-style.test.ts` lê só o texto escrito **dentro** da tag, então **não via** esse padrão antigo (cinza fino, sublinhado avulso, anel azul
avulso). Era a única ocorrência em `src` (conferido por varredura de todas as constantes de texto usadas em `className`).

**O que muda.**
1. **O teste passa a enxergar o caso:** para cada `.tsx`, toda constante de texto do **mesmo arquivo** com o padrão antigo (sublinhado
   avulso, sublinhado só no hover, azul "sky") que apareça dentro de um `className={…}` (em `<Link>`, `<a>`, `<button>` ou qualquer tag) falha
   o teste, a não ser que o arquivo esteja em `EXCECOES`. Nenhuma regra existente foi tocada ou afrouxada; é uma regra a mais. O teste do anel de foco ganhou **um fundo a mais**, o da barra lateral
   (`--ad-subtle`: 3,9:1 no claro e 6,3:1 no escuro, acima do mínimo de 3:1); nada foi removido. **Limites do varredor novo (declarados):** ele só lê constantes de texto do
   **mesmo arquivo** `.tsx`; não enxerga classe montada em objeto (como a variante `link` do `Button` em `ui/index.tsx`, hoje só usada em arquivo que já está em `EXCECOES`),
   vinda de outro arquivo, de um `.ts` ou calculada em tempo de execução. Hoje só o `layout.tsx` tinha esse padrão em `src`.
2. **Os dois itens usam `ui-link`** (o estilo único aprovado): "Segurança" é um `<Link>`; "Sair" continua sendo um **`<button type="submit">`
   dentro do formulário de saída** (é uma ação: encerra a sessão), só com a aparência de link, igual ao "Segurança" ao lado. Some a constante.

**O dono vai ver** (rodapé da barra lateral, computador e gaveta do celular): "Segurança" e "Sair" deixam de ser cinza e finos e passam à cor do
texto principal, sublinhados o tempo todo, peso 500 (como todos os links de texto do painel); o anel de foco passa a ser o do painel
(`.adm :focus-visible`, azul `--ad-focus`) em vez do `ring-sky-600` avulso. **Nada mais muda:** texto, destino, ordem, altura do alvo (a largura cresce só um pouco, pelo peso 500),
formulário e ação de saída são os de antes.

**Impacto.** O arquivo é o `layout` do painel, o mesmo que decide a troca obrigatória de senha e a ativação obrigatória do 2FA, mas **só a
classe do rodapé muda**: nenhuma linha dessa lógica (`mustChangePassword`, `mustEnrollMfa`, `visibleNav`, permissões) é tocada, e o teste
confere por leitura que o `<form action={signOutAction}>` e o `type="submit"` continuam. Sem dado pessoal, dinheiro, pedido, estoque,
migration, rota ou configuração.

| Cenário | Como fica |
|---|---|
| Celular/toque (sem hover) | O sublinhado está sempre lá; a pista do link não depende de hover (antes dependia da cor cinza) |
| Teclado | Tab alcança os dois; anel de foco de 2 px do painel (o `.ui-link` nunca o esconde) |
| Escuro | Mesmos tokens do tema escuro (`--ad-ink`); contraste calculado no teste sobre todos os fundos do painel |
| Menu recolhido (só ícones) | **Já estava cortado antes** e continua: na coluna de 64 px o rodapé não cabe ("Segurança" aparece cortada à esquerda e "Sair" à direita, no antes e no depois; as capturas, em `coordenacao\capturas\barra-lateral-links\` (fora do repositório), mostram os dois). Não é deste PR; achado novo, sugestão de PR próprio (só ícones, com nome para leitor de tela). Pelo teclado os dois continuam alcançáveis |
| Clique duplo em "Sair" / outra aba | Igual a antes: o mesmo formulário e a mesma ação do servidor (`signOutAction`); nada na ação muda |
| Alvo de toque | Igual ao de antes (não mudei `padding`/`min-h`); os links ficam em `text-xs`. **Sugestão fora desta rodada** (decisão do dono): altura mínima de toque nos dois |
| Outro arquivo com a mesma constante antiga | O teste novo falha (e a lista `EXCECOES` continua sendo o único jeito de adiar, com dívida visível) |
| Login, código e 2FA | Não tocados |

**Teste (antes e depois).** Antes: contra a `main` `afc7fb1`, o `link-style.test.ts` com o varredor novo e a conferência do rodapé falha em **2
testes** (a constante antiga do `layout.tsx` e o rodapé sem `ui-link`) — `docs/evidence/sidebar-links/before.log`. Depois: passa. O varredor
novo tem também **teste do próprio varredor** (um trecho de código de exemplo com a constante antiga é acusado; com `ui-link`, ou sem uso em
`className`, não é).

**Rollback.** Reverter o PR (um `className` duas vezes e o teste). Sem migration, dado, configuração nem rota. Reverter só o código deixaria o
teste novo vermelho; o caminho para adiar sem afrouxar é pôr `layout.tsx` em `EXCECOES`.

## 9. Menu recolhido: o rodapé vira dois ícones (achado do #85)
**Por quê.** Com o menu recolhido a barra lateral fica com 64 px (cerca de 39 px úteis, descontada a borda) e o rodapé continuava sendo o texto "Segurança" + "Sair" + ícone, cerca de 110 px,
centralizado e sem quebra: vaza dos dois lados e **"Segurança" aparece cortada à esquerda e "Sair" cortado à direita** (provas: `5-menu-recolhido/` das capturas
do #85, em `coordenacao\capturas\barra-lateral-links\`, antes e depois; já era assim na `main`). "Sair" é uma ação essencial.

**O que muda.**
1. **Componente novo de servidor `AccountActions`** (`src/components/admin/account-actions.tsx`). *Expandido*: exatamente o markup do #85 ("Segurança" como `<Link>` e "Sair" como
   `<button type="submit">` num formulário, ambos `ui-link`). *Recolhido*: um **componente de cliente `AccountActionsCompact`** (`account-actions-compact.tsx`, cliente por causa do estado do
   rótulo; a ação do servidor chega por prop) com dois botões-ícone de **40 × 40 px** empilhados a **8 px** um do outro e centrados (Segurança: escudo com visto; Sair: seta de saída), cada um com **nome
   acessível (`aria-label`)** e um **rótulo visível ao receber foco por teclado e ao passar o mouse**, aberto à direita da coluna (o rótulo é `aria-hidden`: o nome já vem do `aria-label`, sem leitura dupla).
   O formulário de saída é um só em cada modo.
2. `layout.tsx` monta os dois nós (`signOut` e `signOutCompact`) do mesmo componente e da mesma `signOutAction`.
3. `shell.tsx`: o rodapé do menu recolhido usa `signOutCompact` (sem o ícone solto de saída que ficava ao lado do texto); o expandido e a **gaveta do celular não mudam**; a
   coluna recolhida ganha `z-20` para o rótulo aparecer por cima do conteúdo (a coluna é `sticky` e cria o próprio contexto de empilhamento: o rótulo vale `z-20` frente à página, e o mais alto do conteúdo do painel é `z-10`).
4. Teste que lê o #85 passa a ler o componente novo (mesmas expressões; só mudou o arquivo onde o markup mora).

**Rótulo e a WCAG 1.4.13 (conteúdo que aparece no foco ou no hover, AA).** Achado da autorrevisão: a primeira versão (rótulo só em CSS, `pointer-events-none`) não deixava levar o ponteiro até o rótulo
e não tinha como dispensá-lo sem mexer no foco. Agora o rótulo é **sobrevoável** (mora dentro do invólucro que escuta o mouse e encosta no ícone, `pl-2`, sem vão), **dispensável** (Esc o fecha sem mover o foco nem o
ponteiro; ouvido na janela só enquanto aberto) e **persistente** (fica enquanto o foco ou o mouse ficam; Esc vale até os dois saírem). O estado é uma função pura testada (`rotuloReducer`). Só **foco de teclado**
(`:focus-visible`) abre pelo foco: o clique de mouse no botão não conta (navegador sem esse seletor, Safari < 15.4 ou Firefox < 85: qualquer foco abre). O hover vale só para **mouse de verdade**
(`pointerType === "mouse"`): em tablet o toque não abre o rótulo nem o deixa preso (lá não há Esc).

**Regra "nada essencial só no hover".** O nome vem do `aria-label` (leitor de tela) e aparece na tela **no foco por teclado** e ao passar o mouse. Declarado: em tela de toque com o menu
recolhido (tablet ≥ 768 px) o rótulo não aparece, mas os ícones são os convencionais (escudo e seta de saída) e o recolhido é uma escolha da pessoa; o celular usa a gaveta, que não muda.

**O dono vai ver** (computador, menu recolhido): no pé da coluna, dois ícones centrados em vez de texto cortado; ao navegar por teclado ou passar o mouse, o nome aparece ao lado.

**Impacto.** Arquivos: a casca (`shell.tsx`), o `layout` do painel (só a montagem do rodapé; nenhuma linha de `mustChangePassword`, `mustEnrollMfa`, `visibleNav`, permissões ou
redirects é tocada) e um componente novo. A ação de sair é a mesma (`signOutAction`), no mesmo formulário. Sem dado pessoal, dinheiro, pedido, estoque, migration, rota ou configuração.

| Cenário | Como fica |
|---|---|
| Teclado | Tab alcança os dois ícones; o rótulo aparece no foco; **Esc o fecha** sem tirar o foco; Enter/Espaço ativam (link e botão nativos); anel de foco do painel |
| Leitor de tela | "Segurança, link" e "Sair, botão" (o `aria-label`); ícones e rótulo visual são `aria-hidden` |
| Mouse | O rótulo aparece ao passar e **não some ao levar o ponteiro até ele** (WCAG 1.4.13); Esc o fecha; o clique funciona na área toda de 40 × 40 px (o rótulo não é área de clique) |
| Alvo de toque / clique | 40 × 40 px, a 8 px um do outro (antes: texto de ~16 px de altura, cortado). "Sair" não pede confirmação (também não pedia antes): o espaço de 8 px reduz o toque por engano |
| Clique duplo em "Sair" / outra aba | Igual a antes: o mesmo formulário e a mesma ação do servidor |
| Primeira pintura | O estado recolhido vem do `localStorage` depois do carregamento (já era assim): a página abre expandida e recolhe em seguida; o rodapé acompanha |
| Expandido e gaveta do celular | Não mudam (o teste confere o markup e as capturas mostram os dois) |
| Escuro | Mesmos tokens do tema escuro; o contraste dos ícones sobre o fundo da barra é conferido no teste (≥ 4,5:1) |
| Rótulo na borda da tela | Abre para a direita da coluna, dentro da janela; fica por cima do conteúdo (a coluna é `z-20`, o conteúdo chega a `z-10`; o `z-50` do rótulo vale dentro da coluna) |
| Zoom de 200 % ou texto grande | Com zoom alto a janela fica abaixo de 768 px CSS e o painel vira **gaveta** (texto expandido, sem mudança); com zoom menor a coluna continua de 64 px e o rótulo abre ao lado, sem depender da largura da coluna |
| Login, código e 2FA | Não tocados |

**Teste (antes e depois).** `src/components/admin/__tests__/shell-rodape.test.ts` (novo) renderiza o componente nos dois modos e lê a casca e o layout. Antes (base `claude/sidebar-links`
`d1eec4b`, com o doc e o teste, sem a mudança): 3 vermelhos pelo motivo certo (a casca não tem `signOutCompact`; a coluna não tem `z-20`; o layout não monta o componente) e os 6 de renderização **pulados**
(o componente ainda não existia, o carregamento falha). Rodada 2, depois da autorrevisão (WCAG 1.4.13), com o teste revisado contra o código da rodada 1: o componente de cliente ainda não existe e os 11 testes de
renderização e do rótulo ficam bloqueados — `docs/evidence/menu-recolhido-rodape/before.log` (as duas rodadas). Depois: passa. Nenhuma asserção existente foi afrouxada (o teste do #85 só troca o arquivo que lê). O teste novo ganhou, na rodada 2, o contraste do rótulo e os testes do estado do rótulo.

**Rollback.** Reverter o PR (um componente, um prop e um teste). Sem migration, dado, configuração nem rota; volta ao rodapé de texto (cortado) do menu recolhido.
