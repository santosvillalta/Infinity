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

Não devolve (continua indo ao topo): endereço com `erro` ou `aviso` (a mensagem está no topo), formulário `method="get"`, outra tela (vai ao topo, de propósito) quando a própria pessoa rolou ou tocou na tela depois de enviar e foi ao topo, e quando ela clica num link (aba, outra tela) ou usa o "voltar": aí a posição guardada é descartada (achado na autorrevisão; há teste).

## Impacto
Só a rolagem das telas do painel. Nenhuma action, service, permissão, preço, estoque, pedido, dado ou migration muda. Loja sem mudança. Sem JavaScript, nada muda.

**Cenários de falha:** resposta demorada (espera até 60 s e desiste); clique duplo (vale a última posição); conteúdo menor depois da ação (para no fim da página); ação sem resposta (nada acontece); avisos de estorno sem confirmação (`aviso`) continuam à vista no topo.

## Volta
Reverter o PR (ou tirar `<KeepScroll />` de `shell.tsx`). Nada a desfazer no banco.

## Não coberto
Safari/iPhone não foi testado (sem WebKit neste PC). Nele não há "ancoragem de rolagem": quando uma foto nova cria uma linha acima do botão de envio, o conteúdo pode parecer andar uma linha.
