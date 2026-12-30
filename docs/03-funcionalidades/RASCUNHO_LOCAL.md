# Rascunho local do painel (R-234, parte B)

Desenho aprovado pelo dono em 29/12/2026 (texto guardado no navegador por 12 horas). Este PR é a **parte B**; empilha na parte A (telas de erro, PR #276) porque muda a frase da tela de erro do painel. A parte C (página estática do servidor) é outro trabalho.

## O que muda para quem usa
O texto longo digitado no painel fica guardado **neste navegador** a cada pausa de 1 segundo. Se a tela der erro, a internet cair ou a aba fechar, ao voltar aparece uma faixa âmbar:
**"Recuperamos o que você digitava às 14:32."** (com "A última vez que você tentou salvar foi às 14:10 e não deu certo." quando se sabe que o envio falhou) e dois botões: **Restaurar meu texto** e **Descartar**.
Nunca restaura sozinho (poderia apagar uma versão mais nova). Sem internet aparece "Sem internet. Não clique em Salvar agora. Os textos longos que você digitou estão guardados neste aparelho. Quando a internet voltar, este aviso some." e o **Salvar fica desligado** até a rede voltar.

Onde vale (só aqui; telas com dado de cliente ficam de fora): **produto** (cadastro e tela de editar; descrição e especificações), **políticas** (uma por política), **parceiros** (textos do visual), **guias** (o guia inteiro).

## Regras de segurança (decididas pelo dono e testadas)
- **Nunca** vai ao navegador: senha, código do aplicativo, CPF/CNPJ, telefone, e-mail, endereço, chave de API ou qualquer dado de cliente. Três travas: (1) só `textarea` ou campo marcado `data-draft`, nunca `password/email/tel/hidden/number`; (2) nome do campo sensível é barrado (`isSensitiveName`); (3) o filtro final (`filterDraftFields`) corta de novo antes de gravar. Teste varre o texto guardado atrás de senha/CPF/e-mail/código digitados junto.
- **Uma pessoa nunca vê o rascunho de outra** no mesmo computador: a chave tem o id da pessoa (vem da sessão do servidor, no layout). Sem pessoa identificada, nada é guardado.
- **Apagado** ao salvar com sucesso, ao clicar em **Sair** (apaga os de todas as pessoas desse navegador), ao chegar na tela de entrada sem sessão e ao vencer (**12 horas**, conferido na leitura e a cada tela aberta).
- Guarda só o que **mudou** em relação ao que o servidor mostrava; texto igual ao do servidor não vira rascunho.
- Enquanto a oferta de recuperação está aberta nada é gravado: digitar não apaga o texto que a pessoa ainda pode querer de volta.
- Armazenamento cheio, bloqueado ou ausente (navegação privada): tudo falha em silêncio, a tela segue normal.
- Rascunho fica no `localStorage` (não vai para o servidor, não aparece em rede). Quem usa um computador compartilhado deve clicar em **Sair**.

## Outras mudanças deste PR
- **Ação do painel sem internet** (melhoria 1 da parte A): `offlineAction` (`src/lib/offline-action.ts`) envolve a ação de produto e de parceiro; quando o envio nem chega ao servidor, em vez de levar a tela para a página de erro, aparece "Não deu para enviar. O que você digitou continua aqui…" e o formulário fica. (Guias já tinham o equivalente, `offline` em `guides/shared.tsx`.)
- **Tela de erro do painel** passa a dizer: "Se você estava escrevendo um texto longo (produto, políticas, parceiros ou guias), ele fica guardado neste aparelho por 12 horas e volta a ser oferecido quando a tela abrir." Redação mais estreita que o desenho ("o que você digitou"): só esses quatro lugares guardam, e a frase não pode prometer o que não existe. **Depende do "sim" do dono.**
- **Erro genérico das ações** (`admin-action.ts`): "Erro inesperado. Verifique os logs." → "Algo deu errado do nosso lado. Tente de novo; se repetir, fale com o suporte." (quem usa o painel não é técnico).

## Como funciona
`src/lib/draft-store.ts` (puro, testado): chave, filtro, validade, controlador (`start/save/submit/succeeded/failed/discard`). `src/components/admin/draft-guard.tsx` (cliente): `DraftScope` (pessoa), `DraftLifecycle` (limpeza, "Sair" — formulários `data-sign-out` —, resposta do servidor `?msg=`/`?erro=` e aviso entre abas; precisa de `<Suspense>`), `useDraftGuard` (gancho), `FormDraftGuard` (dentro de `<form>`, por `name`) e `DraftNotices` (faixas).
Modo DOM (produto, políticas, parceiros): campos por `name`/`id`; restaurar usa o setter nativo e um evento `input` para o React enxergar (campos controlados). Modo controlado (guias): guarda o `payload` JSON inteiro e restaura o estado.
Resultado do envio: `result.ok` apaga; `result.error` marca "não deu certo"; em formulário que recarrega a página, `?msg=`/`?ok=` na volta apaga e `?erro=` marca.

## Análise de impacto
Só navegador e telas do painel. **Sem migration, sem dado novo no servidor, sem mudança em checkout, pagamento, pedido, estoque ou cliente.** Toca: layout do painel (contexto + limpeza), 4 formulários (uma linha cada), os dois formulários de "Sair" (atributo `data-sign-out`), textos. A parte sensível é o que vai ao navegador: ver regras acima e os testes.

## Cenários de falha (todos cobertos por teste)
Rascunho vencido, corrompido ou de outra versão → descartado sem erro. Dois computadores/abas: o último gravado vale; nunca se restaura sozinho. Sessão vencida: a tela de entrada NÃO apaga o texto da própria pessoa; ao entrar de novo ele é oferecido. Quem entra apaga só o que não é dele (outra pessoa não vê nada). Só apagam: salvar, descartar, clicar em Sair ou passar de 12 horas (r284 M1, aprovado pelo dono em 29/12, segundo a coordenação). Sem internet: Salvar desligado e aviso. Clique duplo em "Restaurar": o segundo não faz nada. Armazenamento indisponível: sem rascunho, tela normal. Envio recusado com erro: o rascunho continua e a volta diz "não deu certo".

## Volta
Reverter o PR: os formulários voltam ao comportamento anterior e a tela de erro volta ao texto da parte A. Rascunhos que ficaram nos navegadores vencem sozinhos em 12 horas (e ninguém os lê sem o código). Nenhum dado do servidor é afetado.

## Testes
`src/lib/__tests__/draft-store.test.ts` (62 casos: sensível, chave por pessoa, 12 h, apagar, não restaurar sozinho), `src/components/admin/__tests__/rascunho-local.test.ts` (ligação só nos quatro lugares, limpeza ao sair), `tests/e2e/rascunho-local.spec.ts` (computador e celular, navegador de verdade: guardar, oferecer, restaurar, descartar, vencer, outra pessoa, política com código do aplicativo, sem internet, envio que cai, sair). "Falha antes": `docs/evidence/R-234-B/`.

## Verificação (29/12)
- E2E `tests/e2e/rascunho-local.spec.ts`: 14/14 (computador e celular) contra o build de produção. Dois achados corrigidos nessa rodada: a tela de **editar** produto (formulário próprio) não estava ligada ao rascunho; e sair da página (`pagehide`) regravava o texto e **renovava as 12 horas** quando o navegador devolvia o texto antigo ao recarregar (agora só grava se há digitação pendente; teste trava).
- Limite conhecido: na tela de **editar** produto o envio é o padrão do Next; se o envio não chegar ao servidor, aparece a tela de erro do painel (com a frase das 12 horas) e o texto é oferecido ao voltar. A mensagem "Não deu para enviar" vale no cadastro de produto.
- Fotos: `coordenacao/portfolio/2026-12-29-rascunho-local/` (antes-sem-rascunho-*, rascunho-*, semnet-*; computador e celular, claro e escuro).

## Acertos da revisão r284 (29/12)
O que a tela promete tem de ser verdade. Itens e como ficaram:
- **M2 — salvar com sucesso apaga o rascunho em todas as telas.** O servidor respondeu (`?msg=`/`?ok=` na volta) → o rascunho **enviado há pouco por esta aba** some (`settleSubmitted`, `DraftLifecycle` no layout); `?erro=` → o texto fica, marcado "não deu certo". Só mexe no rascunho de quem enviou (por pessoa e por formulário), nunca em outro formulário. Vale para cadastro e edição de produto, políticas e parceiro novo; guias já apagavam.
- **M3 — o registro mudou depois que o rascunho nasceu.** O rascunho guarda uma impressão da versão em que nasceu (guia: o número da versão; demais: a impressão dos textos que a tela mostrava; nada legível é gravado). Se mudou, a faixa avisa ANTES de restaurar: "Este texto foi alterado depois que você começou a escrever. Se você restaurar e salvar, o seu texto entra no lugar do que está salvo agora." e o botão vira "Restaurar mesmo assim" (ao lado de "Descartar"). Vale também no guia (que continua com a conferência de versão própria). Restaurar nunca salva sozinho. [frase aprovada pelo dono em 29/12, segundo a coordenação]
- **B1 — com a faixa aberta, o que se digita de novo não se perde.** Vai para um segundo espaço (`typed`) sem tocar no texto antigo. "Descartar" o antigo promove o novo a rascunho. "Restaurar" só preenche os campos que a pessoa ainda não mexeu nesta tela (o que ela digitou depois vale mais). Limite: texto digitado numa visita anterior com a faixa aberta, e depois "Restaurar" o antigo na visita seguinte, não fica mais disponível.
- **B2 — texto de e-mail do parceiro.** Liberado só o campo de nome exato `text_email` (o `id` com "email" não barra mais ESSE campo; qualquer outro campo com "email" continua barrado). Texto da loja com e-mail, CPF, CNPJ ou telefone com DDD **não é guardado** e a tela avisa com uma frase pequena colada ao campo, ligada a ele por `aria-describedby` (o leitor de tela lê junto com o campo); trocando o texto, o aviso some. [frase aprovada pelo dono em 29/12, segundo a coordenação]
- **B3 — nenhuma frase falsa.** "Os textos longos que você digitou estão guardados" só aparece quando a última gravação deu certo (campo curto, armazenamento cheio ou navegador sem armazenamento: sai a frase sem o meio, já aprovada). Envio sem resposta no cadastro de produto/parceiro (aviso amarelo "Atenção:", nunca falha vermelha — a loja não sabe se salvou; `ActionState.unconfirmed`): "Não recebemos a confirmação. Veja em outra aba se o produto já aparece na lista antes de tentar de novo. O que você digitou continua aqui." [frase aprovada pelo dono em 29/12, segundo a coordenação; a versão do parceiro troca só a palavra "produto"]. Os guias mantêm o texto deles (outro PR).
- **B4 — Sair em uma aba.** Sair grava uma marca no navegador; as outras abas ouvem (evento `storage`) e **deixam de gravar** até a página ser aberta de novo.
- **B5 — Restaurar abre a parte fechada** que recebeu o texto (cadastro de produto).
- **O2 — políticas.** Como em editar produto, se o envio não chegar ao servidor aparece a tela de erro do painel (o texto continua guardado e é oferecido ao voltar); a mensagem "Não recebemos a confirmação" vale só no cadastro de produto e de parceiro.
- **M1 — sessão vencida não apaga o texto da própria pessoa.** `DraftSweepWhenSignedOut` foi removido; `DraftScope` roda `clearDraftsOfOthers`: quem entra apaga só os rascunhos de OUTRAS pessoas (pelo id da pessoa na chave; `u1` não protege `u10`). Teste no navegador: sessão vencida → entrar de novo → texto oferecido; entrar com outra pessoa → nada aparece e o texto sai.
- Provas: `src/lib/__tests__/draft-store.test.ts` (25 casos novos, falhavam no código de antes: `docs/evidence/R-234-B/antes-r284-unitarios.txt`) e `tests/e2e/rascunho-local-r284.spec.ts` (navegador, build de produção, computador e celular, com SALVAR COM SUCESSO em cada tela).
