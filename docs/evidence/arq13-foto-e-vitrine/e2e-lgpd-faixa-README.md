# E2E "faixa acima da barra de compra" (CI do #159, run 40979538344)

**Antes.** `lgpd-estatistica.spec.ts:91` falhou no CI: faixa terminando em 700 com a barra começando em 627,5. O trace mostra a ordem:
a faixa (que vem do LAYOUT da loja, visível também no catálogo) foi medida aos ~1,2 s, e a barra só foi contada aos ~1,6 s. O clique
no produto é uma navegação do lado do cliente, então `waitForLoadState("load")` não esperava nada, e a faixa foi medida ainda em `/c`,
sem barra. A captura final do mesmo teste mostra a tela certa (faixa acima da barra). Não é defeito de tela; é corrida do teste.
Passou a aparecer neste PR porque o catálogo agora se renova na hora: o 1º produto de `/c` virou um com barra de compra.

Reprodução local (loja de desenvolvimento, rede da ida ao produto atrasada em 1,5 s): o teste antigo media a faixa com
`BARRA_VISIVEL=false` e PULAVA a conferência (o `if` da barra), e o mesmo atraso no CI vira a falha acima.

**Depois.** O teste espera a URL do produto e o título; com o bloco de compra abaixo da tela, espera a barra aparecer (sem
afrouxar nenhuma conferência: as duas desigualdades seguem iguais) e mantém o atraso de rede, para a corrida ficar sempre exercitada.
Local, com o atraso: `URL=/p/receiving-card-novastar-mrv412 BARRA_VISIVEL=true BLOCO_ABAIXO=true` e o arquivo inteiro 3 × 5 = 15
verdes (`e2e-lgpd-faixa-after.log`).

Log do servidor no CI: "Invalid Server Actions request" e "TypeError: Invalid URL, input null" vêm dos testes de ataque CSRF
(`orcamento-acesso.spec.ts:113-125`, `conta`, `pos-compra`, `stage25`, `stage26`), que mandam Origin falso ou "null" para Server Actions de
propósito; quem recusa e registra é o próprio Next. A rota nova de foto não é Server Action: Origin "null" cai no `try` e responde 403,
sem exceção (caso novo em `tests/regression/arq13-product-photo-route.test.ts`).
