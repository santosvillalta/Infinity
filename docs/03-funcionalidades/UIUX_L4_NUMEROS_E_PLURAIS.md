# Números e plurais em bom português — lote L4

> [Índice da documentação](../README.md) › **Funcionalidades**

> Lote **L4** da auditoria de design de 24/10/2026 (Visual 3). O dono aprovou o lote pela prévia. Branch `claude/visual3-l4-numeros`,
> base `main` `e92c969`. Escrito ANTES do código. Precisa do "sim" do dono nas capturas antes/depois, registrado no PR pela coordenação.

## 1. O problema
- **Plurais de sistema antigo:** "pedido(s)", "sessão(ões)", "item(ns)", "dia(s)", "produto(s)" em ~35 arquivos de tela.
- **Porcentagem com ponto:** "62.2%", "0.0%", "(23.1%)" no Financeiro, em Custos, na Visão geral e no detalhe do item do pedido. Canais e
  Promoções já usam vírgula, porque cada tela tinha o seu formatador.
- **Milhar sem ponto:** "43000" unidades e "≈ 40312 dia(s)" no Funil por produto.

## 2. O que muda (só apresentação; nenhuma conta muda)
1. **Formatador único** `src/lib/pt-format.ts`:
   - `num`: 43000 → "43.000";
   - `plural`: 1 pedido, 0 pedidos, 2 pedidos;
   - `pct`: 0,622 → "62,2%"; nulo → "—".

   Os três formatadores de porcentagem que já existiam passam a usar este: `finance-ui.pct` (era o do ponto), `analytics-ui.pct1` e
   `promocoes/format.pct`. Nome e assinatura continuam os mesmos.
2. **Plural certo** nas telas do painel e em 2 da loja. Frases com adjetivo concordam ("1 pedido pago", "2 pedidos pagos"). "X de Y
   pedidos" concorda com o total.
3. **Milhar com ponto** no estoque e nos dias de cobertura do Funil por produto.

**Fora deste lote:**
- textos gerados por **services** (`src/modules/**`: Status da loja, Insights, sugestões de promoção). Mexer neles é mexer em
  service, e cada um tem testes próprios; ficam para um lote de conteúdo;
- telas de PRs abertos: Orçamento (#113), Importação e Custos (L3), lista de Produtos (#115);
- o "e-mail" que quebra no hífen na loja: fica para um lote próprio. Pede um ajuste em vários textos de conta, e este lote já é grande.

## 3. Impacto
- **Painel:** Visão geral, Pedidos, Orçamentos (lista), Financeiro, Categorias, Marcas, Funil (3 telas), Busca, Canais, Frete,
  Empresa, Privacidade, Status, Centro de atenção (item), Indicador, Estoque (item), Produto (editar), Promoções (2 telas) e
  componentes (`analytics-ui`, `charts`, `finance-model`, `image-dropzone`, `promotion-wizard`, `shell`, `shipping-test`).
  Também 2 mensagens de ação: rastreio e fotos.
- **Loja:** envio de fotos na conta e a contagem do assistente de manutenção (só para leitor de tela).
- **Dinheiro:** `finance-model.ts` só troca a palavra "pedido(s)" nas notas de pendência. Os números, as regras e quando a nota aparece
  não mudam. Os testes `finance-model` e `finance-review` mudam só a frase esperada (declarado).
- **Testes:**
  - novo `src/lib/__tests__/pt-format.test.ts`;
  - novo `src/components/admin/__tests__/l4-plurais.test.ts`, que varre as telas do lote e falha se sobrar "(s)", "(ões)", "(ns)" ou "(is)".

## 4. Cenários de falha
| Falha | Efeito | Como notar |
|---|---|---|
| Plural errado no singular/zero | "1 pedidos" ou "0 pedido" | teste do `plural` (0, 1, 2) |
| Porcentagem muda de valor | número errado no painel | teste do `pct` (mesmo arredondamento de antes, só a vírgula) |
| Um texto que um teste E2E procura muda | E2E falha no CI | busquei os textos trocados em `tests/e2e`; os ajustes estão declarados no PR |

## 5. Rollback
Reverter o PR. Só texto de tela e um formatador, sem dado, migration ou configuração.
