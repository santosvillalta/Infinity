# B-10 — aviso de "orçamento pronto" e "orçamento atualizado" (e-mail automático e botão de WhatsApp)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Decisão do dono (11/10/2026, "B, sim"). Este documento foi escrito **antes** da implementação (regra do `CLAUDE.md`): o
> aviso leva o cliente ao orçamento, ou seja, toca acesso e dados pessoais. A branch nasceu empilhada no PR #43 (R-102); com
> o #43 na `main`, a base passou a ser a `main` (11/10). As correções da revisão independente estão no fim, em
> [Revisão independente](#revisão-independente-pr-55-sha-cd698b6-correções), também escritas antes do código.

## Problema (B-10, `BUG_TRIAGE.md`)
A tela promete um aviso que o sistema não manda:
- no cartão do orçamento: "A equipe vai preparar os valores e avisar por e-mail quando o orçamento estiver pronto";
- em `/orcamento`: "Receba os valores por e-mail".

O único e-mail do fluxo de orçamento é o do código de acesso. Quando a equipe envia o orçamento (`sent`), nada chega ao
cliente, e hoje a equipe avisa à mão.

## Regra nova
- **E-mail automático quando a equipe envia o orçamento** (passa para "enviado"):
  - no **primeiro** envio: **"Seu orçamento N está pronto"**;
  - no **reenvio** (a equipe reabriu para análise, mudou e enviou de novo): **"Seu orçamento N foi atualizado"**, com o aviso
    de que valores ou condições podem ter mudado e de que ele deve conferir a versão atual antes de aprovar.
- **O que o e-mail leva:**
  - o número do orçamento e a validade (data, no fuso da loja);
  - o link **`/orcamento?numero=N`**.
- **O que o e-mail não leva:**
  - **nenhum valor** (itens, preços, frete, total);
  - **nenhum token**.
- **Como o cliente vê os valores:** a página continua exigindo o código enviado ao mesmo e-mail, ou a conta com e-mail
  comprovado (SEC-01B). O link sozinho não abre nada: quem só vê o e-mail (encaminhado, por cima do ombro) não abre o
  orçamento.
  - **Mas o código vai para o mesmo endereço do aviso.** Se o e-mail foi digitado errado no pedido, o dono do endereço errado
    recebe o aviso, pede o código, recebe o código e abre o orçamento inteiro. Ver
    [E-mail digitado errado — impacto real (R-111)](#e-mail-digitado-errado--impacto-real-r-111).
- **Destinatário:** o e-mail do orçamento (`quote.email`), o mesmo que recebe o código.
- **Um aviso por envio:** cada envio grava `sentAt`, e o aviso é identificado por esse `sentAt`. Repetir a chamada, ou um
  trabalho atrasado, não manda de novo; um reenvio novo, com outro `sentAt`, manda.
- **Limitação (BAIXA-5 da revisão):** o aviso sai só na passagem para "enviado". Mudar preço, quantidade, desconto ou frete de
  um orçamento **já enviado**, sem reabrir, é permitido (só o aceito trava, R-102) e **não avisa ninguém**. O cliente vê os
  valores atuais quando abre, e o R-102 garante que ele aprova o que viu (a impressão digital da página). Para avisar, a
  equipe usa o botão do WhatsApp, que continua no painel enquanto o orçamento está enviado.
- **O e-mail sai depois de gravado o envio:**
  - se o provedor de e-mail falhar, o orçamento **continua enviado**, porque o cliente pode consultar a qualquer hora;
  - a falha fica registrada (`email.failed`) e aparece no painel ("o aviso por e-mail falhou — avise pelo WhatsApp");
  - nada é desfeito por causa do e-mail.
- **Painel, orçamento enviado:**
  - mostra a situação do aviso por e-mail: enviado (com data e hora), falhou, ou não registrado;
  - mostra o botão **"Avisar pelo WhatsApp"**, um link `https://wa.me/55DDDNÚMERO?text=…` que abre o WhatsApp da equipe com a
    mensagem pronta;
  - a mensagem é "Olá, Nome! Seu orçamento nº N da Infinity Technology está pronto [foi atualizado]. Para ver os valores e
    aprovar, acesse LINK e confirme com o código que enviaremos para o seu e-mail.";
  - a mensagem também não leva valores;
  - é um link comum, que funciona no celular e não depende de passar o mouse;
  - nada é enviado sozinho: quem manda a mensagem é a equipe, no WhatsApp dela;
  - telefone que não vira um número brasileiro válido (10 ou 11 dígitos, com ou sem o 55) não ganha botão; o painel diz "telefone
    não reconhecido para WhatsApp".
- **Histórico do orçamento:** "Aviso por e-mail enviado ao cliente" e "Falha no aviso por e-mail".

## O que NÃO muda
- Acesso ao orçamento: código por e-mail ou conta com e-mail comprovado (SEC-01/SEC-01B). O e-mail não cria permissão nova.
- Valores, aprovação, conversão em pedido, travas do R-102 e regras do frete (R-73e).
- Limites do código de acesso: o aviso não manda código, e o código só sai quando o cliente pede na página.
- Banco: sem migration. O aviso usa `sentAt`, que já existe, e a auditoria.

## Impacto
- Cada envio de orçamento passa a gerar um e-mail ao cliente.
- No painel do orçamento enviado entram a linha da situação do aviso e o botão do WhatsApp.
- Telas e e-mails novos passam pela aprovação visual do dono, com capturas.

## Cenários de falha (regra do dono)
- **Provedor de e-mail fora ou lento:** o envio do orçamento termina normalmente, e a falha é registrada e mostrada no painel com
  o botão do WhatsApp. Nada é refeito sozinho.
- **Clique duplo em "Enviar ao cliente":** a troca de situação já é única (trava e `updateMany` pela situação anterior). Só um
  envio acontece, então só um aviso sai.
- **Concorrência** (duas abas enviando, ou envio × resposta do cliente): vale a mesma trava; o perdedor recebe "o orçamento
  mudou" e não gera aviso.
- **Resposta perdida** (a equipe não vê a confirmação e tenta de novo): o orçamento já está enviado, e a segunda tentativa
  responde "sem mudança", sem aviso novo.
- **Aviso repetido para o mesmo envio** (chamada repetida): identificado pelo `sentAt`, sai uma vez só.
- **E-mail digitado errado no pedido:** o terceiro recebe o aviso, pede o código (que chega a ele) e vê e pode aprovar ou
  recusar o orçamento. É exposição nova de verdade (o aviso o convida). Ver
  [E-mail digitado errado — impacto real (R-111)](#e-mail-digitado-errado--impacto-real-r-111).
- **Acesso de outra pessoa:** o link não tem token; sem o código, a página não abre o orçamento.
- **Telefone inválido ou de outro país:** sem botão, com o aviso no painel. A equipe usa o contato que tiver.

## Rollback
Reverter o PR. Sem migration e sem dado a desfazer. As linhas de auditoria do aviso ficam como histórico. Depois do
rollback, o texto da tela volta a prometer um e-mail que não sai (B-10 reaberto).

## Testes (antes da implementação)
- `src/modules/quotes/__tests__/quote-notice.test.ts` (puro):
  - assunto e texto do e-mail "pronto" e "atualizado": link com `?numero=`, validade, menção ao código, nenhum "R$";
  - link do WhatsApp: número brasileiro com e sem 55 e com máscara; número inválido sem link;
  - a mensagem com o primeiro nome e sem valores.
- `tests/db/b10-quote-ready-notice.test.ts` (banco):
  - o envio manda **um** e-mail "pronto" ao e-mail do orçamento, com o link e sem valores, e registra a auditoria;
  - reabrir e reenviar manda "atualizado";
  - envio duplo concorrente: um envio e um e-mail;
  - a mesma chamada de aviso repetida (mesmo `sentAt`) não manda de novo;
  - provedor fora: o orçamento fica enviado, a falha fica registrada e nenhum erro sobe para a equipe.
- Painel (estático): o botão usa o link pronto e só aparece com orçamento enviado; o histórico tem os rótulos novos.

## E-mail digitado errado — impacto real (R-111)
> Corrige o que este documento dizia antes ("no máximo o número e a validade", "sem exposição nova"): era falso (ALTA-1 da
> revisão independente).

- **Cenário:**
  1. Maria pede um orçamento e digita `joaosilva@…` em vez de `joao.silva@…`. A equipe envia o orçamento.
  2. O dono de `joaosilva@…` recebe "Seu orçamento N está pronto", com o link e a explicação do código.
  3. Ele abre o link e informa o próprio e-mail, que é o do orçamento. O código chega a ele.
  4. Ele vê o orçamento inteiro: nome, empresa, observações e itens descritos à mão (visíveis depois do envio, R-72), e também
     quantidades, valores e frete.
  5. Ele pode **aprovar ou recusar** o orçamento no lugar de Maria.
- **Por quê:** o acesso por código prova que a pessoa recebe e-mails naquele endereço, e o endereço do pedido de orçamento
  nunca é comprovado. Antes do B-10, o terceiro podia fazer o mesmo, em tese, mas nada o avisava; agora o aviso automático o
  convida, com instruções.
- **Mesma classe do R-72:** quem pede um orçamento com o e-mail de outra pessoa faz o sistema convidar essa pessoa a ver o
  texto que ele escreveu, depois que a equipe envia.
- **Consequência:** dados pessoais (nome, empresa, texto livre) e valores chegam a um terceiro, que ainda pode decidir pelo
  cliente. Não há perda direta de dinheiro: aprovar não cobra nada, e o pedido do orçamento nasce aguardando pagamento.
- **Decisão do dono (11/10, "C c1"; registrada no PR #55):** mitigação C1 e **aceite do risco que sobra**. A outra opção
  levada (C2: tirar o e-mail automático e avisar só pelo WhatsApp) foi recusada.
- **Mitigação C1 (escrita antes do código):**
  - **painel:** junto de "Marcar como enviado ao cliente", enquanto o envio é possível e a consulta está aberta, aparece
    "O aviso vai para **x@y** — confira com o cliente", com o e-mail completo do orçamento (a equipe já vê esse e-mail na
    seção Cliente e fala com o cliente pelo WhatsApp: é a hora de pegar o erro de digitação);
  - **WhatsApp:** a mensagem pronta cita o e-mail **mascarado** — primeira letra, `***` e o domínio inteiro, por exemplo
    `j***@gmail.com` —, para o próprio cliente notar o erro ("enviaremos para o seu e-mail (j***@gmail.com)"). O endereço
    completo nunca vai na mensagem (o link do `wa.me` pode ficar no histórico do navegador e no WhatsApp). E-mail sem `@`
    válido: a mensagem sai sem o trecho;
  - nada muda no acesso: o código continua indo para o e-mail do orçamento, e o link continua sem token.
- **Risco que sobra (aceito pelo dono):** se a equipe não conferir e o cliente não notar, o dono do endereço errado ainda
  recebe o aviso, pede o código e vê e pode aprovar ou recusar o orçamento. Não há perda direta de dinheiro.
- **Testes antes:** puro — a máscara (`j***@gmail.com`, endereço curto, maiúsculas, sem `@`) e a mensagem do WhatsApp com o
  e-mail mascarado e nunca o completo; estático — o painel mostra o destino junto do botão de envio, só quando o envio é
  possível e a consulta está aberta.
- **Cenários de falha:** e-mail longo (quebra de linha no celular, sem rolagem lateral); consulta fechada (o destino não
  aparece, porque nada é enviado — BAIXA-2); telefone não reconhecido (sem botão, como antes); clique duplo e concorrência
  (sem mudança: a trava do envio decide).
- **Rollback:** reverter o commit da mitigação; volta o painel sem o destino e a mensagem sem o e-mail mascarado.
- **Registro:** R-111 (MEDIUM, dados pessoais) no `RISK_REGISTER.md`: mitigado (C1), resíduo aceito pelo dono.

## Revisão independente (PR #55, SHA `cd698b6`): correções
A revisão (`infinity-reviewer`) pediu **CORREÇÃO OBRIGATÓRIA**: ALTA-1, MÉDIA-1, MÉDIA-2 e cinco BAIXAs. Esta seção foi escrita
antes do código das correções.

- **ALTA-1 (e-mail digitado errado):** documento corrigido (seção acima), risco R-111 registrado e, com a decisão do dono
  (C1), a mitigação no painel e no WhatsApp, com o risco que sobra aceito por ele.
- **MÉDIA-1 — "atualizado" tinha duas fontes.**
  - Problema: o e-mail decidia por "já tinha sido enviado antes" (`sentAt` anterior); o painel contava `quote.status.sent`
    nas 30 linhas mais recentes do histórico. Com muitas edições entre dois envios, o primeiro envio saía da janela e o
    WhatsApp dizia "está pronto" enquanto o e-mail do mesmo envio tinha dito "foi atualizado".
  - Regra: uma fonte só. A situação do aviso (`quoteNoticeState`) devolve também se o envio atual é reenvio, pelo **tipo
    gravado na auditoria do aviso deste envio** — exatamente o que foi para o e-mail. Sem linha do aviso (falha antes de
    gravar, ou envio anterior ao B-10): conta `quote.status.sent` no histórico inteiro, sem limite. O painel deixa de contar
    no histórico da tela.
  - Teste antes (banco): reenvio com mais de 30 linhas de histórico entre os envios → o painel diz "atualizado", igual ao
    e-mail; e, sem a linha do aviso, a contagem sem limite também diz.
- **MÉDIA-2 — textos da loja prometiam "valores por e-mail":** o aviso não leva valores. O dono pediu a proposta de textos
  novos, com capturas, para o "sim" dele. Textos (antes → proposta):
  - `/orcamento`, passo 3: "Receba os valores por e-mail" / "Depois, aprove ou recuse em “Acompanhar solicitação”, com o
    mesmo e-mail." → "Receba o aviso por e-mail" / "Quando o orçamento ficar pronto, veja os valores e aprove ou recuse em
    “Acompanhar solicitação”, com o mesmo e-mail.";
  - `/orcamento`, topo: "A equipe da Infinity responde por e-mail" → "A equipe da Infinity avisa por e-mail quando o
    orçamento estiver pronto";
  - página inicial, faixa de manutenção: "recebe o retorno com os valores por e-mail" → "recebe um aviso por e-mail quando
    o orçamento estiver pronto, com os valores no site";
  - assistente do pedido, passo 2: "Os valores chegam no e-mail informado." → "Avisamos neste e-mail quando o orçamento
    estiver pronto.";
  - assistente, resumo: "Calculados pela equipe e enviados por e-mail." → "Calculados pela equipe. Avisamos por e-mail e
    você vê os valores no site.";
  - assistente, tela final: "vai preparar os valores e enviar para o e-mail informado:" → "vai preparar os valores e avisar
    quando o orçamento estiver pronto, neste e-mail:".
  - Ficam como estão (já são verdade com o aviso): o cartão do orçamento ("avisar por e-mail quando o orçamento estiver
    pronto" e "Você recebe um e-mail quando o orçamento estiver pronto").
  - Teste antes (estático): nenhum texto da loja promete valores por e-mail.
  - Se o dono não aprovar, o B-10 volta a ficar parcialmente aberto no `BUG_TRIAGE.md`.
- **BAIXA-1 — e-mail aceito, auditoria falhou, painel dizia "falhou":**
  - Regra: o envio e a auditoria têm `try` separados. Falha do provedor → `email.failed` (como antes). E-mail aceito pelo
    provedor e falha só ao gravar a auditoria → **não** vira "falhou": o resultado é "enviado", o servidor registra a falha
    no log (sem endereço) e o painel mostra "não registrado para este envio".
  - Resíduo: sem a linha da auditoria, um reenvio manual futuro do mesmo envio mandaria de novo (não existe esse botão hoje).
  - Teste antes (banco): um gatilho de teste faz a auditoria do sucesso falhar → resultado "enviado" e nenhuma linha
    `email.failed`.
- **BAIXA-2 — consulta fechada (`QUOTE_PUBLIC_ACCESS=closed`):**
  - Regra: com o interruptor fechado, o link do aviso não abriria nada; por isso **nenhum e-mail sai**. Fica registrado
    `email.skipped.quote_notice` (tipo, envio e motivo `consulta_fechada`), e o painel diz "Aviso por e-mail não enviado: a
    consulta de orçamentos do site está fechada. Combine com o cliente diretamente." O botão do WhatsApp não aparece nesse
    caso, porque a mensagem levaria o mesmo link.
  - O serviço de avisos lê o interruptor direto do `env` (importar `customer-auth.service` criaria ciclo).
  - Texto do e-mail: "a página **pode** pedir um código" (quem tem conta com e-mail comprovado não recebe pedido de código).
  - Teste antes (banco): com o interruptor fechado, o envio não manda e-mail e registra o motivo; estático: o painel trata o
    estado "não enviado". Puro: o texto diz "pode pedir".
- **BAIXA-3 — evidência "antes" do reenvio:** o teste corrigido (enviado → expirado → em análise → enviado) roda no
  `e18fd7e`; a seção do banco no `before.log` e o README da evidência são refeitos.
- **BAIXA-4 — cobertura:** testes novos de "envio substituído" (reenviar e chamar o aviso com o `sentAt` antigo → nenhum
  e-mail e nenhuma auditoria) e de "o envio não emite código de acesso" (nenhum `CustomerAccessCode` do orçamento depois do
  envio).
- **BAIXA-5 — editar valores de orçamento enviado não avisa:** limitação escrita em "Regra nova".

**Impacto das correções.** Sem migration. Uma ação nova de auditoria (`email.skipped.quote_notice`) e o rótulo dela no
histórico. No painel do orçamento enviado, muda só o texto da situação do aviso no caso "consulta fechada" (sem botão). No
e-mail, "vai pedir" vira "pode pedir". Capturas novas para o "sim" do dono.

**Rollback.** Reverter os commits das correções. Volta a contagem do painel no histórico de 30 linhas, o "falhou" depois de um
e-mail aceito e o aviso com a consulta fechada.

**Cenários de falha.**
- **Provedor fora:** igual a antes (orçamento continua enviado, `email.failed`, painel oferece o WhatsApp).
- **Banco instável depois do envio aceito:** o e-mail saiu; o painel diz "não registrado", nunca "falhou" (BAIXA-1).
- **Interruptor fechado:** nenhum e-mail; motivo no painel e no histórico (BAIXA-2).
- **Reenvio com histórico longo:** "atualizado" no e-mail e no WhatsApp (MÉDIA-1).
- **Chamada atrasada de um envio já substituído:** nada sai, nada é gravado (BAIXA-4).
- **Clique duplo, concorrência, resposta perdida:** sem mudança (a trava do envio decide; um aviso por `sentAt`).
- **Acesso de outra pessoa:** sem mudança no acesso (link sem token, código no e-mail do orçamento); o caso do e-mail
  digitado errado é o R-111.
