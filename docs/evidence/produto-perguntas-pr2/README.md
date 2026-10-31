# Evidência — PR 2 "Perguntas e respostas" (perguntas públicas na página do produto)

Desenho: `docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md` §3.2 (com as diferenças da implementação no topo da seção).
Banco descartável `_test` em contêiner próprio.

| Arquivo | O quê |
|---|---|
| `before.log` | `tests/db/product-questions.test.ts` ANTES do serviço: o arquivo inteiro falha (o módulo `questions.service` não existia). O teste do filtro de texto (`text-guard.test.ts`) também foi escrito antes e falhou por falta do módulo (mesma situação; não guardado à parte) |
| `before-safe-back.log` / `after-safe-back.log` | volta do login para a página do produto (`/p/<slug>`): falha antes, passa depois; nada além desse formato é aceito |
| `after.log` | suítes afetadas depois do código (ver o resumo no fim do arquivo) |
| `rollback.log` | ensaio do `docs/rollback/20261031100000_product_questions.down.sql` com 1 pergunta publicada, 1 levada ao particular e 1 pendente, criadas pelo serviço real: a tabela sai, a conversa particular CONTINUA no Atendimento, avisos pendentes viram `failed/entity_missing`, permissão e chave saem; `prisma migrate deploy` reaplica (admin + atendimento de volta) |

Cobertura (`tests/db/product-questions.test.ts`, 17): interruptor; nada pendente na loja; texto com telefone/e-mail/link/palavrão
recusado no envio; tamanho, produto fora da loja, id do navegador e campos extras; clique duplo concorrente; limites no BANCO (3 pendentes
por produto, 15 por dia, 300 na fila da loja); aviso ao dono 1 por hora sem texto nem dado do cliente; permissão nova; loja devolve SÓ
pergunta, resposta e data; duas pessoas da equipe ao mesmo tempo (versão); recusa só com motivo da lista e e-mail ao cliente só com o
motivo; cliente apaga enquanto a equipe responde; "responder em particular" cria a conversa ligada ao produto com o texto do cliente;
tirar da loja e corrigir resposta; o cliente apaga só a própria (texto apagado de verdade); cópia dos dados; guarda de 90 dias pela data
da DECISÃO; exclusão da conta (pendente apagada, publicada fica sem vínculo).
`text-guard.test.ts` (8): texto técnico normal passa; telefone, e-mail, @usuário, CPF/CNPJ, link, palavrão (palavra inteira); entrada
gigante termina em < 100 ms (V-52); mensagem diz o que tirar.

Prévia local: o `next dev` da `main` `f1f3f29` responde 500 por causa do `onRequestError` do `src/instrumentation.ts` (empacotado para o
runtime edge — avisado à coordenação). Para as capturas, esse trecho foi desligado só na cópia local; o commit não leva essa mudança.

Resultado (`after.log`): 61 arquivos, 585 testes verdes e 1 falha + 1 arquivo que caiu, ambos SEM relação com o código: `google-m1-domain`
perdeu a conexão com o banco no meio da rodada ("Server has closed the connection") e passou inteiro na nova rodada
(`after-google-m1-rerun.log`, 16/16); o teste de caminhos locais leu o `after.log` enquanto ele ainda era escrito (limpo depois: 9/9).
`tsc --noEmit` e lint dos arquivos alterados: limpos.
