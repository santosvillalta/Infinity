# Aprovações do dono (A a O, 11 a 16/10/2026)

> [Índice da documentação](../../README.md) › **Histórico** › Coordenação

> **Registro histórico (sanitizado em 16/10/2026).** Cada "sim" visual do dono, com o PR em que foi registrado, e as decisões de negócio (etiqueta de envio, nota fiscal à mão, frete, e-mails). Cópia de um documento de trabalho da coordenação: ids de sessão, links de artefatos do claude.ai e caminhos locais foram removidos (`<local>`, `<sessão>`); o conteúdo técnico e as decisões ficam. Não se reescreve — o estado vivo está em [`CURRENT_STATE.md`](../../00-comece-aqui/CURRENT_STATE.md) e [`NEXT_STEPS.md`](../../00-comece-aqui/NEXT_STEPS.md).

Regra: nunca registrar aprovação sem um "sim" explícito do dono para aquele item. Cada "sim" vira comentário no PR
("Aprovação visual do dono — registrada pela coordenação", com a frase dele).

## Já aprovados e registrados
- Na main: #34, #35, #36, #37, #38, #40, #41, #42, #43 (R-102, "B sim"), #49 (R-89), #50 (botão "Liberar códigos").
- #44 (texto provisório): aprovado e registrado (10:43). Falta só o CI de b0c6e5e.
- #48 (R-103): aprovado COM AJUSTES (pop-up "Como fazer a devolução"; F=2, estorno quando o produto voltar, risco legal
  aceito pelo dono). Ajustes conferidos pela coordenação (713c53c). Main incorporada em c5fccb6; falta a conferência da
  incorporação e o CI.
- B-10 (ideia): "B sim" para o e-mail de orçamento pronto/atualizado e o botão "Avisar pelo WhatsApp".

## Respostas do dono em 11/10 ~15h15 ("A, aprovado, B aprovado , C c1" / "pode" / "pode desligar a demonstração")
- A (#53): APROVADO — registrado em https://github.com/santosvillalta/Infinity/pull/53#issuecomment-6112055354
- B (#54): APROVADO (itens 1 e 2; os 3 avisos novos da MÉDIA-1 ainda serão mostrados) — registrado em
  https://github.com/santosvillalta/Infinity/pull/54#issuecomment-6112055610
- C (#55): escolheu C1 e aceita o risco residual (R-111) — registrado em
  https://github.com/santosvillalta/Infinity/pull/55#issuecomment-6112055767 ; repassado ao Arquiteto.
- D (R-106(d)): ACEITO ("D sim", ~15h30) — registrado em
  https://github.com/santosvillalta/Infinity/pull/46#issuecomment-6112105906
- E (etiqueta de envio): **E1** — lançar com a etiqueta feita à mão (site do Melhor Envio/Correios + registrar
  transportadora e rastreio na Expedição). Pedido do dono: **deixar registrada a possibilidade futura de integração com
  vários serviços de frete (Jadlog, Melhor Envio, Loggi, SEDEX/Correios etc.)** — vai para o backlog pós-lançamento no
  repo (Arquiteto, no PR de baixos parte 3: `docs/07-lancamento/POS_LANCAMENTO.md`) e para o painel. Nota técnica: o
  Melhor Envio já agrega Correios, Jadlog, Loggi e outras; as portas `ShippingProvider`/`LogisticsProvider` já preveem
  etiqueta (`createShipment`, fase 2) e etiqueta reversa.
- "pode": cron <id da rotina> criado, keep-awake ativo, 7 jobs velhos do CI cancelados. Demo desligada.
- Pergunta nova do dono: como funciona a etiqueta de envio (respondida; decisão E — manual no lançamento vs. etiqueta
  automática pelo Melhor Envio — esperando resposta).

## [APROVADO ~20h: "K sim" — registrado em https://github.com/santosvillalta/Infinity/pull/57#issuecomment-6114707509]
## Decisão do dono (15/10): NOTA FISCAL MANUAL — "NF sim, é uma decisão minha"
- Lançar com NF emitida à mão, sob pedido do cliente e sempre para CNPJ; NF-e automática depois do lançamento; dono
  acompanha o limite do MEI. Decisão DELE (não confirmada com o Sebrae). Arquiteto: trava fiscal da prontidão aceita a
  declaração (data + responsável), R-39, LAUNCH_READINESS; captura da tela de Status virá para o "sim".
- Ainda em aberto com o Sebrae: momento do estorno no arrependimento (vale F=2).
## Decisões do dono (16/10 ~9h30): "pode / sim, sim"
- Frete mais fácil: **pode** → UI/UX (depois do #63; capturas para o "sim").
- Tirar contatos de Empresa dos e-mails de estorno/reembolso até alerta + reautenticação (R-121): **sim** → E-mails, no #68.
- Botão "Ver pedido" nos e-mails de pedido (respeitando o acesso por código): **sim** → E-mails, PR próprio depois dos alertas.
## Pendente agora (16/10)
- [APROVADO 16/10: "O sim, Pronto" — registrado no PR #67]
  **O — #67 NF manual (632a9b4, conferência APROVADO COM RISCO RESIDUAL):** tela de Status sem declaração (bloqueado) e
  com declaração. Pergunta B-5: com o registro feito, o item aparece "Pronto" (recomendado) ou "Atenção"? 4 capturas
  enviadas (`capturas\nf-manual\`).
## Pendente (15/10)
- [APROVADO 15/10: "N sim" — registrado em https://github.com/santosvillalta/Infinity/pull/61#issuecomment-6200966461]
  **N — #61 lembrete de pagamento:** e-mail com conta e sem conta (4 capturas enviadas; `capturas\lembrete-pagamento\`).
  Recomendação: sim. (CI falhou num teste; o Arquiteto corrige — o texto não muda.) **MERGEADO 16/10 (main a18a5d7).**
- [APROVADO 15/10: "L sim" — registrado no PR #59]
  **L — #59 painel de impacto (aa5e4d4, conferência PODE SEGUIR):** galeria das 34 telas em
  <link de artefato removido> (fonte `scratchpad/aprovacao-l`, gerada por `gen-l.cjs`). Pedido ~19h30
  de 15/10. Recomendação: sim. Falta também o CI (Docker do dono fechado).
- Opcional: "pode" para a página de Frete mais fácil.
## [APROVADO ~2h40: "M,sim" — #60 registrado (6118413600) e MERGEADO (def5eab)]
- **M — #60 (c7b6ba6): erro do formulário à vista do botão** (manutenção e orçamento). 8 capturas "depois" enviadas
  (`capturas\erro-formulario\`). Revisão APROVADO COM RISCO RESIDUAL; CI verde. Recomendação: sim.
## Decisão do dono (12/10 ~1h20): LEMBRETE DE PAGAMENTO = opção "A"
- 1 e-mail simpático ~10 min antes de vencer a reserva (30 min), só sem cobrança em andamento; cancelado se pagar.
  (Opção C, de 5 em 5 min, desaconselhada: spam e risco de pagar duas vezes.) E-mail final "reserva venceu" NÃO foi
  pedido. Repassado ao Arquiteto; o texto do e-mail virá para o "sim" do dono.
## Futuro: painel de impacto em todas as ações (pedido do dono ~20h) — capturas virão da UI/UX para o "sim".
## (pedido ~19h50)
- **K — #57 corrigido (head 6b534b4):** (1) cartão "Cancelar" com cobrança retida, texto separando aprovada / pendente /
  disputa; (3) pós-venda "Executar cancelamento" com retida: sai "Não envolve dinheiro", entra o mesmo aviso, e "No
  financeiro" com ressalva; (4) pós-venda sem retida: só a ressalva no "No financeiro". 6 capturas enviadas
  (`capturas\baixos-3\`). Recomendação: sim. Conferência do delta 96ac7bb..6b534b4 pedida.
- #58: revisão deu CORREÇÃO OBRIGATÓRIA (ALTA-1: pré-sequestro por cadastro legado não confirmado mantém a senha de quem o
  criou). O "J,sim" vale para as telas; se a correção mudar a tela, mostrar de novo.

## [APROVADO ~18h50: "J,sim" — registrado em https://github.com/santosvillalta/Infinity/pull/58#issuecomment-6114184325]
- **J — #58 "Entrar com o Google"** (head b3dad53; chave desligada por padrão): botão em "Entrar" e "Criar conta",
  mensagem de erro neutra e "Minha conta" aberta depois do Google. 8 capturas enviadas (`capturas\google\`).
  Recomendação: sim. Para ligar de verdade, depois: credenciais OAuth do dono no .env, política de privacidade
  atualizada e CUSTOMER_GOOGLE_SIGNIN=on. Revisão de segurança pedida (Opus).

## [APROVADO ~18h15: "I sim" — registrado em https://github.com/santosvillalta/Infinity/pull/57#issuecomment-6113846650]
- **I — #57 (baixos parte 3), head 96ac7bb:** aviso novo no cartão "Cancelar pedido" quando há cobrança retida ("cancelar
  não devolve esse dinheiro… devolva pelo painel do Mercado Pago"; a confirmação também avisa). Capturas em
  `coordenacao\capturas\baixos-3\` (só a 1 é nova). Recomendação: sim. Revisão completa pedida (Opus).

## [APROVADOS ~16h40: "g sim, h sim"] — registrados em #55 (comentário 6112845109) e #56 (6112845333)
## (pedido ao dono ~16h25; página <link de artefato removido>)
- **G — #55 (B-10), head ef42f5b:** destino do aviso (C1), mensagem do WhatsApp com e-mail mascarado (C1), e-mails
  "pronto/atualizado", painel (enviado, reenviado, falhou, telefone do exterior, consulta fechada) e 6 textos da loja
  (MÉDIA-2). Capturas em `coordenacao\capturas\55\` (LEIA-ME.md). Recomendação: sim. Conferência do delta pedida.
- **H — #56 (UI/UX), head 42e9a1e:** atalhos de período na lista de pedidos + paginação que mantém o período; Financeiro
  igual. Capturas em `coordenacao\capturas\56\`. Recomendação: sim. Revisão pedida.
- [APROVADO ~16h, "F sim", registrado em https://github.com/santosvillalta/Infinity/pull/54#issuecomment-6112494102]
  **F — #54, 3 avisos novos no topo do pedido do painel** (head c23eb0c, correção da MÉDIA-1): "Conferir a cobrança
  retida no Mercado Pago", "Resolver a disputa no Mercado Pago", "Conferir o estorno sem resultado confirmado". 6
  capturas enviadas ao dono (cópias em `scratchpad/pr54-para-o-dono`; originais em `coordenacao\capturas\54\`).
  Recomendação: sim. Conferência do delta 350f606..c23eb0c pedida ao revisor.

## Pedidos ao dono (mensagem de 11/10 ~15h; histórico)
- **A — #53 (R-101), textos do painel sobre dinheiro.** 14 capturas enviadas (A, B, D, E, F, G, H; computador e
  celular). Origem: E e F em `coordenacao\capturas\pr53\`; as outras em
  `side-session-notes\<sessão>\capturas-r101-revisao`. Recomendação: sim. (Falta também a conferência do delta
  8e9ca2c..2a50315, o conflito de docs e o CI.)
- **B — #54, fotos em "Meus pedidos" e "Próxima ação" no topo do pedido do painel.** Capturas:
  <link de artefato removido> Revisão (17:23): CORREÇÃO OBRIGATÓRIA, 1 MÉDIA no item 2 (o topo
  precisa mandar conferir o Mercado Pago em 3 casos raros: cobrança retida, disputa, estorno sem resposta). Item 1 OK.
  Recomendação: sim; os 3 avisos novos serão mostrados depois.
- **C — #55 (B-10), e-mail digitado errado.** Opções: C1 (recomendada) mostrar no painel "O aviso vai para x@y —
  confira com o cliente" + e-mail mascarado na mensagem do WhatsApp, e aceitar o risco que sobra; C2 tirar o e-mail
  automático (só WhatsApp).
- **D — #46, R-106(d).** Recomendação: aceitar (nome antigo pode ficar na conta em um caminho raro; telefone e CPF nunca
  passam; o cliente corrige em "Meus dados").
- Permissões: rotina automática (cron 13/43), manter o PC acordado, cancelar jobs velhos do CI — negadas pelo
  classificador; pedido ao dono.

## Futuros pedidos de "sim"
- #54: os 3 avisos novos da próxima ação (depois da correção).
- #55: capturas novas e, se C1, o aviso "O aviso vai para…"; MÉDIA-2 (textos da loja que prometem "valores por e-mail").
- #48 B-5: dois textos ao cliente que o dono decide (registrados no doc do R-103).
- Atalhos de data na lista de pedidos (UI/UX).
- "Entrar com o Google" (botão) e credenciais OAuth do dono.
- Menu do painel em 8 grupos: nomes.
- Sebrae: nota fiscal sob pedido (MEI) e momento do estorno no arrependimento.

## Notas técnicas da coordenação
- B7 (baixos): getQuote recalcula e grava o total fora da trava; anterior ao #43, lado seguro.
- B8 (trilho da IA, pausado): no rebase, portar aceito → em análise; apagar a foto dos valores ao reabrir; recusar
  "aceito" no changeQuoteStatusTx. A IA não reabre orçamento aceito.
- Numeração: R-109 (#52), R-110 (#53); próximo livre R-111 (bloco 111–130); próximo trilho 131–140.
- Migrations novas: 20261028170000+.
- Runner: o GitHub não segue a ordem de chegada na fila.
