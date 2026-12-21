# R-222: formulário volta ao valor inicial depois da resposta do servidor

Achado pelo Revisor Geral 2 (r253, 21/12/2026). Já estava em produção (`cde5f618`).

## O defeito
Num `<form action={…}>`, o React 19 chama `form.reset()` depois de toda resposta da action. Rádio, caixa e lista voltam ao valor **inicial do HTML**. O estado
do React não muda, então a tela não os remarca, e o reenvio manda a escolha antiga.

Pior caso, provado em `docs/evidence/r222-formularios/before.txt`: cupom de "Valor fixo" R$ 20, "Ativo" desmarcado, recusado por outro motivo. A tela segue
mostrando "Valor fixo"; o reenvio manda `type=percent` e `isActive=on`. Se as outras regras passarem, nasce um cupom de **20%, ativo**.

## A correção
`src/components/use-keep-form.ts`, usado como `ref` do formulário. Ele escuta o `reset` e o impede:
- `useKeepForm(recusado)`: só depois de recusa. No sucesso, o formulário se limpa como antes.
- `useKeepForm(true)`: sempre. Para formulário cujas escolhas moram no estado do React e que continua na tela depois de salvar.

O que vale por tentativa é sempre limpo: código do aplicativo, senha de confirmação e caixas marcadas com `data-once` ("conferi a identidade", "conferi que
não traz dado do cliente").

O ouvinte é nativo porque o React faz o reset com os próprios eventos desligados; um `onReset` não seria chamado.

A mensagem ao criar ou salvar cupom passa a dizer o que foi gravado: "Cupom criado: R$ 20,00 de desconto, pausado." É lida do registro no banco. O servidor não
tem como saber qual era a intenção; esta é a segunda conferência, feita por quem criou.

## Formulários conferidos

| Formulário | Tinha o defeito? | O que podia dar errado | O que foi feito |
|---|---|---|---|
| `coupon-form` | Sim, provado | Cupom com tipo e situação trocados (dinheiro) | Corrigido, e a mensagem diz o que nasceu |
| `partner-form` | Sim, provado (r253) | Cor, posições, logo e "Ativo" antigos; e-mail de aviso | PR #253, mesma solução |
| `portfolio-case-form` | Sim, lido no código | Tipo do trabalho volta ao anterior, também depois de **salvar** | Corrigido (`true`); a confirmação de privacidade é pedida de novo a cada envio |
| `review-form` (loja) | Sim, lido no código | Quem escolheu "Cliente da Infinity" podia publicar **com o nome**; a nota podia voltar à anterior | Corrigido |
| `unlock-codes-form` | Perdia a escolha, provado | "Qual código" voltava para "Todas", à vista | Corrigido; a conferência de identidade é pedida de novo |
| `product-form` (produto novo) | Perdia a escolha, provado | Todo o cadastro sumia; "sem estoque" e modo de venda voltavam ao padrão, à vista. Preço e quantidade em estoque não estão neste formulário | Corrigido |
| `user-password-forms` (usuário novo) | Perdia a escolha, provado | Nome, e-mail e papéis sumiam. Nenhum papel vem marcado: não dava acesso a mais | Corrigido; no sucesso limpa como antes |
| `privacy-requests-forms` (2) | Perdia a escolha, lido | Pedido e data sumiam, à vista | Corrigido |
| `profile-form` (Minha conta) | Perdia a escolha, lido | O nome digitado voltava ao salvo | Corrigido |
| `maintenance-plans-form` | Só na tela, lido | O envio vem do estado (certo), mas "Mostrar na loja" aparecia com a marca antiga | Corrigido (`true`) |
| `payment-box` | Só na tela, lido | O meio de pagamento enviado vem do estado (certo); o rádio aparecia no anterior para leitor de tela | Corrigido (`true`). Nada muda no que é cobrado |
| `purchase-panel` | Não | O formulário só tem campos ocultos do estado; os rádios ficam fora dele | Nada |
| `shipping-test` | Não | Já enviava por `onSubmit`, por este mesmo motivo | Nada |
| `mfa-forms`, `login-*`, `change-password-form` | Não | Só código e senha, que devem mesmo ser limpos | Nada |
| `support-forms`, `ask-question-form`, `coupon-box`, `quote-lookup`, `checkout-pro-box` | Não | Sem rádio, caixa ou lista; o texto controlado é mantido pelo React | Nada |
| `OpsAction` (ações com "Entendi") | Não, testado | A action redireciona e a tela é refeita: o botão trava de novo | Teste de proteção |
| Formulários de página sem `useActionState` (produto, preço, estoque, frete, pedido, pós-venda…) | Não | Toda action redireciona, e o campo mostra o que será enviado. Testado na edição de produto: a lista mostra o valor salvo | Teste de proteção. Ao recusar, o que foi digitado se perde, à vista (melhoria, não defeito) |

## Impacto e cenários
- Sem migration, sem mudança em regra comercial, permissão, cálculo ou cobrança. Só o navegador muda, e o texto da mensagem do cupom.
- **Clique duplo:** igual a antes (botão desligado durante o envio; código de cupom único no banco).
- **Resposta perdida ou servidor fora:** a action não devolve estado; vale o comportamento de antes.
- **Sem JavaScript:** a página inteira é refeita, e o defeito não existe.
- **Dados pessoais:** o que a pessoa digitou fica na própria tela dela; nada novo é guardado.
- **Volta atrás:** reverter o PR. Não há dado a desfazer.

## Limite
Cupons criados antes da correção podem ter nascido errados. Conferir no painel tipo, valor e situação dos cupons ativos; o histórico guarda o que foi criado.

## Para não repetir
`src/components/__tests__/formularios-react19.test.ts` recusa formulário novo com `useActionState` e rádio, caixa, lista ou valor inicial sem `useKeepForm`, salvo
exceção escrita com o motivo. A armadilha também está na skill `infinity-secure-change`.
