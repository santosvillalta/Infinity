# Evidência — PR 3 "Avaliações" (estrelas de quem comprou e recebeu)

Desenho: `docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md` §3.3 (decisões da implementação no topo da seção).
Banco descartável `_test` em contêiner próprio. Branch empilhada sobre o PR 2 (#171).

| Arquivo | O quê |
|---|---|
| `before.log` | `tests/db/product-reviews.test.ts` ANTES do serviço: o arquivo inteiro falha (o módulo `reviews.service` não existia) |
| `after.log` | suítes afetadas depois do código (resumo no fim do arquivo) |
| `rollback.log` | ensaio do `docs/rollback/20261031110000_product_reviews.down.sql` com 2 avaliações (uma com resposta e texto oculto) criadas pelo serviço real: tabela, trigger e chave saem, aviso pendente vira `failed/entity_missing`, as perguntas do PR 2 continuam; `prisma migrate deploy` reaplica |

Cobertura (`tests/db/product-reviews.test.ts`, 17): interruptor (loja e Google vazios); só pedido ENTREGUE da própria conta (enviado
não; de outra pessoa não; feito sem conta não; entrega há mais de 365 dias não; estornado depois de entregue pode — D-6); uma por pessoa
por produto e clique duplo concorrente = a mesma; nota/produto/campos extras do navegador recusados; texto com telefone recusado; nome
"Cliente da Infinity"; limite de escritas por dia no banco; resumo (média 3,8, barras) igual ao JSON-LD; campos públicos fixados; sem
avaliação = nada no Google; resposta só com a permissão; edição depois da resposta marcada; ocultar só o texto com motivo da lista (nota
continua na média; e-mail com o motivo, sem o texto) e mostrar de novo; a NOTA não muda fora da edição do cliente (trigger) e não existe
função de apagar/criar/mudar nota; concorrência da equipe (versão); o cliente apaga só a própria e pode avaliar de novo; produtos para
avaliar; convite único por pedido, 7 dias depois, nunca a quem já avaliou, nada com o interruptor desligado; exclusão da conta (fica
como "Cliente da Infinity", sem vínculo, na média); cópia dos dados; guarda do texto oculto (24 meses pela data de ocultar).

Prévia local para as capturas: o mesmo desvio temporário do `src/instrumentation.ts` do PR 2 (não vai no commit).

Resultado (`after.log`): 67 arquivos, 657 testes verdes, 8 falhas — nenhuma do código deste PR:
- 3 por **conexão perdida com o banco** no meio da rodada ("Server has closed the connection": `product-page`, `product-reviews` exclusão,
  `lgpd-l3-account`) → repetidos sozinhos, **51/51** (`after-rerun.log`);
- 5 do `ops.test.ts`, que falham também isolados (`ops-alone.log`) por ambiente deste PC: `zip` ausente no Windows (export), `\n` × CRLF
  em `scripts/dev/alert-previews.ts` (arquivo de outro módulo), e prontidão/seed que dependem de `SEED_ADMIN_PASSWORD`/admin com 2FA no
  banco de teste. O PR não toca em `src/modules/ops`, `prisma/seed`, `scripts/dev` nem `scripts/ops/export.sh`; a única mudança no
  `ops.test.ts` é a lista de jobs (`review-invites`), e esse teste passou;
- 1 do teste de caminhos locais (logs ainda sem limpeza) → limpo depois.
`tsc --noEmit` e lint dos arquivos alterados: limpos.

## Autorrevisão (Opus) antes da entrega — 2 correções, teste antes
| Arquivo | O quê |
|---|---|
| `autorrevisao-before.log` | (A) **falha**: o cliente salvava de novo o MESMO texto (só mudando a nota) e o texto que a equipe ocultou voltava a aparecer — furava o ocultar |
| `autorrevisao-before-convite.log` | (B) **falha** (lote de 1): o job lia só os `lote × 4` pedidos mais antigos da janela; os já convidados ficavam lá e tapavam os mais novos (convite atrasado ou perdido com loja movimentada) |
| `autorrevisao-after.log` | depois: só desfaz o ocultar quando o TEXTO muda; o job percorre a janela em páginas — **19/19** |
`tsc --noEmit` e lint: limpos.

## Antes de ligar — revisão r175 (branch `claude/produto-avaliacoes-ligar`, empilhada sobre o #175)
Plano, impacto e rollback escritos antes no desenho (§3.3, "Antes de ligar"). Sem migration; rollback = reverter o commit.
| Arquivo | O quê |
|---|---|
| `r175-before.log` | 5 testes novos **falham** antes: M-1 (editar o texto desfazia o ocultar), M-2 (nome com palavrão ia à loja/Google), JSON-LD sem nome na lista `review`, JSON-LD depois de ocultar, `</script>` (o teste também montava o componente), telefone com barra/letra |
| `r175-autorrevisao-before.log` | autorrevisão: mudar SÓ a nota de avaliação oculta acendia o aviso da equipe (ruído) — **falha** antes |
| `r175-after.log` | depois: avaliações 22, checagem de texto, perguntas e contador do menu — **68/68** |
| `r175-vizinhos.log` | página do produto, SEO (dados do Google), impacto das ações do painel e contador — **131/131** |
`tsc --noEmit` e lint dos arquivos alterados: limpos.

## Acompanhamento — baixas das revisões r171, r175 e r176 (branch `claude/produto-feedback-baixas`, a partir da `main` 433940fa)
Plano, impacto e rollback escritos antes no desenho (§3.3, "Acompanhamento"). Sem migration, sem tela nova.
| Arquivo | O quê |
|---|---|
| `baixas-before.log` | 10 testes **falham** antes, cada um pelo motivo da revisão: particular guardava o texto 2× (r171 B-1); 3 envios simultâneos passavam do limite (4 pendentes, r171 B-2); erro de envio sem a causa (r171 B-4); rajada só depois da prova de compra (r175 B-1); nome na resposta da loja depois da exclusão (r175 B-5); apagada sem prazo para o vínculo (r175 B-4); texto oculto apagado deixava o ocultar pendurado (r176 B-1); "1920/1080 60Hz" virava telefone (r176 B-2); `reviewCount` = `ratingCount` (r176 B-4); o teste do relógio (B-3) — ver abaixo |
| `baixas-after.log` | depois: avaliações, perguntas, checagem de texto, página do produto e SEO — **139/139** |
| `baixas-vizinhos.log` | guarda, anonimização, cópia dos dados, conta, página do produto, SEO, contador, impacto: 185 verdes; as 14 falhas são de **ambiente** (este PC não tem `AUTH_SECRET`/`APP_ENCRYPTION_KEY` no `.env.test`: "Recusado: sem AUTH_SECRET…") |
| `baixas-privacidade-com-chave.log` | os 2 arquivos que falharam, de novo, com chaves de teste geradas na hora (não gravadas): **43/43** |

B-3 da r176 (relógio do banco × do app) **conferido, sem mudança**: o `created_at` da auditoria é preenchido pelo Prisma no processo do app (`@default(now())`), o mesmo relógio do `new Date()` do ocultar — a 1ª tentativa de usar `now()` do banco criou justamente a diferença (10 ms na 1ª rodada; o `baixas-after.log` guardado já é o da versão final). Teste trava a regra.
Autorrevisão (Opus): `reviewCount` saía 0 quando nenhuma avaliação tinha texto visível — agora o campo some (teste falhou antes).
`tsc --noEmit` e lint dos arquivos alterados: limpos.

## Revisão do #180 (r180) — 2 médias + baixas, no próprio #180
| Arquivo | O quê |
|---|---|
| `r180-before.log` | 3 testes **falham** antes: M-1 ("11 - 98765 - 4321", espaço duplo, "(11) 9876/54321" e mais 5 passavam — a `main` pegava); M-2 (apagar o texto oculto desfazia o ocultar → "apagar e escrever de novo" punha o texto no ar); B-2 (sobrenome sozinho ficava na resposta da loja; o comando não mostrava quantas respostas perderam o nome) |
| `r180-after.log` | depois: avaliações, perguntas, checagem de texto, SEO e página do produto — **139/139** |
| `r180-vizinhos-com-chave.log` | anonimização, cópia dos dados, guarda, conta, contador e impacto, com chaves de teste geradas na hora (este PC não tem `AUTH_SECRET`/`APP_ENCRYPTION_KEY` no `.env.test`) — **143/143** |
B-1 (teste do relógio) e B-3/B-4 (guarda por `updated_at`; disfarce "119/8765/4321") registrados no teste e no desenho como residuais. `tsc --noEmit` e lint: limpos.
Os logs têm sequências ANSI do vitest (cores); por isso `gh pr diff` pede `--allow-escape-sequences`. Nada além de cor.
