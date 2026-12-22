# Painel: a página não sobe mais sozinha depois de salvar

Pedido do dono (22/12): "toda vez que eu adiciono uma foto e etc a página sobe automático para cima, preciso que ela fique onde está, não só nesse momento mas nos demais".

## Causa (provada antes da correção)
As ações do painel salvam e **voltam para a mesma tela** com o aviso no endereço (`backWith`, `redirect(...?ok=1)`). O Next 15.5 trata isso como troca de página: enquanto trata o `redirect`, a área da página fica **vazia por um instante**, o documento encolhe para a altura da janela e o navegador leva a rolagem a 0. Depois o conteúdo volta, já no topo.

Medido num app mínimo com o mesmo Next, em 390 e 1366:

| Caminho | Antes da correção |
|---|---|
| Ação que volta com aviso (ex.: ordenar, salvar) | **sobe para o topo** |
| Ação que volta com erro | sobe (e está certo: a mensagem fica no topo) |
| Ação que só atualiza (`revalidatePath`) ou devolve estado (`useActionState`) | fica |
| Envio de arquivo (XHR + `router.refresh`) | fica (Chromium) |
| Remover o próprio item que tinha o botão | fica |

## Correção (uma só, na casca do painel)
`src/components/admin/keep-scroll.tsx`, montado em `AdminShell`: ao enviar um formulário, guarda a posição; se a tela for a **mesma** e a rolagem for jogada para o topo, devolve a posição assim que o conteúdo volta.

Continua indo ao topo (não devolve):
- endereço com `erro` ou `aviso`, para a mensagem ficar à vista. A conferência é feita na hora de devolver, com o conteúdo já de volta;
- formulário `method="get"`;
- outra tela;
- a pessoa rolou ou tocou na tela e foi ao topo, ou fez um gesto enquanto o conteúdo ainda não tinha voltado;
- clique num link (aba, outra tela) ou "voltar": a posição guardada é descartada.

**Conteúdo mais curto** (ex.: algo foi removido perto do fim): assim que a altura para de mudar por alguns quadros, a tela vai para o novo fim, sem esperar os 3 s.

**Confirmação de sucesso:** como a tela não sobe mais, o "deu certo" não pode ficar só no alto. Pedido, preço por oferta, orçamento, custos, importação, planilha e integrações passaram a usar o aviso flutuante (`SuccessToast`), como as outras telas. Erro e aviso continuam no alto. Em integrações isso vale também para a volta do Mercado Livre que deu certo, como o “Desconectar” (r259 B-3, feito no #260).

**Limite conhecido:** a posição fica guardada por até 60 s também quando a ação não fez a tela pular (envio de foto, `useActionState`, envio cancelado). Um código que levasse a mesma tela ao topo nesse prazo seria desfeito. Há um caso de efeito mínimo: na busca “Ir para uma tela”, dar Enter na própria tela em que se está; se a resposta demorar mais de meio segundo, a posição guardada pode voltar.

## Impacto
Só a rolagem das telas do painel. Nenhuma action, service, permissão, preço, estoque, pedido, dado ou migration muda. Loja sem mudança. Sem JavaScript, nada muda.

**Cenários de falha:** resposta demorada (espera até 60 s e desiste); clique duplo (vale a última posição); conteúdo menor depois da ação (para no fim da página); ação sem resposta (nada acontece); avisos de estorno sem confirmação (`aviso`) continuam à vista no topo.

## Volta
Reverter o PR (ou tirar `<KeepScroll />` de `shell.tsx`). Nada a desfazer no banco.

## Não coberto
Safari/iPhone não foi testado (sem WebKit neste PC), nem o teclado aberto no celular. Nele não há "ancoragem de rolagem": quando uma foto nova cria uma linha acima do botão de envio, o conteúdo pode parecer andar uma linha.
