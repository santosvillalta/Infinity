# Recomendações da revisão de interface — impacto, falhas e rollback

> [Índice da documentação](../README.md) › **Funcionalidades**

> Branch `claude/uiux-recommendations`, empilhada sobre o PR #40 (fotos nos pedidos), base `main` `a3d563c` (11/10/2026).
> Recomendações da prévia UI/UX que o dono pediu para colocar na fila. Aguarda aprovação visual e revisão independente.

## 1. O que entra

| # | Mudança | Arquivos | Tipo |
|---|---|---|---|
| 3 | Lista de produtos com foto, preço atual na loja (menor pack) e estoque disponível | `products.service.ts` (`productListOverview`), `admin/produtos/page.tsx` | leitura nova |
| 4 | Entrar, confirmar código, esqueci e redefinir senha: botão sempre ativo; ao enviar, o campo vazio é apontado | `store/account/auth-forms.tsx`, `auth-validation.ts` | apresentação (tela de acesso) |
| 5 | Fim da Visão geral sem repetir a faixa do topo: sai "Operação de hoje"; "Precisa de atenção" vira "Outros pontos de atenção" sem as filas da faixa e sem linhas zeradas | `admin/page.tsx` | apresentação |
| 7 | Packs em lista no celular, com preço à direita | `product/purchase-panel.tsx` | apresentação |
| 8 | Aviso de React "key" (modo dev): `key` no "Sair" passado do layout ao `AdminShell` | `admin/layout.tsx` | apresentação |
| 9 | Atalhos de período no Financeiro (Hoje, 7 dias, 30 dias, Este mês, Mês passado; dias de Brasília) | `admin/financeiro/page.tsx`, `admin/date-shortcuts.ts` | apresentação |

Ficam fora deste PR: fotos em "Meus pedidos" (espera o #38), próxima ação no pedido do painel (espera #36 e #38),
estilo único de link (251 ocorrências em 38 arquivos — PR próprio) e atalhos na lista de pedidos (o filtro de datas
dela lê o dia em UTC; corrigir é regra do service de pedidos — decisão da coordenação).

## 2. Tela de acesso (item 4)

- Só confere o que o botão desativado já conferia antes (campos preenchidos; código com 6 dígitos) antes de chamar o servidor; ao falhar, o foco vai para o primeiro campo marcado. Formato do e-mail, senha certa, validade do código, limites de
  tentativas e mensagens neutras continuam no servidor, sem mudança (`entrar/actions.ts` não foi tocado).
- A checagem local não envia nada e não revela se a conta existe (mensagens fixas: "Informe o e-mail da sua conta.").
- Teste: `store/account/__tests__/auth-validation.test.ts` (escrito antes; falhou com o módulo ausente). E2E `conta.spec`
  continua verde.

## 3. Cenários de falha

| Cenário | Efeito |
|---|---|
| Clique duplo / reenvio em "Entrar" | igual a antes: o botão desativa enquanto envia (`pending`) |
| Campo preenchido pelo navegador sem evento | o botão não fica mais travado; se o valor não chegou ao estado, a mensagem aponta o campo |
| Papel sem `products.read` | `productListOverview` recusa (mesma permissão da lista) — teste |
| Menor pack desativado | usa o menor pack ATIVO com preço; inativos não contam nas opções — teste |
| Um produto falha na leitura (ex.: removido no meio) | só ele mostra "—"; a lista continua — teste. Leitura é por produto (preço e estoque reaproveitam as regras da loja): N+1 conhecido, página de até 25 itens; versão em lote fica para depois |
| Produto sem preço na loja / sem estoque | "sem preço na loja" e "0 disponíveis", nunca zero inventado no preço — teste |
| Leitura da faixa "Para fazer agora" falha | "Outros pontos de atenção" mostra todas as linhas; some só a linha com o mesmo destino e a mesma contagem de um item que a faixa exibe (`withoutStripDuplicates`, teste) |
| Dinheiro, estoque, reserva, pedido | nada muda: nenhuma escrita nova; preço e estoque reaproveitam `publicOfferPrice` e `getStock` |

## 4. Rollback

Fechar o PR, ou `git revert -m 1 <merge>` depois. Sem migration, dado ou configuração.
