# Painel de impacto em todas as ações sensíveis do painel

> [Índice da documentação](../README.md) › **Funcionalidades**

> Pedido do dono (11/10/2026): o **painel de impacto** ("Para o cliente / Na operação / No financeiro / Como desfazer") em
> toda ação do painel que mexe com dinheiro, pedido, estoque, cliente ou acesso — e nas que vierem depois. Fase 1
> (levantamento e textos a partir do código) aprovada pela coordenação; esta é a Fase 2. Branch
> `claude/uiux-impact-panel`, base `main` `b0f6718`. Escrito ANTES do código.

## 1. O que muda

- **Fonte única:** `config/admin-actions.ts` passa de 21 para 84 chaves, todas com classe, reversibilidade, os três
  efeitos e "como desfazer". Os textos foram escritos a partir do serviço que cada ação chama. O componente continua o
  mesmo (`ImpactPanel` e `OpsAction`, Etapa 26A.5). Variantes por situação são chaves próprias: por exemplo,
  `after_sales.decide.approved` e `after_sales.decide.rejected`, ou `quote.send` e `quote.send_offline`.
- **Registro de toda action do painel:** `config/admin-action-impact.ts` (`ACTION_IMPACT`) liga **cada** server action
  exportada de `src/app/(admin)/admin/**/actions.ts` às chaves que ela usa, ou a `{ fora: "motivo" }`. Hoje: 104 actions (80 com
  painel, 24 fora) e um link (o "Avisar pelo WhatsApp").
  - **Situações futuras:** um teste lê os arquivos de actions e **falha** se aparecer uma action sem classificação, uma
    entrada sem action correspondente, uma chave sem uso em tela ou uma chave sem action.
- **Telas:** painel **completo** nas ações de dinheiro, pedido e acesso. Painel **compacto** (classe, reversibilidade e
  "como desfazer") nas ações rápidas, nas consultas e nos registros sem efeito.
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

## 3. O1 — e-mails do estorno pelo pedido (R-118, novo)

Conferido no código e reproduzido em teste (`tests/db/r118-refund-emails.test.ts`):
- No estorno pelo botão do pedido (`refundOrder`) que conclui na hora, o cliente recebe **três** e-mails: "reembolso
  iniciado" (`sendRefundEmail(requested)`), "reembolso concluído" (`afterRefundCompleted`) e "Pedido N estornado"
  (`refundOrder` → `order_refunded`).
- O terceiro diz que o pedido foi estornado **mesmo quando o estorno é parcial**, e sai uma vez só por pedido (um
  segundo estorno parcial não o repete).
- No cancelamento com estorno total (`executeCancellation`) acontece o mesmo, mais o e-mail da solicitação.

Esta PR **não** corrige isso: é regra de notificação do serviço, fora do escopo de "só explicar". O comportamento desejado
fica num teste `it.fails` — passa enquanto o problema existir e passa a falhar quando ele for corrigido, para quem corrigir
trocar para `it`. Fica registrado como **R-118 (LOW)** para o Arquiteto. Hoje só o caminho de cobrança direta, desligado,
chega a ele (o Checkout Pro não tem estorno pela Infinity).

Junto, como **R-119 (LOW)**: cancelar um estorno manual não avisa o cliente, que já recebeu "reembolso iniciado"
(`cancelManualRefund`); cancelar uma devolução também não manda e-mail (`cancelReturn`). Os painéis novos dizem isso à
equipe ("avise pelo atendimento").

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
- `tests/db/r118-refund-emails.test.ts` (O1): reproduz os e-mails com `it.fails` no comportamento desejado.
- Evidência: `docs/evidence/painel-impacto/`. Capturas por tela (computador e celular), com LEIA-ME, na pasta da
  coordenação `capturas/impacto/`.

## 7. Rollback

Reverter o PR. Sem migration, dado ou configuração. As telas voltam a mostrar só os painéis que já existiam.
