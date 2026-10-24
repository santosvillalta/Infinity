# Painel de impacto em todas as ações sensíveis do painel

> [Índice da documentação](../README.md) › **Funcionalidades**

> Pedido do dono (11/10/2026): o **painel de impacto** ("Para o cliente / Na operação / No financeiro / Como desfazer") em
> toda ação do painel que mexe com dinheiro, pedido, estoque, cliente ou acesso — e nas que vierem depois. Fase 1
> (levantamento e textos a partir do código) aprovada pela coordenação; esta é a Fase 2. Branch
> `claude/uiux-impact-panel`, base `main` `b0f6718`. Escrito ANTES do código.

## 1. O que muda

- **Fonte única:** `config/admin-actions.ts` passa de 21 para 92 chaves (84 na 1ª versão; +7 na correção da revisão, §3a; +1 na conferência, §3b), todas com classe, reversibilidade, os três
  efeitos e "como desfazer". Os textos foram escritos a partir do serviço que cada ação chama. O componente continua o
  mesmo (`ImpactPanel` e `OpsAction`, Etapa 26A.5). Variantes por situação são chaves próprias: por exemplo,
  `after_sales.decide.approved` e `after_sales.decide.rejected`, ou `quote.send` e `quote.send_offline`.
- **Registro de toda action do painel:** `config/admin-action-impact.ts` (`ACTION_IMPACT`) liga **cada** server action
  exportada de `src/app/(admin)/admin/**/actions.ts` às chaves que ela usa, ou a `{ fora: "motivo" }`. Hoje: 104 actions (81 com
  painel, 23 fora — o "Atualizar rastreio" saiu de "fora" na correção da revisão, B9) e um link (o "Avisar pelo WhatsApp").
  - **Situações futuras:** um teste lê os arquivos de actions e **falha** se aparecer uma action sem classificação, uma
    entrada sem action correspondente, uma chave sem uso em tela ou uma chave sem action.
  - A varredura pega `export [async] function` e `export const x = async …`. Um `"use server"` fora de `actions.ts`
    no painel também faz o teste falhar (B14 da revisão).
- **Telas:** painel **completo** nas ações de dinheiro, pedido e acesso. Painel **compacto** (classe, reversibilidade e
  "como desfazer") nas ações rápidas, nas consultas e nos registros sem efeito.
  - **Lote L7** ([`UIUX_L7_AVISOS_DE_IMPACTO.md`](UIUX_L7_AVISOS_DE_IMPACTO.md)): nas ações **não financeiras** que se desfazem por
    completo ou não têm o que desfazer, o painel vem **fechado** numa linha ("Ver o que muda e como desfazer", que abre ao tocar). O
    texto é o mesmo e continua na página. Dinheiro, irreversível, "até um evento" e compensável continuam abertos. O risco fica
    sempre à vista.
  - **Pedido:** situação, expedição, cancelar, estornar, verificar no Mercado Pago, exceção.
  - **Pós-venda:** decidir, devolução, estorno manual, reembolso.
  - **Orçamento:** itens, condições, enviar, recusar, expirar, reabrir, converter, WhatsApp.
  - **Catálogo:** lista e edição de produtos, opções de venda, kit, identificadores, preços, estoque, custos,
    categorias, marcas.
  - **Configuração e acesso:** frete, empresa, políticas, usuários, troca de senha.
  - **Atendimento, importação, integração com o ML, busca e o rascunho de promoção.**
- **Classe nova "Só consulta ou registro" / "Nada a desfazer"** (`record`/`none`) para verificar no Mercado Pago, registrar
  ciência, registrar análise de estorno e avisar pelo WhatsApp: elas não mudam nada por si, e o destaque vermelho de
  "irreversível" fica só para o que de fato não volta. Achado nas capturas, já que "Verificar" aparecia com o mesmo alarme
  de um estorno. A política de reversibilidade (`REVERSIBILITY_POLICY.md`) foi atualizada junto, inclusive o exemplo antigo
  de "decisão de pós-venda" (A1).
- **Nenhuma regra de serviço muda:** nenhum efeito, permissão, trava ou e-mail. A tela só passa a explicar o que o serviço
  já faz.
- **Nas `OpsAction` do pós-venda que passam a ter chave irreversível** — receber devolução, gerar etiqueta, cancelar com
  estorno, reembolsar —, a segunda confirmação "Sei que esta ação NÃO pode ser desfeita" passa a aparecer. É o
  comportamento da 26A.5 para toda ação irreversível; as outras ações não ganham passo novo.

## 2. Textos que estavam diferentes do código (achados A1–A5 da Fase 1)

| # | Antes | Agora (o que o serviço faz) |
|---|---|---|
| A1 | `after_sales.decide`: "pode reconsiderar" | `AFTER_SALES_TRANSITIONS`: aprovar e recusar **não voltam atrás**. A chave vira uma por situação (`.under_review`, `.approved`, `.rejected`, `.completed`), irreversíveis, com o efeito na retenção da expedição. |
| A2 | `cancellation.execute`: "a cobrança Pix/boleto em aberto deixa de valer" | `cancelOrderPayment` **pede** o fim do link e o cancelamento das cobranças pendentes do Mercado Pago (melhor esforço, sem prova de que o link parou — K2). Pagamento posterior vira pendência com o dinheiro preservado. A linha da cobrança retida do #57 (R-114) fica. |
| A3 | `order.ship` (sem uso): "Registrar expedição" irreversível | Duas chaves: `order.shipment_save` (salvar dados de envio: reversível, sem e-mail) e `order.ship` ("Marcar como enviado": irreversível, e-mail "pedido enviado"). |
| A4 | `refund.execute`: "o dinheiro volta" | Acrescenta "reembolso iniciado" **na hora**, os três desfechos (desconhecido = reservado; recusado = nada sai; sem gateway = pendente manual) e a recusa do Checkout Pro (A-10). Variantes `refund.return` (devolução) e `cancellation.refund` (cancelar com estorno total). |
| A5 | `inventory.adjust` sem uso | Ligado na aba Estoque do produto e na tela Estoque. |

## 3. O1 — e-mails do estorno pelo pedido (R-117, novo)

Conferido no código e reproduzido em teste (`tests/db/r117-refund-emails.test.ts`):
- No estorno pelo botão do pedido (`refundOrder`) que conclui na hora, o cliente recebe **três** e-mails: "reembolso
  iniciado" (`sendRefundEmail(requested)`), "reembolso concluído" (`afterRefundCompleted`) e "Pedido N estornado"
  (`refundOrder` → `order_refunded`).
- O terceiro diz que o pedido foi estornado **mesmo quando o estorno é parcial**, e sai uma vez só por pedido (um
  segundo estorno parcial não o repete).
- No cancelamento com estorno total (`executeCancellation`) acontece o mesmo, mais o e-mail da solicitação.

Esta PR **não** corrige isso: é regra de notificação do serviço, fora do escopo de "só explicar". O comportamento desejado
fica num teste `it.fails` — passa enquanto o problema existir e passa a falhar quando ele for corrigido, para quem corrigir
trocar para `it`. Fica registrado como **R-117 (LOW)** para o Arquiteto. Hoje só o caminho de cobrança direta, desligado,
chega a ele (o Checkout Pro não tem estorno pela Infinity).

Junto, como **R-118 (LOW)**, três casos em que o cliente não é avisado:
- cancelar um estorno manual pendente não manda nada, mas o "reembolso iniciado" já tinha saído (`cancelManualRefund`);
- quando o gateway **recusa** um estorno, o "reembolso iniciado" também já tinha saído (B2 da revisão: `requestRefund` manda
  o e-mail antes da chamada);
- cancelar uma devolução não manda e-mail (`cancelReturn`).

Os painéis dizem isso à equipe ("avise pelo atendimento").

> Numeração: este PR registrou primeiro R-118 e R-119; depois do merge do #58 (que ocupou o R-116), viraram **R-117 e
> R-118** (próximo livre da `main`). O teste foi renomeado para `r117-refund-emails.test.ts`.

## 3a. Correção da revisão independente do PR #59 (SHA `8425122`)

Só texto e quando cada painel aparece: nenhum serviço, permissão, trava ou e-mail mudou. Cada frase nova está travada em
`config/__tests__/admin-action-impact.test.ts` (bloco "revisão do #59"): falharam antes e passam depois.

| Achado | O que estava errado | Agora |
|---|---|---|
| **M1** | "Marcar como concluída" num cancelamento aprovado aparecia como "Segura": encerra a solicitação | Variante `after_sales.decide.completed_cancel`, Sensível e completa: **nada é cancelado nem estornado**, a retenção da expedição **acaba** e o pedido pode ser enviado; usar só depois de executar o cancelamento |
| **M2** | Envio manual da devolução "Reversível — cancele a devolução" | A tela só cancela antes do envio reverso registrado: `return.ship_manual` passou a irreversível ("não se edita nem se cancela por esta tela"), e por isso ganhou a 2ª confirmação; `return.authorize` só até registrar o envio ou receber; `REVERSIBILITY_POLICY.md` ajustada |
| **M3** | O "Cancelar o pedido (ainda não pago)" do pós-venda dizia "Cancela a cobrança pendente" acima do painel que diz o contrário | Descrição da fonte única `CANCEL_UNPAID_SUMMARY`: "**Pede** ao Mercado Pago o fim do link… (sem garantia)"; o teste do #57 que travava a frase antiga mudou junto |
| B1 | Prometia "pedido estornado" e o e-mail da solicitação sempre | Só se o estorno concluir **na hora**; se concluir depois, só "reembolso concluído" |
| B2 | "Recusado = nada sai" | "…o cliente já recebeu 'reembolso iniciado': avise pelo atendimento" (no R-118) |
| B3 | "Desfazer importação" só "enquanto nada depender" | O serviço apaga sempre: "sem verificação de dependência" |
| B4 | "O frete trava" depois de enviar | Só não pode ficar em branco; o valor muda até o cliente aprovar, e ele vê na hora |
| B5 | Recusar/expirar um orçamento ACEITO como "Segura e reversível"; condições do aceito com o texto do editável | Variantes `quote.reject_accepted`, `quote.expire_accepted` (Sensível/Compensável: desfazem a aprovação) e `quote.edit_accepted` |
| B6 | Painéis de expedição em qualquer situação | Salvar só em pago/preparação/enviado; "marcar como enviado" só com o pedido em preparação |
| B7 | "O cliente abre outra solicitação" depois de cancelar a devolução | A solicitação continua aprovada: concluir a solicitação e pedir que o cliente abra outra |
| B8 | Salvar expedição com código não dizia o efeito | Com código, o sistema considera que a mercadoria saiu: o estorno não devolve ao estoque e "Cancelar com estorno total" é recusado |
| B9 | "Atualizar rastreio" registrado como "só consulta" | Chave `tracking.refresh`: grava os eventos e avança o envio ou a devolução |
| B10/B11 | Verificar estorno/exceção com a chave e a permissão da cobrança; remover elevação com a de elevar; quarentena com uma só permissão | `refund.verify` (`refunds.execute`, diz o efeito do estorno confirmado); `support.deescalate` (`support.manage`); quarentena com as duas permissões |
| B12 | Painel sem nome para leitor de tela | `role="group"` com `aria-label` "O que acontece: <ação>" (teste de renderização) |
| B13 | R-118/R-119 sem anotação no bloco; contagem | Renumerados R-117/R-118, anotados no bloco 111–130, LOW 44 |
| B14 | Varredura só via `export function` em `actions.ts` | Também `export const x = async`; `"use server"` fora de `actions.ts` falha |
| B15 | "Alterar preço" não dizia que reativa | "salvar reativa o preço desta opção se ele estava inativo" |

**Corpo do PR:** a 2ª confirmação ("Sei que esta ação NÃO pode ser desfeita") é nova em "Gerar etiqueta" e "Registrar
recebimento" e, desde o M2 (envio manual irreversível), também em "Registrar envio manual". "Cancelar com estorno total" e
"Reembolsar devolução" já a tinham.

## 3b. Conferência do delta `8425122..39be60e` (APROVADO COM RISCO RESIDUAL, condicionado)

A conferência fechou M1–M3 e apontou 7 achados novos, todos baixos (N1–N7), além de ressalvas parciais de B3, B9, B11, B12 e
B14. Foram corrigidos **N1, N2, N3, N4, N6, N7 e B9**, além da parte barata do B14. Como antes, a correção mexe só em
texto, no registro e em qual painel aparece; nenhum serviço muda. Cada frase está travada no bloco "conferência de
39be60e" de `config/__tests__/admin-action-impact.test.ts`: os testes falham antes e passam depois.

| Achado | O que estava impreciso | Agora |
|---|---|---|
| **N1** | "Concluir cancelamento" dizia que o dinheiro "continua com a loja" mesmo com o estorno já feito ou pedido (inclusive no painel do Mercado Pago, o caminho do Checkout Pro). O risco mandava usar botões que não existem para pedido pago pelo Checkout Pro | Financeiro: "Se o estorno já foi feito ou pedido (aqui ou no painel do Mercado Pago), ele segue o próprio caminho; se não, o dinheiro continua com a loja". Risco: com estorno em andamento, **não concluir**: a solicitação fecha sozinha quando o estorno concluir, e concluir antes libera a expedição. Checkout Pro: o estorno é feito no painel do Mercado Pago |
| **N2** | O "Verificar" da pendência de pagamento usava a chave do estorno e prometia e-mail ao cliente | Chave própria **`exception.verify`** (92 chaves): encerrar a pendência **não manda e-mail**, então avise pelo atendimento. O aviso fica na linha visível do painel compacto. `refund.verify` fala só do estorno: confirmado manda "reembolso concluído"; recusado não manda e-mail |
| **N3** | "Atualizar rastreio" omitia que a entrega informada pela transportadora vira a data de entrega | "conta os 7 dias de arrependimento e vale para o pedido de devolução pelo site" |
| **N4** | A caixa do "Decidir" dizia que decidir "só registra" | "Decidir registra e avisa o cliente; não executa cancelamento, devolução, estorno nem estoque… Mas não aprovar ou concluir um cancelamento acaba com a retenção da expedição." |
| **N5** | LEIA-ME das capturas citavam textos que não aparecem na imagem (o painel compacto mostra só os selos, "como desfazer" e o risco) | LEIA-ME das telas 04, 06, 10, 11 e 13 corrigidos. As telas refeitas descrevem só o que está visível |
| **N6** | Comentário na linha errada (`pedidos/[id]/page.tsx`) | De volta à linha de `anchor` |
| **N7** | Com o pedido já enviado, "Salvar expedição" listava recusas que o serviço não aplica | "Recusado com exceção de pagamento aberta e, antes do envio, também com cancelamento em andamento, estorno não concluído ou disputa (com o pedido já enviado, só corrige os dados do envio)" |
| **B9** (parte restante) | As prévias da importação estavam como "nada é gravado" | Motivo novo no registro: "Prévia: grava só o registro da prévia…; nenhum pedido, item, produto, custo, estoque ou dinheiro muda" |
| **B14** (parte barata) | A varredura não pegava `export const x = wrapper(…)` e não olhava os componentes | Qualquer `export const` num arquivo de actions conta como action. `"use server"` fora de `actions.ts` falha em todo `src/app/(admin)` e em `src/components/admin`. `export { }`, `default`, `let`, `var` e `class` ficam proibidos nos arquivos de actions do painel |

### Resíduos registrados (baixos; nada de dinheiro movido nem regra de serviço)
| Resíduo | Dono | Condição de fechamento |
|---|---|---|
| **B3**: o comentário de `rollbackImport` (`imports.service.ts`) ainda promete a trava de dependência. O painel já diz a verdade ("sem verificação de dependência") | Arquiteto (é arquivo de serviço) | Corrigir o comentário na próxima mudança em `imports.service.ts`, ou implementar a trava de verdade (aí o painel muda junto) |
| **B11**: `support.reply` declara só a permissão `support.reply`, mas "Responder e resolver" exige também `support.manage`. O painel não mostra a permissão: é só documentação | Sessão de UI/UX | Quando o painel passar a mostrar a permissão, ou quando "Responder e resolver" ganhar chave própria |
| **B12**: o botão não aponta para o painel (`aria-describedby`); três painéis do pedido ficam dentro de uma seção `role="alert"`; não houve teste com leitor de tela | Sessão de UI/UX | Rodada de acessibilidade do painel, com teste em leitor de tela (NVDA) e teclado |
| **B14** (restante): "a chave aparece na tela" é verificado por busca de texto | Sessão de UI/UX | Quando houver teste de renderização por tela; até lá, a busca de texto mais a revisão por SHA |
| **Evidência**: leitor de tela e tema escuro não verificados; a suíte inteira do Vitest roda só no CI | Sessão de UI/UX | Rodada de acessibilidade (acima); a suíte inteira já roda no CI a cada push |

`tracking.refresh` e `support.deescalate` ganharam captura (dados fictícios no banco de capturas: rastreio de teste no
pedido #3 e o atendimento #1 elevado).

## 4. Impacto

- **Dinheiro, pedido, estoque, acesso:** nada muda. Nenhum serviço, permissão, migration, dado ou configuração é alterado.
- **Telas:** mais texto nas páginas de ação. Nas `OpsAction` (pós-venda, promoções) o painel fica dentro do bloco que se
  abre. Nas demais telas fica junto do formulário, compacto quando a ação não muda dinheiro, pedido ou acesso.
- **Celular:** o painel já é responsivo (lista de linhas, sem tabela); nada depende de hover.
- **E2E:** os seletores usam papéis e rótulos (botão, "Entendi o que vai mudar"); o texto novo fica em `<li>`/`<p>` fora
  dos botões. O ajudante do `stage25` já trata a segunda confirmação das ações irreversíveis.

## 5. Cenários de falha

- **Texto diferente do código:** a fonte é uma só e cada texto cita o serviço. O revisor confere contra o código. Os
  testes travam os achados A1–A5.
- **Action nova sem painel:** o teste do registro falha até ela ser classificada (chave ou "fora" com motivo).
- **Chave criada e não usada em tela:** o teste falha.
- **Clique duplo / resposta perdida / concorrência / provedor fora / acesso de outra pessoa:** não se aplicam ao texto. O
  servidor continua decidindo como antes (as mesmas travas, chaves de idempotência e permissões).

## 6. Testes

- `config/__tests__/admin-action-impact.test.ts` (escrito antes, falhava): registro completo; chaves existentes e usadas;
  textos A1–A5; cada tela com as chaves esperadas.
- `tests/db/r117-refund-emails.test.ts` (O1): reproduz os e-mails com `it.fails` no comportamento desejado.
- Correção da revisão (§3a): bloco "revisão do #59" e "B12" do mesmo arquivo, mais `held-charge-cancel-texts.test.ts` (M3).
- Conferência (§3b): bloco "conferência de 39be60e" e o B14 mais estrito, no mesmo arquivo.
- Evidência: `docs/evidence/painel-impacto/`. Capturas por tela (computador e celular), com LEIA-ME, na pasta da
  coordenação `capturas/impacto/`.

## 7. Rollback

Reverter o PR. Sem migration, dado ou configuração. As telas voltam a mostrar só os painéis que já existiam.
