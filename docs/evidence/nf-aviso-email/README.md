# Aviso por e-mail ao dono na declaração/revogação da nota fiscal à mão (S-3 do #88)

Desenho, impacto, falhas, o que continua contornável e rollback: [`ALERTA_NF_A_MAO_EMAIL.md`](../../05-seguranca/ALERTA_NF_A_MAO_EMAIL.md). O comando `pnpm ops:fiscal-declare`
manda um e-mail de alerta ao dono depois de cada declaração ou revogação confirmada num terminal; falha de envio nunca desfaz a declaração e fica auditada (`alert.fiscal_notice`).

| Arquivo | O que prova |
|---|---|
| [`before.log`](before.log) | Duas rodadas, as duas gravadas ANTES do código correspondente: (1) `main` `d770544b` + testes novos: 8 de 10 testes de banco vermelhos (o comando não avisa) e o unitário do e-mail sem o módulo; (2) o commit local da primeira versão + os testes da revisão do Opus: 2 unitários e 7 testes de banco vermelhos (remetente que não entrega, "desconhecido", `registro`, relatório, texto). |
| [`after.log`](after.log) | Com a mudança e as correções da revisão do Opus: unitários 13/13 (e-mail 8 + CLI 5); banco `fiscal-notice` 18/18, `fiscal-declaration` 23/23 (os de sempre) e `emergency-commands` 7/7; `tsc` e `eslint` limpos. |

Depois da revisão independente do #98 (head `06427412`, comentário 6355055097): `before.log` ganhou a rodada com 2 unitários e 8 testes de banco vermelhos contra o head; `after.log`, o resultado com as correções (unitários do `src` 951/951; banco `fiscal-notice` 20/20 e as suítes vizinhas).

Depois da conferência do delta do #98 (head `fe8dfa60`, comentário 6355486688): `before.log` ganhou a rodada com 1 unitário e 11 testes de banco vermelhos contra o head; `after.log`, o resultado (unitários do `src` 951/951; banco `fiscal-notice` 27/27 e as suítes vizinhas 149/149).

Capturas claro/escuro (computador e celular) dos dois e-mails ficam na pasta da coordenação `capturas/nf-aviso/`, fora do repositório. Revisão: autorrevisão com Opus (achado ALTA e 3 MÉDIAS
tratados) + revisão independente pendente.
