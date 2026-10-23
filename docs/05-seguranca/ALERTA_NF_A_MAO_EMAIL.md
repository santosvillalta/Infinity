# Aviso por e-mail ao dono a cada declaração ou revogação da nota fiscal à mão (S-3 do #88)

> [Índice da documentação](../README.md) › **Segurança** · decisão fiscal: [`NF_EMITIDA_A_MAO.md`](../07-lancamento/NF_EMITIDA_A_MAO.md) §7 e §8 · outros alertas: [`ALERTAS_SEGURANCA_EMAIL.md`](ALERTAS_SEGURANCA_EMAIL.md)

## O problema
`pnpm ops:fiscal-declare` libera (declarar) ou trava de novo (`--revogar`) a trava FISCAL do lançamento. O registro diz como e de onde foi feito e aparece no
`pnpm ops:security-audit` (#88), mas **ninguém é avisado**: uma declaração indevida só aparece quando alguém abre a tela Status da loja ou lê o relatório.
O aviso por e-mail faz o dono **ver na hora** uma declaração que ele não reconhece e poder revogar. Ele **não impede** nada (veja "O que continua contornável").

## O que muda
Depois de **cada declaração ou revogação confirmada num terminal pelo comando**, o próprio comando manda **um e-mail de alerta ao dono**, a **cada endereço válido, em paralelo, cada um com o seu resultado**:
o e-mail de alertas (`notifications.alerts_email`) **e** o de avisos de venda (`notifications.owner_email`); se forem o mesmo endereço, um e-mail só.
- **declarada:** quando (Brasília), o responsável informado, como foi confirmada (digitada num terminal), a máquina e o usuário do sistema **só pelo começo e pelo fim** (o nome
  inteiro fica na auditoria: o e-mail vai a um provedor fora do país). O texto diz que a trava fiscal **só passa a "Pronto" no Status da loja depois de as duas linhas irem
  para a configuração do servidor e o app reiniciar** (não diz que "libera" como se já estivesse aberta);
- **revogada:** "a trava fiscal voltou a travar" (a prontidão relê o registro na hora): quando, o responsável, o motivo (se foi dito), como, a máquina e o usuário;
- o texto diz o que fazer ("se não foi você nem alguém de confiança, confira quem tem acesso ao servidor e revogue") e **antes** do "só informativo"; o botão abre o
  **Status da loja** (`/admin/status`), onde a trava aparece como "Pronto" ou "Falta configurar";
- o texto só afirma o que o código sabe: havia **um terminal, numa máquina com acesso ao banco** (não diz "no servidor").

O **ensaio** (sem terminal, só em banco `_test`; nunca libera nada) **não manda e-mail**.

## Quando e como sai (e o que nunca acontece)
- **Fora da declaração:** o e-mail só sai **depois** de o registro da declaração estar gravado na auditoria. Nenhuma falha do e-mail desfaz, atrasa ou muda a
  declaração ou a revogação: o comando continua devolvendo as linhas do `.env.production` e o código de saída de sempre. Antes de enviar, o comando escreve na
  tela "Avisando o dono por e-mail (até 20 s; não interrompa)…". O prazo de 20 s vale para **tudo** o que o aviso faz antes de gravar o resultado (achar o destino, a marca
  e enviar); só a gravação da linha de auditoria do aviso, no fim, fica fora dele.
- **O aviso aponta para o registro certo:** `audit()` devolve o id gravado e o comando o passa ao aviso (`registro`); nunca "o mais recente do tipo". Duas declarações ao mesmo tempo, ou
  uma linha forjada no banco, não trocam os avisos.
- **O resultado fica auditado:** cada tentativa vira uma linha `alert.fiscal_notice` com `about` (declarada ou revogada), `result`, o `sender` (remetente usado), o `registro` e, por
  destino, `chave` (alerts_email, owner_email ou as duas), o endereço **mascarado** (`a***@dominio`), uma **impressão (HMAC)** do endereço e o id da mensagem do provedor; **nunca** o endereço inteiro. O relatório usa a impressão para dizer se o destino **confere** com o configurado agora (a máscara não distingue contas com a mesma inicial no mesmo provedor). `result`:
  - `sent`: o provedor **aceitou** pelo menos um envio (o e-mail ainda pode cair no spam);
  - `failed`: o provedor **recusou** (4xx) em todos: nada saiu;
  - **`unknown`**: sem resposta em 20 s, rede caída ou 5xx do provedor — **pode ter saído ou não**; a tela diz "não foi possível confirmar", nunca "não saiu";
  - `not_configured` (remetente `console` ou `outbox`, que **não entregam a ninguém**), `no_destination`, `no_public_url`.
- **O relatório mostra e destaca:** no grupo "Loja e integrações" do `pnpm ops:security-audit`, a linha do aviso traz o resultado, o remetente e o destino mascarado com a chave e o id
  da mensagem; cada declaração/revogação traz "aviso ao dono: <resultado>", ou **"NÃO REGISTRADO (comando interrompido ou registro feito sem o comando)"** quando nenhuma linha de aviso aponta para
  ela. Registro de **ensaio** ou **anterior ao aviso por e-mail** (sem `via`) aparece como "não se aplica", com o motivo (não é "sem aviso"). Também destaca **"ATENÇÃO: não é ambiente de
  produção"** quando o registro veio de teste ou desenvolvimento (de lá, um aviso "enviado" pode não ter chegado ao dono).
- **Registro fiscal com data no futuro BLOQUEIA (nunca é ignorado):** a **revogação nunca é ignorada** (ignorá-la deixaria a trava aberta). Um registro, declaração ou revogação, com data
  além de **agora + 5 minutos** (diferença de relógio aceita) deixa a prontidão **BLOQUEADA** com "há registro fiscal com data no futuro" até alguém conferir o banco; e o relatório de segurança
  **sempre lista** esses registros, marcados "DATA NO FUTURO" (o período do relatório termina em "agora" e os esconderia). Resíduo: quando a data chega, uma declaração forjada passa a valer
  como a mais recente, **sem e-mail**; só o relatório ("NÃO REGISTRADO") e a conferência do técnico pegam.
- **Sem retry:** é uma tentativa só, no momento do comando. Falhou ou não confirmou → auditoria, relatório e tela do comando; quem rodou o comando avisa o dono por outro canal.
- O texto vindo do registro (responsável, motivo, máquina, usuário) passa por limpeza própria (controle, formato, separadores e invisíveis como o "Hangul filler", `://` removido e o ponto
  dos domínios trocado por "·" para o e-mail não virar link, uma linha curta) e o layout escapa tudo; o link é fixo, do próprio site. O e-mail **não** leva senha, token, valor, CPF/CNPJ
  nem texto livre sem limite.

## Impacto
- Código: `src/modules/fiscal/fiscal-notice-email.ts` (e-mail, puro), `src/modules/fiscal/fiscal-notice.ts` (envio + auditoria; usa o remetente e a marca que os alertas já usam),
  `audit()` (devolve o id gravado), `declareManualInvoice`/`revokeManualInvoice` (devolvem `registro`; a leitura ignora data no futuro), uma função de leitura em
  `security-alerts/alerts.service.ts` (o campo próprio dos alertas), uma chamada em `scripts/ops/fiscal-declare-cli.ts` e o relatório em `src/modules/ops/security-audit.ts`.
  **Não** mexe no módulo de notificações, na fila de entregas, nos alertas existentes nem na prontidão (a leitura do registro fiscal, `fiscalRecordProblem`, ganhou só a regra da data no futuro).
- Docs: `NF_EMITIDA_A_MAO.md` §8 (S-3 fechado), Manual capítulo 7, `ALERTAS_SEGURANCA_EMAIL.md` e `NEXT_STEPS.md`.
- Tela: um e-mail (capturas claro/escuro para o "sim" do dono).

## Cenários de falha (todos com teste)
- Provedor recusa (4xx): declaração gravada, comando sai 0, auditoria `failed`, aviso na tela; a prontidão enxerga a declaração como sempre. Vale também para a revogação.
- Rede caída ou 5xx: `unknown` (pode ter saído). Provedor que não responde a tempo (`FISCAL_NOTICE_TIMEOUT_MS`, injetável nos testes): `unknown`.
- Nenhum e-mail de alertas nem de avisos de venda configurado: `no_destination`. Remetente `console`/`outbox`: `not_configured`. Sem endereço público do site: `no_public_url`.
- A auditoria do próprio aviso não grava: o comando sai 0, a declaração já estava gravada e o e-mail já tinha saído.
- Cancelou na confirmação (não digitou DECLARO/REVOGAR): nada gravado e nenhum e-mail. Ensaio sem terminal: nenhum e-mail e nenhuma linha `alert.fiscal_notice`.
- Duas execuções ao mesmo tempo: dois registros, cada aviso aponta para o seu. Linha forjada com `createdAt` no futuro: não captura o aviso, aparece "NÃO REGISTRADO" e "DATA NO FUTURO" no relatório e BLOQUEIA a prontidão; revogação adiantada até 5 min continua valendo. 1 de 2 endereços aceito: o resultado é `sent`, a tela diz "1 de 2" e qual não foi confirmado; endereço que não responde a tempo fica `unknown` sem apagar o progresso dos outros.
- Texto malicioso no responsável/motivo/máquina/usuário (HTML, quebra de linha, direção de texto, invisível, endereço de fora, `www.`, texto enorme): uma linha curta, escapada, sem link.
- Registro feito sem o comando: o relatório mostra "aviso ao dono: NÃO REGISTRADO".

## O que continua contornável (dito com franqueza)
Quem tem o servidor ou o banco pode: **(a)** gravar a declaração sem passar pelo comando (chamando a função direto ou escrevendo em `audit_logs`): **nenhum e-mail sai**; o único
sinal é o relatório de segurança ("NÃO REGISTRADO"); **(b)** rodar o comando de verdade e **interrompê-lo** (Ctrl+C) durante o envio: o registro vale, o e-mail **pode não** sair (ou pode ter
saído) e pode não ficar linha de aviso (o relatório destaca); **(c)** rodar o comando num ambiente de teste apontando para o banco de produção (o registro diz o ambiente e o relatório destaca,
mas o aviso "enviado" de lá pode não ter chegado ao dono); **(d)** trocar o destino dos alertas **antes** de declarar: **pelo painel** isso grava `setting.updated` e gera o alerta "dados da empresa
mudaram" ao e-mail anterior (já existente); **por `UPDATE` direto no banco não há alerta** nenhum — por isso o relatório mostra a máscara, a chave e a impressão de cada destino e diz se **confere** com o configurado agora (só quem fez a troca e a desfez entre o aviso e o relatório escapa disso); e ainda podem impedir a saída de e-mails ou apagar a auditoria. O aviso torna a declaração feita pelo comando **visível na hora** para o dono; não impede nenhuma delas,
e o relatório de segurança (`ops:security-audit`) é a conferência que pega as outras.

**Como conferir o relatório:** o padrão do `ops:security-audit` olha as últimas 24 horas e mostra 5 ocorrências por ação; um registro direto no banco de dias atrás, ou escondido sob outros, pode
ficar de fora. Para os registros fiscais, rode `pnpm ops:security-audit --acao fiscal.manual_invoice.declared --desde <data da última conferência>` (e o mesmo com `fiscal.manual_invoice.revoked`) e
procure "NÃO REGISTRADO" e "ATENÇÃO". Quem confere não deve ser só quem declarou. Fica no `NEXT_STEPS.md` listar sempre os registros fiscais sem aviso, sem depender de janela.

## Rollback
Reverter o commit: o comando volta a só registrar, sem e-mail (as linhas `alert.fiscal_notice` já gravadas ficam na auditoria, inofensivas); `audit()` volta a devolver nada e a leitura
volta a considerar registros com data no futuro. Sem schema nem migration.
