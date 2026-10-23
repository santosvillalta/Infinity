# Aviso por e-mail ao dono a cada declaração ou revogação da nota fiscal à mão (S-3 do #88)

> [Índice da documentação](../README.md) › **Segurança** · decisão fiscal: [`NF_EMITIDA_A_MAO.md`](../07-lancamento/NF_EMITIDA_A_MAO.md) §7 e §8 · outros alertas: [`ALERTAS_SEGURANCA_EMAIL.md`](ALERTAS_SEGURANCA_EMAIL.md)

## O problema
`pnpm ops:fiscal-declare` libera (declarar) ou trava de novo (`--revogar`) a trava FISCAL do lançamento. O registro diz como e de onde foi feito e aparece no
`pnpm ops:security-audit` (#88), mas **ninguém é avisado**: uma declaração indevida só aparece quando alguém abre a tela Status da loja ou lê o relatório.
O aviso por e-mail faz o dono **ver na hora** uma declaração que ele não reconhece e poder revogar. Ele **não impede** nada (veja "O que continua contornável").

## O que muda
Depois de **cada declaração ou revogação confirmada num terminal pelo comando**, o próprio comando manda **um e-mail de alerta ao dono** (mesmo destino dos alertas
de segurança: `notifications.alerts_email` e, vazio ou inválido, `notifications.owner_email`):
- **declarada:** "a trava fiscal foi liberada": quando (Brasília), o responsável informado, como foi confirmada (digitada num terminal), a máquina e o usuário do sistema;
- **revogada:** "a trava fiscal voltou a travar": quando, o responsável, o motivo (se foi dito), como, a máquina e o usuário;
- o texto diz o que fazer ("se não foi você nem alguém de confiança, confira quem tem acesso ao servidor e revogue") e **antes** do "só informativo"; o botão abre o
  **Status da loja** (`/admin/status`), onde a trava aparece como "Pronto" ou "Falta configurar";
- o texto só afirma o que o código sabe: havia **um terminal, numa máquina com acesso ao banco** (não diz "no servidor").

O **ensaio** (sem terminal, só em banco `_test`; nunca libera nada) **não manda e-mail**.

## Quando e como sai (e o que nunca acontece)
- **Fora da declaração:** o e-mail só sai **depois** de o registro da declaração estar gravado na auditoria. Nenhuma falha do e-mail desfaz, atrasa ou muda a
  declaração ou a revogação: o comando continua devolvendo as linhas do `.env.production` e o código de saída de sempre. Antes de enviar, o comando escreve na
  tela "Avisando o dono por e-mail (até 20 s; não interrompa)…".
- **O resultado fica auditado:** cada tentativa vira uma linha `alert.fiscal_notice` com `about` (declarada ou revogada), `result`, o `sender` (remetente usado) e o
  `registro` (o id da declaração ou revogação a que se refere). `result` é `sent` (o provedor aceitou), `failed`, **`unknown`** (o provedor não respondeu em 20 s:
  **pode ter saído ou não**, e a tela diz "não foi possível confirmar", nunca "não saiu"), `not_configured`, `no_destination` ou `no_public_url`. **Nunca** leva o e-mail do dono.
- **"Enviado" só com provedor de verdade:** os remetentes `console` e `outbox` (arquivo local, para desenvolvimento) **não entregam a ninguém**; com eles o resultado é
  `not_configured`, nunca `sent`. `sent` quer dizer "aceito pelo provedor": o e-mail ainda pode cair no spam.
- **O relatório mostra e destaca:** no grupo "Loja e integrações" do `pnpm ops:security-audit`, cada declaração/revogação traz "aviso ao dono: <resultado>", ou
  **"NÃO REGISTRADO (comando interrompido ou registro feito sem o comando)"** quando nenhuma linha `alert.fiscal_notice` aponta para ela, e **"ATENÇÃO: não é ambiente
  de produção"** quando o registro veio de um ambiente de teste ou desenvolvimento (de lá, um aviso "enviado" pode não ter chegado ao dono). A tela do comando também diz
  quando o aviso não saiu ("avise o dono por outro canal").
- **Sem retry:** é uma tentativa só, no momento do comando. Falhou → auditoria, relatório e tela do comando; quem rodou o comando avisa o dono por outro canal.
- O texto vindo do registro (responsável, motivo, máquina, usuário) passa por limpeza própria (controle, formato, separadores e invisíveis como o "Hangul filler",
  `://` removido para o e-mail não virar link, uma linha curta) e o layout escapa tudo; o link é fixo, do próprio site. O e-mail **não** leva senha, token, valor,
  CPF/CNPJ nem texto livre sem limite.

## Impacto
- Código: `src/modules/fiscal/fiscal-notice-email.ts` (e-mail, puro), `src/modules/fiscal/fiscal-notice.ts` (envio + auditoria; usa o remetente, o destino e a
  marca que os alertas já usam), uma chamada em `scripts/ops/fiscal-declare-cli.ts` e o relatório em `src/modules/ops/security-audit.ts`. **Não** mexe no módulo de
  notificações, na fila de entregas, nos alertas existentes nem na prontidão.
- Docs: `NF_EMITIDA_A_MAO.md` §8 (S-3 fechado), Manual capítulo 7 e `ALERTAS_SEGURANCA_EMAIL.md`.
- Tela: um e-mail (capturas claro/escuro para o "sim" do dono).

## Cenários de falha (todos com teste)
- Provedor de e-mail fora: declaração gravada, comando sai com 0, auditoria `failed`, aviso na tela; a prontidão enxerga a declaração como sempre. Vale também para a revogação.
- Provedor que não responde a tempo (`FISCAL_NOTICE_TIMEOUT_MS`, injetável nos testes): `unknown`, com o texto "não foi possível confirmar".
- Nenhum e-mail de alertas nem de avisos de venda configurado: `no_destination`. Remetente `console`/`outbox`: `not_configured`. Sem endereço público do site: `no_public_url`.
- A auditoria do próprio aviso não grava: o comando sai 0, a declaração já estava gravada e o e-mail já tinha saído.
- Cancelou na confirmação (não digitou DECLARO/REVOGAR): nada gravado e nenhum e-mail. Ensaio sem terminal: nenhum e-mail e nenhuma linha `alert.fiscal_notice`.
- Duas execuções seguidas: dois registros e dois e-mails, cada aviso ligado ao seu registro (não há "um por janela": o fato é raro e cada um importa).
- Texto malicioso no responsável/motivo/máquina (HTML, quebra de linha, direção de texto, invisível, endereço de fora, texto enorme): uma linha curta, escapada, sem link.
- Registro feito sem o comando: o relatório mostra "aviso ao dono: NÃO REGISTRADO".

## O que continua contornável (dito com franqueza)
Quem tem o servidor ou o banco pode: **(a)** gravar a declaração sem passar pelo comando (chamando a função direto ou escrevendo em `audit_logs`): **nenhum e-mail sai**; o único
sinal é o relatório de segurança ("NÃO REGISTRADO"); **(b)** rodar o comando de verdade e **interrompê-lo** (Ctrl+C) durante o envio: o registro vale, o e-mail pode não sair e
não fica linha de aviso (o relatório destaca); **(c)** rodar o comando num ambiente de teste apontando para o banco de produção (o registro diz o ambiente e o relatório destaca,
mas o aviso "enviado" de lá pode não chegar); **(d)** trocar o e-mail de alertas **antes** de declarar (isso gera o alerta "dados da empresa mudaram" ao e-mail anterior, já
existente), impedir a saída de e-mails ou apagar a auditoria. O aviso torna a declaração feita pelo comando **visível na hora** para o dono; não impede nenhuma delas, e o relatório
de segurança (`ops:security-audit`) é a conferência que pega as outras.

## Rollback
Reverter o commit: o comando volta a só registrar, sem e-mail (as linhas `alert.fiscal_notice` já gravadas ficam na auditoria, inofensivas). Sem schema nem migration.
