# Rolagem do frete, checkout no topo e largura da conta no celular (Arq 45, 07/12/2026)

> [Índice da documentação](../README.md) › Funcionalidades

> Três pedidos do dono (06/12/2026), todos de **comportamento de tela** na área de checkout e na conta. Escrito **antes do código** (CLAUDE.md:
> checkout exige análise de impacto e rollback no repositório antes de implementar). **Não toca** cálculo de frete, preço, pedido, pagamento,
> estoque, banco, migration, Server Actions nem regra de negócio. Sem risco novo (R-xx). Aguarda CI, revisão independente e o "sim" do dono.

## 1. Os três pedidos

1. **Frete.** "Quando a pessoa apertar no botão de calcular frete, já direcionar para as opções de frete. E, caso falte o cliente passar, por exemplo, o número, que role novamente para cima a página e já direcione o cliente para a informação que está faltando."
2. **Checkout no topo.** "Quando a pessoa clica em comprar eu quero que a pessoa seja redirecionada para o topo da página ali do finalizar pedido. Desse jeito fica meio confuso o que a pessoa tem que fazer e em que página ela foi redirecionada." (captura do iPhone: o `/checkout` abria rolado; título "Finalizar pedido" e etapas escondidos.)
3. **Conta no iPhone.** `/minha-conta` "totalmente desproporcional": a página fica mais larga que a tela (cabeçalho e faixa "Precisa hoje?" ocupando ~75% da largura, cartões passando da borda direita, nome do último pedido inteiro, sem cortar com "…").

## 2. Onde estão os botões de frete (levantamento)

| Tela | Botão | Hoje |
|---|---|---|
| Página do produto | "Calcular" (em "Frete e prazo", `ShippingEstimator`, `purchase-panel.tsx`) | mostra o resultado/erro abaixo do campo, mas **não leva a pessoa até ele** |
| Checkout, etapa Entrega | "Calcular frete" (`checkout-flow.tsx`) e o cálculo automático ao completar o CEP | resultado aparece na seção "Forma de entrega", mais abaixo; erro de CEP só vira mensagem **embaixo**; "Continuar" com campo faltando só dá foco (sem rolar com margem) |
| Carrinho | **não há botão de calcular frete** (o resumo diz que o frete é calculado no checkout) | nada a mudar |

## 3. Frete: o que muda

Peça única e pequena: `src/components/store/reveal.ts` (`revealElement`, `revealFirstError`). Rola até o elemento (**suave**, ou direto com `prefers-reduced-motion`) e dá o foco **sem nova rolagem** (`preventScroll`), para o leitor de tela ler onde a pessoa chegou. Roda **depois** de renderizado (efeito), nunca no clique.

| Onde | Sucesso | Campo faltando ou inválido |
|---|---|---|
| **Produto** ("Calcular") | rola até a lista "Opções de frete" (`role="group"`, `tabIndex=-1`, com nome) e foca nela | rola até o campo do CEP, foca, `aria-invalid`, mensagem logo abaixo |
| **Checkout, botão "Calcular frete"** | rola até "Forma de entrega" (o `fieldset`, focável) | CEP vazio/curto: marca **só** o CEP (`zipTouched`), leva até ele, erro ao lado (continua um `alert`) |
| **Checkout, "Continuar"** (etapas 1 e 2) | — | leva ao **primeiro** campo com problema (ex.: o Número), com margem para o cabeçalho; aviso de entrega ("Calcule o frete…", "Escolha uma forma de entrega") leva à área "Forma de entrega" |
| **Checkout, erro geral do servidor** (aviso no topo) | — | rola até o aviso (antes só dava foco) |
| **Troca de etapa** | mostra a lista de etapas no topo e foca o título (sem rolar para baixo do cabeçalho) | — |

- **Só o clique rola.** O cálculo automático ao completar o CEP, ao escolher endereço salvo ou sugestão de rua **não** rola; limpar o resultado ao mudar a quantidade no produto também não.
- **Margens:** `scroll-mt-32 scroll-mb-28` nos campos do checkout, no campo do CEP do produto, na lista de opções e na área "Forma de entrega": o cabeçalho fixo (~7 rem no celular) e a barra fixa de compra (~5,75 rem) não cobrem o alvo.
- **Carrinho:** não tem botão de calcular frete (o frete é calculado no checkout); nada a mudar.
- Nada de `autoFocus` (teste trava).

## 4. Checkout abre no topo

**Causa (lida no código do Next 15, `layout-router.js`):** ao navegar, o Next só leva ao topo se a **borda de cima do 1º elemento da página nova estiver fora da janela** naquela rolagem ("se a borda de cima já está na janela, sai cedo"; se está fora, sobe para 0). Quem chega no `/checkout` pelo "Comprar agora" (Server Action com `redirect`) ou pelo "Continuar para o checkout" vem rolado de uma página comprida; em alguns navegadores do celular a rolagem antiga sobrevivia e o checkout abria com os campos à mostra e o título "Finalizar pedido" e as etapas acima da tela. Não há `autoFocus` nem `scrollIntoView` no carregamento do checkout (conferido). **Não reproduzi no modo dev do Chromium** (`scrollY` 0 nas duas entradas); a captura do iPhone é o sintoma, e o teste e2e em tamanho de celular, contra o build de produção do CI, passa a travar o comportamento.

**Correção:** `ScrollToTop` (`checkout/scroll-to-top.tsx`), montado na página do checkout: ao abrir, sobe direto para 0 (`behavior: "instant"`) e confirma no quadro seguinte (`requestAnimationFrame`). Só ao montar; depois a rolagem é da pessoa. Efeito colateral aceito: voltar ao checkout pelo botão Voltar do navegador também abre no topo (e não na posição antiga).

## 5. Conta no iPhone (`/minha-conta` mais larga que a tela)

**Causa:** a raiz de cada página da conta é `grid gap-N` **sem trilha fixa**. A coluna implícita é `auto` e cresce até o conteúdo sem quebra (o nome do último pedido, `block truncate` = `white-space: nowrap`); o `min-w-0` do layout não alcança a grade de dentro. A página inteira passa da largura da tela (por isso o cabeçalho e a faixa "Precisa hoje?" ocupavam só ~75% e os cartões saíam pela direita). O `truncate` só corta quando a coluna é limitada.

**Correção na raiz, em todas as páginas:** as 13 raízes (`minha-conta/**/page.tsx`) passam a `grid grid-cols-[minmax(0,1fr)]`; o layout já fixava a trilha e o `min-w-0`. Um teste varre as páginas da conta e falha se aparecer raiz em grade sem a trilha fixa **no formato literal** `return (<div className="grid…"` (uma página nova com `<section>`, `className={…}` ou componente à parte escapa do teste: vale a revisão humana; r243 B6). A faixa de abas (`-mx-4 overflow-x-auto`) já estava dentro de trilha fixa e não soma largura.

## 6. Cenários de falha (só tela: nenhuma regra de negócio muda)

| Cenário | Resultado |
|---|---|
| Resposta do frete perdida / provedor fora | a mensagem de erro aparece na área de entrega e a tela rola até ela (antes só aparecia, fora da vista) |
| Clique duplo em "Calcular frete" | o botão fica desativado enquanto calcula (como antes); o clique seguinte rola de novo, sem efeito colateral |
| CEP editado enquanto calcula | só a resposta do CEP atual vale (como antes); a rolagem vem do clique, não da resposta antiga |
| Atraso | "Calculando…" e a rolagem vêm só quando a resposta chega e o resultado já está na tela |
| Concorrência: resultado limpo ao mudar a quantidade | não rola (só o clique conta) |
| Movimento reduzido | rola direto, sem animação |
| Leitor de tela | o foco vai para a lista/campo com nome ("Opções de frete", "Forma de entrega", o campo com o erro associado) |
| Acesso de outra pessoa | não há dado novo: nada é lido nem gravado |

## 7. Impacto e rollback

- **Impacto:** só comportamento no navegador (rolagem, foco, margens e uma classe de grade). **Não toca** cálculo de frete, preço, pedido, pagamento, estoque, banco, migration, Server Actions (`checkoutShippingAction`, `checkoutReviewAction`, `placeOrderAction`) nem `checkout.service`. Sem risco novo (R-xx). Um teste confere que as actions seguem declaradas e que a tela não ganhou cálculo de dinheiro.
- **Rollback:** reverter o PR. Nada a desfazer no banco nem no navegador do cliente.

## 8. Testes

Unitários (`src/components/store/__tests__/ux-frete-checkout-conta.test.ts`): comportamento do `reveal` (suave/direto, foco sem rolagem, primeiro erro), e travas de código para produto, checkout, topo e as 13 páginas da conta. E2E em celular (`tests/e2e/ux-frete-checkout-conta.spec.ts`, **roda no CI**): frete no produto com sucesso e com CEP faltando; checkout com sucesso e com campo faltando (Número) e CEP vazio; checkout no topo vindo do "Comprar agora" e do carrinho (`scrollY` 0, título e etapas à vista); sem rolagem lateral a 375 e 390 px no produto, no carrinho e no `/checkout` (visitante) e em `/minha-conta` com o "Último pedido" de nome comprido, na conta **Dora** (ver a seção 9). **Capturas/vídeo:** não gerados nesta rodada (o PC do dono está sem memória e o e2e roda no GitHub); uma passada de capturas pode ser pedida.

## 9. Ajustes da revisão r243 (07/12/2026)

Revisão independente `coordenacao/revisoes/r243-ux-frete-checkout-conta.md` (cabb6d67): aprovado com ressalvas, 0 bloqueantes. Corrigido neste PR:
- **M1 — o e2e da largura da conta não reproduzia o iPhone.** Ele entrava como Ana, que não tem pedido, então não havia "Último pedido" nem `.truncate` e o teste passaria verde mesmo sem a correção. A sugestão da revisão era usar o Bruno, mas o pedido mais recente dele (aguardando pagamento, 2 h atrás) está **em andamento**, e a tela só mostra o "Último pedido" quando o mais recente **não** está em andamento (`page.tsx`: `lastOrder && !lastOrder.active`); o mesmo vale para a Elisa. Por isso nasce a conta **Dora** (`dora.teste@exemplo.com`, só no banco `_test`, criada por `prepare-accounts.ts` DEPOIS dos outros pedidos, para não mudar o número de nenhum cenário): um único pedido já entregue. O e2e entra como Dora, exige o título "Último pedido" e que exista um `main .truncate` ANTES de injetar o nome comprido, e usa a checagem forte do `conta.spec.ts` (sem rolagem lateral E nenhum elemento do `main` passa da borda). Medido na prova local do antes/depois: sem a correção a página fica com 485 px de largura rolável numa janela de 390; com a correção, 390. Banco de prévia já criado antes não ganha a Dora (o script sai cedo se o Bruno existe); no CI o banco nasce limpo.
- **B3 — rolagem até as opções do checkout.** Só roda depois de o "Calculando…" sumir (a lista já tem o tamanho final) e alinha as opções pelo **topo** (`block: "start"`, margem do cabeçalho), para a última opção não ficar abaixo da tela. Cada pedido de rolagem roda uma vez.
- **B5 — foco visível.** O fieldset "Forma de entrega", o aviso do frete, o banner de erro, o título da etapa e a área de opções do produto perderam o `outline-none`: o navegador mostra o indicador de foco quando a pessoa usa o teclado (com toque/mouse não aparece). O grupo "Opções de frete" do produto só vira `role="group"`/`aria-label` quando há resultado ou erro; vazio, não fica na árvore de acessibilidade (o `aria-live` ficou sempre presente: B9, abaixo).
- **B6 — textos.** Título com a data certa; a promessa de "página nova também é pega" virou o limite real do teste (formato literal); o e2e não afirma mais "nome sem quebra" em `/minha-conta/pedidos` (o card de pedido quebra a linha).

**Resolvidos depois do merge (Arquiteto 46, 07/12/2026, PR `claude/arq46-acertos-pos-243`; nada muda na tela):**
- **B8 — a Dora consumia a receptora.** O pedido `d1` usava `RCV-DH7508` (só 8 unidades no `prepare-preview.ts`; com a Dora sobrava 1). Passou para `PIX-P39-OUT` (pacote de 100, 1 unidade; o produto tem 50.000 unidades no `prepare-db.ts` e esse pacote já é usado nas contas Carla e Diego). O "Último pedido" recebe o nome longo por injeção no teste, então o produto não importa para a largura.
- **B9 — `aria-live` sempre presente.** A área de opções de frete do produto (`resultRef`) agora tem `aria-live="polite"` o tempo todo; uma região que nasce viva junto com o conteúdo costuma não ser anunciada pelos leitores de tela. Continuam condicionais só `role="group"` e `aria-label="Opções de frete"` (vazia, a área não entra na árvore de acessibilidade). `ux-frete-checkout-conta-r243.test.ts` trava o novo formato (e que não volte a ser condicional).
- **Fora do escopo, registrado:** o e2e do balão do WhatsApp (#242, `lgpd-estatistica`) se dispensa porque o banco do e2e não tem número de WhatsApp. **Não** pusemos um número de teste no preparo do banco: com número, o botão flutuante e o balão passam a existir em quase todas as páginas e o `conta.spec.ts` ("Pedido confirmado" exige `getByText(/WhatsApp/)` com 0 ocorrências, "sem integração: nada prometido") quebra; os specs de posição (`lgpd-estatistica`) também mudam de ramo. O ideal é um spec próprio com número só nele (backlog, sem risco).

**Ressalvas conhecidas, sem mudança (nenhuma altera regra de negócio):**
- **B1** — "frete no produto: CEP faltando" confere foco e `aria-invalid`, mas não prova o "voltar para cima": o Playwright já rola o botão "Calcular" (na mesma linha do CEP) antes do clique. No checkout, o "Continuar" fica abaixo das opções e a subida até o Número é testada de verdade.
- **B2** — o e2e "checkout abre no topo" fica verde mesmo sem o `ScrollToTop` (o sintoma não reproduz no Chromium; o ajuste é defensivo). Evita regressão, não comprova a correção; a prova é a captura no iPhone na aprovação visual.
- **B4** — `zipTouched` nunca volta a `false`: depois do 1º clique com o CEP incompleto, o erro do CEP (`role="alert"`) reaparece enquanto a pessoa digita. Não quebra a validação; fica como está.
- **B7** — o `ScrollToTop` não está nos ramos "carrinho vazio" e "Revise seu carrinho" do `/checkout` (telas curtas, quase nunca abrem roladas); o "abre sempre no topo" vale para a tela do formulário.
