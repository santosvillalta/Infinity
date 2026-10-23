# Trava da política: `PREENCHER:` em maiúsculas em qualquer lugar (B-1 da conferência do #93)

**O que muda:** `updatePolicy` (Painel → Políticas) já recusava `[PREENCHER` em qualquer lugar e `preencher:` no começo de linha. Agora recusa também
`PREENCHER:` **em maiúsculas em qualquer lugar**: o dono que apagar só os colchetes de um campo no meio da frase ("A loja é operada por PREENCHER: razão
social") não publica a política com o campo sobrando. Os campos do texto pronto são sempre em maiúsculas; a frase legítima em minúsculas
("basta preencher: nome e e-mail") continua passando. Uma linha de código, um teste e a frase nos dois documentos que descrevem a trava.

**Impacto:** só o caminho de publicar política (`store.policy`, com código do 2FA). Nenhuma tela, e-mail, schema, migration ou dado. Uma política que
tenha "PREENCHER:" em maiúsculas de propósito (improvável) passa a ser recusada, com a mensagem de sempre.

**Falhas cobertas (`tests/db/lgpd-parte1.test.ts`):** campo em maiúsculas no meio da frase, com e sem espaço antes dos dois pontos, é recusado sem gravar
nem auditar; as frases legítimas em minúsculas, no meio da linha, continuam aceitas; texto pronto do guia, depois de preenchido, é aceito.

**Rollback:** reverter o commit (volta a trava anterior, que só pega `[PREENCHER` e `preencher:` no começo de linha). Sem dado a desfazer.

| Arquivo | O que prova |
|---|---|
| [`before.log`](before.log) | Na `main` `d770544b` com o teste novo: 1 vermelho, "promise resolved … instead of rejecting" (o campo no meio da frase passa). |
| [`after.log`](after.log) | Com a correção: `lgpd-parte1` 12/12 e `admin-ops` 27/27 (as outras políticas), `tsc` e `eslint` limpos. |
