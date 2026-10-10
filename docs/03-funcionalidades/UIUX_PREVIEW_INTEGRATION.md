# Prévia UI/UX integrada à `main` — impacto, falhas e rollback

> [Índice da documentação](../README.md) › **Funcionalidades**

> Branch `claude/uiux-preview-integration`, base `main` `da25036` (10/10/2026). Origem: patch local da sessão
> "Revisão UI/UX" (commits `fff8ecb` e `0106b63`, feitos sobre a `main` antiga `e8d483a`), nunca publicado antes.
> Mudança **só de apresentação**. Escrito antes do merge, como pede a regra de segurança do `CLAUDE.md`
> (o checkout é tocado, ainda que só na aparência). Aguarda a aprovação visual do dono e uma revisão independente.

## 1. O que muda

| # | Tela | Arquivos |
|---|---|---|
| 1 | Login do painel no design system do painel, com a marca da loja | `admin/login/page.tsx`, `components/admin/login-form.tsx` |
| 2 | Visão geral: faixa "Para fazer agora" (mesmas contagens do menu) e "Mais filtros" recolhível | `admin/page.tsx`, `components/admin/todo-model.ts` |
| 3 | Tabelas do painel em cartão compacto no celular; abas de situação numa faixa com rolagem | `components/admin/ui/index.tsx`, `globals.css`, `pedidos`/`produtos`/`estoque`/`pos-venda/page.tsx` |
| 4 | Barra de atalhos fixa no celular (Início, Pedidos, Conversas, Produtos, Mais) | `components/admin/shell.tsx`, `components/admin/toast.tsx` |
| 5 | Ações da lista de produtos em ordem fixa; destaque com rótulo | `admin/produtos/page.tsx` |
| 6 | Cadastro de produto com 6 campos à vista e grupos recolhíveis | `components/admin/product-form.tsx` |
| 7 | Mesma marca na loja e no painel | `components/store/brand.tsx`, `shell.tsx` |
| 8 | Página "não encontrada" em português (dentro da loja e na raiz) | `(storefront)/not-found.tsx`, `app/not-found.tsx` |
| 9 | Barra de compra do celular desde o início da página de produto; WhatsApp acima das barras fixas | `product/purchase-panel.tsx`, `whatsapp-fab.tsx`, `cart/sticky-total-bar.tsx`, `globals.css` |
| 10 | Checkout em modo foco (cabeçalho e rodapé mínimos); convite de conta mantido, com a explicação de como o cliente sem conta acompanha o pedido | `site-header.tsx`, `focus-aware.tsx`, `(storefront)/layout.tsx`, `checkout/checkout-flow.tsx` (só o convite da etapa 1) |
| 11 | Foto que falha vira a ilustração da peça | `safe-img.tsx`, `product-tile.tsx`, `product-gallery.tsx`, `carrinho/page.tsx` |

Não muda: nenhum service, server action, schema, migration, `config/`, job, webhook, integração, cálculo de preço,
frete, estoque, reserva, cobrança ou estorno; nenhuma regra de permissão (o servidor continua autorizando cada rota).

## 2. Adaptações em relação à prévia

1. **WhatsApp**: a `main` trocou o botão por `WhatsAppFab` (some no orçamento e na manutenção). A classe `st-wa`
   da prévia foi para dentro dele; o `</FocusAware>` fecha antes do botão.
2. **Carrinho**: a barra de total também leva `st-buybar`, então o WhatsApp sobe acima dela no celular.
3. **Aviso de sucesso do painel** (`toast.tsx`): só fecha no botão; no celular passa a ficar acima da barra de atalhos.
4. **Cadastro de produto**: campo inválido dentro de grupo fechado abre o grupo antes do aviso do navegador.
5. **"Para fazer agora"**: na prévia, falha ao ler as contagens virava `{}` e a faixa dizia "Tudo em dia". Agora a
   falha mostra um aviso neutro e "Tudo em dia" vale só para as filas que a pessoa acompanha (teste em
   `components/admin/__tests__/todo-model.test.ts`, vermelho na lógica da prévia, verde agora).
6. **Convite do checkout** (decisão do dono, 10/10): a prévia encolhia o convite para uma linha com botão secundário.
   Ficou o convite original (vantagens + botão principal "Entrar ou criar conta") e, abaixo de "Ou continue sem
   cadastro.", o que existe para quem não entra: e-mails do pedido (recebido, pagamento aprovado, envio, entrega,
   cancelamento, estorno), consulta em "Meus pedidos" com número + código por e-mail, e conta com o mesmo e-mail
   para pedir cancelamento ou devolução.

## 3. Análise de impacto

- **Checkout**: `checkout-flow.tsx` só acrescenta texto ao convite "Entre na sua conta" (mantém os textos que o
  `conta.spec` procura). Estado, validação, ações, envio, Checkout Pro e criação do pedido não mudam.
  O cabeçalho em modo foco é escolhido pela rota (`usePathname`, também no HTML do servidor). Saídas mantidas:
  marca → início, "Voltar ao carrinho" e o rodapé curto (trocas, privacidade, envio, atendimento em nova aba).
  Quem está logado não vê "Minha conta/Sair" no checkout (volta ao sair dele).
- **Pós-pagamento** (`/pedido/[id]`, retorno do Mercado Pago, `meus-pedidos`): fora de `/checkout`, sem modo foco.
- **Painel**: a Visão geral chama `getNavBadges` uma segunda vez (o layout já chama para o menu): ~6 contagens a mais
  por carregamento, só leitura. Os atalhos do celular são filtrados pela navegação que o servidor já entregou para o
  papel do usuário; esconder não substitui autorização (middleware + services continuam valendo).
- **Tabelas** (`DataTable`): CSS novo só abaixo de `md`; no computador a tabela é a mesma. Todas as tabelas do
  painel passam ao cartão compacto (sem papel `m`, a 1ª célula vira o título).
- **Coordenação**: `shell.tsx` também é alterado pela Infinity AI (imports e mapa de ícones). Junção testada sem
  conflito com `claude/infinity-ai-integration`, `claude/r33-r57-trusted-ip` e `claude/local-demo-docker`.

## 4. Cenários de falha (regra do dono)

| Cenário | Efeito desta mudança | Evidência |
|---|---|---|
| Resposta perdida / atraso do provedor / provedor fora | nenhum: nenhuma chamada a provedor muda | suíte `checkout-pro` (11/11) |
| Duplicidade / clique duplo em "Finalizar" | nenhum: botão e ação de criar pedido intactos | `checkout.spec` H (duplo clique cria UM pedido) |
| Concorrência (estoque, reserva, cobrança) | nenhum: nenhum service tocado | Vitest de banco (1553/1555; 2 falhas conhecidas do Windows) |
| Acesso de outra pessoa ao pedido | nenhum: R-71 intacto; a 404 nova não substitui o redirecionamento para "meus pedidos" | `checkout.spec` I (cookie fabricado), suíte `main` |
| Leitura das pendências falha | aviso neutro, nunca "Tudo em dia" | `todo-model.test.ts` |
| JavaScript não carrega no checkout | modo foco já vem no HTML do servidor; o formulário depende de JS como antes | `checkout.spec` modo foco (desktop e celular) |
| Foto falha antes de o JavaScript carregar | `SafeImg` confere `complete && naturalWidth === 0` ao montar | capturas da loja |
| Atalhos do celular para rota sem permissão | não aparecem; se a URL for digitada, o servidor bloqueia como antes | suíte `main` (RBAC do painel) |

## 5. Rollback

- **Antes do merge**: fechar o PR; nada chegou à `main`.
- **Depois do merge**: `git revert -m 1 <merge>` (só código de interface; sem migration, sem dado, sem configuração).
  Nenhuma limpeza de banco é necessária. Reverter parcialmente é possível por arquivo, pois as telas são independentes:
  o modo foco está em `site-header.tsx` + `focus-aware.tsx` + `(storefront)/layout.tsx`; a barra do celular em `shell.tsx`.
- Sinais para reverter: queda de conversão no checkout, reclamação de cliente sem saída no checkout, equipe sem
  acesso a uma tela pelo celular, tabela do painel ilegível em algum aparelho.

## 6. Testes rodados (Windows, banco `_test` próprio, adapters de teste)

- `pnpm typecheck`, `pnpm lint` (0 erros; avisos antigos fora desta mudança), Vitest completo, `next build`
  (no Windows só a cópia final `standalone` falha por permissão de link simbólico), E2E `main`, `endereco` e
  `checkout-pro` com servidor externo (`E2E_BASE_URL`) e porta conferida por processo. Números e capturas no PR.
