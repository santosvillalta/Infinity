# Página de erro amigável (R-234, parte A)

Desenho aprovado pelo dono em 29/12/2026 ("sim para os cinco"). Este PR é só a **parte A: as telas de erro**. A parte B (guardar o que a pessoa digitou no painel) vem em outro PR; a parte C (página estática quando o servidor inteiro cai) é de servidor e fica fora.

## O que muda para quem usa
Antes: erro ao montar uma tela (banco fora, falha no cabeçalho da loja, falha no painel) mostrava a tela padrão do Next, em inglês, trocando a página inteira. Agora há quatro telas, todas em português, sem texto técnico:

| Arquivo | Quando aparece | O que mostra |
|---|---|---|
| `src/app/global-error.tsx` | nem o layout raiz carregou (último recurso) | "Estamos com um problema." + Tentar de novo + Ir para o início. Estilo embutido (não depende do CSS do app), claro/escuro automático |
| `src/app/error.tsx` | falha no layout da loja ou do painel | mesma mensagem, no visual do site (loja) ou do painel, conforme o endereço (`/admin…`) |
| `src/app/(storefront)/error.tsx` | falha numa página da loja (cabeçalho e rodapé ficam) | "Não conseguimos abrir esta página agora. O problema é nosso, não seu." + Tentar de novo + Voltar para o início + 2 caminhos do 404 |
| `src/app/(admin)/admin/error.tsx` | falha numa tela do painel (menu fica) | "Não conseguimos carregar esta tela agora." + Tentar de novo + Voltar para a seção + "Código para o suporte" |

Regras de texto:
- **Nunca** aparece a mensagem do erro, caminho de arquivo ou pilha (só o `digest` — um código curto do Next que casa com o registro do servidor — e só no painel).
- **Loja, páginas comuns:** "o seu carrinho continua guardado neste aparelho" (o carrinho é uma linha no banco ligada ao cookie `infinity_cart`; erro de tela não a apaga; vale no mesmo aparelho).
- **Loja, páginas de compra e pagamento** (`/checkout`, `/pedido/…`): texto próprio e obrigatório "Se você acabou de pagar, não pague de novo: veja seus pedidos ou fale com a gente." — e NÃO diz que o carrinho continua guardado (depois do pagamento não é verdade).
- **Painel:** sem internet (`navigator.onLine` falso) troca a frase por "Parece que a internet caiu…". **Não** promete guardar o que foi digitado (isso só entra na parte B, quando existir o rascunho local; um teste trava a ausência da frase).
- Fora do desenho aprovado, por segurança: a tela de último recurso **não** diz "Já foi avisado". O aviso automático existe (R-23, `onRequestError`), mas depende do banco e do e-mail, justo o que pode estar fora; não prometemos o que não podemos garantir.

## O que NÃO muda
Rotas, permissões, 404 (loja, painel e geral), `/api/health`, dados, migrations, carrinho e compra (só aparece um texto quando a página de compra falha). O erro continua indo ao log do servidor e ao alerta R-23; nada é enviado a analytics.

## Análise de impacto
- **Risco principal:** uma tela de erro que também falha. Por isso as quatro **não importam banco, serviços, autenticação nem configuração de ambiente** (teste de leitura do código, igual ao do 404 geral, L5) e a última (`global-error`) só usa React e estilo embutido.
- **Dinheiro/pedido:** nenhum código de pagamento, pedido ou estoque muda. O texto da página de compra é fixo e orienta a **não pagar de novo** (lado seguro). Revisão de quem faz dinheiro é pedida mesmo assim, por causa desse texto.
- **Dado pessoal:** nenhum é lido ou mostrado. O `digest` é um hash do Next, sem conteúdo.
- **Rota de teste:** `/dev/forcar-erro` (loja) e `/admin/dev-forcar-erro` (painel) existem só para o teste de ponta a ponta forçar um erro. Em produção (`isProductionRuntime`) respondem 404 — mesmo padrão de `/dev/caixa-de-saida`.

## Cenários de falha pensados
| Cenário | Resultado |
|---|---|
| Banco fora, layout da loja quebra | `src/app/error.tsx` (sem banco) mostra a variante da loja |
| Banco fora, layout do painel quebra | `src/app/error.tsx` mostra a variante do painel (sem consultar a sessão) |
| Quebra no próprio layout raiz | `global-error.tsx`, estilo embutido |
| "Tentar de novo" com o problema ainda ativo | mostra o erro de novo; sem laço automático, sem contador |
| Clique duplo em "Tentar de novo" | só pede a página de novo; nada é gravado |
| Falha na página de pagamento depois de pagar | texto "não pague de novo", com caminho para os pedidos e o atendimento |
| Sem internet no painel | frase "internet caiu"; o botão continua funcionando |
| Falha numa rota de seção desconhecida do painel | "Voltar para a visão geral" |

## Como desfazer
Reverter o PR (apagar os 4 arquivos de erro e as 2 rotas de teste): volta à tela padrão do Next. Sem migration, sem dado.

## Testes
`src/components/errors/__tests__/error-pages.test.ts` (leitura de código + renderização real), `src/lib/__tests__/error-screen.test.ts` (regras puras), `tests/e2e/pagina-de-erro.spec.ts` (erro forçado de verdade, celular e computador).
