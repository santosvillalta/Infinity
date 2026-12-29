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
- **Loja, páginas de compra e pagamento** (`/checkout`, `/pedido/…`, `/minha-conta/pedidos…` (acompanhamento na conta)): texto próprio e obrigatório "Se você acabou de pagar, não pague de novo: veja seus pedidos ou fale com a gente." — e NÃO diz que o carrinho continua guardado (depois do pagamento não é verdade).
- **Painel:** sem internet (`navigator.onLine` falso) troca a frase por "Parece que a internet caiu…". A frase "o texto longo fica guardado neste computador por 12 horas" entrou na **parte B** (`RASCUNHO_LOCAL.md`), junto com o rascunho que a torna verdadeira (a loja e a tela de último recurso nunca a dizem; um teste trava isso).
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
| Banco fora, layout do painel quebra | **Limitação conhecida (r278):** quem já entrou no painel e vê o banco cair ainda pode ver a tela padrão do Next (o caminho passa pelo `src/middleware.ts`, que NÃO foi tocado aqui). Registrado como **R-244** (tela do painel sem mensagem amigável quando o banco não responde; sem piora; PR próprio com revisão de segurança). `src/app/error.tsx` cobre o resto (falha do layout sem sessão). |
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

## Acertos da r278 (29/12)
- A rota de teste `/admin/dev-forcar-erro` declara a permissão mais restrita no mapa de rotas (`users.write`, só o Administrador), checada também na própria página; segue sem item de menu e dá 404 em produção antes de qualquer coisa.
- `/minha-conta/pedidos` e o pedido da conta usam o MESMO texto da página de compra ("não pague de novo").
- Tela de último recurso (texto aprovado pelo dono em 29/12, segundo a coordenação): "A loja não conseguiu carregar agora. Tente de novo em instantes. Se você acabou de pagar, não pague de novo."
- Testes novos travam: trava de produção das duas rotas de teste, `router.refresh()` + `reset()` do "Tentar de novo" (loja e painel), botão do último recurso (recarrega) e a cópia da frase entre `global-error.tsx` e o texto central.
