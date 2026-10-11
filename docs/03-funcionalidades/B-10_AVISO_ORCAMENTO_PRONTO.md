# B-10 — aviso de "orçamento pronto" e "orçamento atualizado" (e-mail automático e botão de WhatsApp)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Decisão do dono (11/10/2026, "B, sim"). Este documento foi escrito **antes** da implementação (regra do `CLAUDE.md`): o
> aviso leva o cliente ao orçamento, ou seja, toca acesso e dados pessoais. A branch fica empilhada no PR #43 (R-102), que
> mexe no mesmo fluxo de orçamento.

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
  comprovado (SEC-01B). O link sozinho não abre nada. Por isso, um e-mail digitado errado no pedido não expõe valores a
  terceiros: no máximo o número do orçamento e a validade.
- **Destinatário:** o e-mail do orçamento (`quote.email`), o mesmo que recebe o código.
- **Um aviso por envio:** cada envio grava `sentAt`, e o aviso é identificado por esse `sentAt`. Repetir a chamada, ou um
  trabalho atrasado, não manda de novo; um reenvio novo, com outro `sentAt`, manda.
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
- **E-mail digitado errado no pedido:** o terceiro vê só número e validade; os valores exigem o código, que vai para o
  mesmo endereço errado. Isso já é o comportamento de hoje com o código, sem exposição nova.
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
