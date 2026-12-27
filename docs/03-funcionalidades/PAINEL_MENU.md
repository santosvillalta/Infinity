# Painel: menu em 11 linhas, abas e busca de telas

> [Índice da documentação](../README.md) › **Funcionalidades**

> Pedido do dono (22/12/2026): "da uma olhada tambem no painel do adm se tem muitas opççoes e se pode ser condensado de alguma
> forma, porque eu ja estou me perdendo no painel". Desenho aprovado no mesmo dia: "sim, aprovo o menu novo e a tela Guias".
> Substitui o menu em 8 grupos de [`UIUX_MENU_E_LINKS.md`](UIUX_MENU_E_LINKS.md). Não toca dinheiro, pedido, estoque nem dados.
> Sem migration.

## 1. O problema, medido
O Administrador via 34 itens em 8 grupos. No computador a lista tinha quase o dobro da altura da tela (1.728 px numa tela de
900), e metade ficava escondida.

## 2. Como ficou
Cada linha do menu abre a primeira tela que a pessoa pode ver; as outras telas do mesmo assunto aparecem como **abas no alto**.

| No menu | Abas |
|---|---|
| Início | Visão geral · Centro de atenção |
| Pedidos | Todos os pedidos · Despachar hoje · Cancelamentos e devoluções |
| Orçamentos | (uma tela só) |
| Mensagens | Conversas · Perguntas · Avaliações |
| Produtos | Produtos · Categorias e marcas · Preços · Custos |
| Estoque | (uma tela só) |
| Promoções | Campanhas · Cupons · Parceiros |
| Clientes | Lista de clientes · Privacidade (LGPD) |
| Relatórios | Faturamento e lucro · Por canal · Funil de compra · Comparar produtos · Buscas na loja · Insights |
| Páginas do site | Projetos · Pacotes de manutenção · Políticas · Guias *(27/12, R-224; só Administrador)* |
| Configurações | Dados da empresa · Frete · Usuários e acessos · Integrações · Importar vendas do ML · Status da loja |

Nomes que mudaram: Operação de hoje → **Despachar hoje**; Pós-venda → **Cancelamentos e devoluções**; Atendimento (tela do
painel) → **Conversas**; Relatórios/Financeiro → **Faturamento e lucro**; Desempenho por canal → **Por canal**; Busca inteligente
→ **Buscas na loja**; Pedidos de privacidade → **Privacidade (LGPD)**; Importação → **Importar vendas do ML**. O título da tela
acompanha a aba. **O que o cliente lê não mudou** ("Minha conta → Atendimento" continua assim). Dentro das telas de Projetos a
palavra "trabalho" continua (ex.: "Cadastrar trabalho"): só o nome da tela mudou.

- **Abas só na tela principal** de cada item. Dentro de um pedido, de um produto ou de uma conversa há o "voltar" (e o produto já
  tem as próprias abas).
- **Uma só tela permitida na linha:** a linha leva o nome da tela (o Financeiro vê "Custos"; o Estoque vê "Campanhas").
  Exceção: "Início" continua "Início", o mesmo nome da barra do celular.
- **Contadores:** a linha do menu soma as pendências das abas dela; cada aba mostra o seu. A barra de baixo do celular usa o
  mesmo total e a mesma cor para o atalho com o nome da entrada ("Pedidos"); "Conversas" é uma tela e conta como a aba dela.
- **"Ir para uma tela…"** no alto do menu: acha por nome novo ou antigo, sem acento ("cupom", "frete", "lucro", "pos venda").
  Enter abre o primeiro resultado. Procura só **telas**, nunca pedido, cliente ou produto, e nada vai ao servidor.
- **Celular:** o menu é a gaveta de sempre (com a busca no alto) e a barra de baixo continua igual. Abas e resultados têm 44 px.

## 3. O que NÃO muda (regra de ouro)
Nenhuma tela some; os endereços são os mesmos (favoritos e links guardados continuam); `routePermissions`, middleware e a
recusa nos services continuam como eram. Os quatro papéis veem **exatamente as mesmas telas** de antes. Abas e busca saem do
mesmo `visibleNav`: quem não pode abrir uma tela não a vê em lugar nenhum. Esconder continua não sendo autorização.

## 4. Onde está no código
| O quê | Arquivo |
|---|---|
| Linhas, abas, nomes e palavras da busca | `config/admin-menu.ts` (grupo = linha; itens = abas; `keywords`) |
| Menu, abas, contadores, gaveta do celular | `src/components/admin/shell.tsx` |
| Busca (tela e regra) | `src/components/admin/screen-search.tsx`, `screen-search-model.ts` |

**Tela nova no painel** (ex.: Guias): acrescentar o item no grupo certo de `config/admin-menu.ts` (entra como aba, depois das que
existem) **e** a rota em `routePermissions`. No máximo 6 abas por linha (há teste).

## 5. Falhas previstas
| Cenário | O que acontece |
|---|---|
| Papel sem acesso à primeira aba da linha | a linha abre a primeira aba permitida |
| Papel com uma só tela na linha | a linha leva o nome da tela; não há faixa de abas |
| Linha sem nenhuma tela permitida | a linha não aparece |
| Endereço digitado de tela não permitida | middleware recusa, como antes |
| Busca sem resultado | "Nenhuma tela com esse nome." (também dito ao leitor de tela) |
| Menu recolhido no computador | fica um botão de lupa: ele abre o menu com o cursor na busca |

## 6. Testes
- `config/__tests__/admin-menu.test.ts`: as 11 linhas e abas; nenhuma tela perdida; telas por papel e permissões **iguais às de
  antes** (listas congeladas); mapa de rotas idêntico.
- `src/components/admin/__tests__/shell-menu.test.ts` e `screen-search.test.ts`; `tests/db/admin-hud.test.ts`.
- E2E `fluxos-criticos` (menu, abas e busca a 390 e 1366, e o que o Estoque não vê). Os testes "não aparece" conferem pelo
  endereço (`a[href]`), não pelo nome do link: pelo nome passariam à toa depois de um nome novo.

## 7. Rollback
Reverter o PR. Nada fica no banco.
