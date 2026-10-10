# Homologação local do Checkout Pro — resultados e achados (PR #9)

> [Índice da documentação](../README.md) › **Pagamentos**

**Data:** 02/10/2026
**Código avaliado:** PR #9 (`claude/checkout-pro-sessions`), SHA revisado **`0aa479d48acec5576ae3832b403284505d19ca9c`**. Este arquivo é a única mudança posterior (somente documentação).
**Ambiente:** WSL2 (Ubuntu 24.04), Node 22, pnpm 9, PostgreSQL 16 local, `next start`, worker de jobs, túnel ngrok gratuito. Contas de teste do Mercado Pago. Sem dinheiro real, sem produção, sem serviço pago.

> **Esta homologação local NÃO autoriza merge, ativação nem produção.** R-06 e K1–K8 seguem pendentes e `MP_HOMOLOGATED_AT` fica vazio.

---

## 1. Provado em teste real

1. **Credencial da conta certa.** O token de teste identifica a conta esperada (`MP_EXPECTED_ACCOUNT_ID`, país MLB, usuário de teste).
2. **Sessão e preferência reais.** A sessão do Checkout Pro abre e gera a preferência no Mercado Pago.
3. **Recusa e aprovação na mesma sessão.** Uma tentativa foi recusada e outra aprovada na mesma preferência; o pedido ficou pago com o valor correto.
4. **Estoque.** Baixou uma única vez.
5. **Meio não aceito (saldo/pré-pago).** O sistema reteve a cobrança, sem efeito no pedido.
6. **Taxa do Mercado Pago.** Aparece no financeiro.
7. **Pedido sem pagamento.** A reserva de estoque é liberada.
8. **Recusa de estorno tratada com segurança.** O 401 do estorno virou `unknown`: valor reservado (R$ 10,00), sem reenvio, sem alterar pagamento ou pedido, conciliação só por consulta.
9. **Rota de webhook.** Assinatura válida aceita (simulação do painel); 401 com assinatura inválida; 415/413/400 conforme o esperado (inclusive corpo chunked, testado por Python).

## 2. Estorno

- **Por API: não funcionou.** O Mercado Pago respondeu **401 "Unauthorized use of live credentials" (código 7)**. A sondagem usou valor de R$ 999,00 de propósito, para não criar estorno. O `GET` de estornos devolveu `[]` (HTTP 200) antes disso.
- O mesmo pagamento de teste veio com `live_mode = true`; a merchant order veio com `is_test = true`.
- **Conclusão para D4:** neste ambiente, estorno por API com credencial de teste não é possível. Prová-lo exige a Trilha B (operação real, com autorização separada). **Não foi feita.**
- **Pelo painel do Mercado Pago (H-13, parcial): provado.** A conta vendedora de teste devolveu **R$ 5,00** do pagamento 181073212953 (estorno 3318157175, `approved`, `source.type = collector`). Consulta posterior à API confirma **um único** estorno (o de R$ 10,00 pedido pela Infinity nunca chegou ao Mercado Pago).
- **A Infinity percebeu o estorno externo sem ação humana** (provavelmente pelo job de convergência de estornos, `refunds.service.ts`; a execução exata não foi identificada, pois não há evento de auditoria próprio). Resultado: pagamento `partially_refunded`, observação `linked` com `status_detail = partially_refunded`, pedido continua `paid`, **nenhuma linha nova no livro de estornos**, e o estorno `unknown` de R$ 10,00 **não foi associado por valor** ao de R$ 5,00.
- **Disponível para estornar no admin: R$ 40,00** (55 − 5 externos − 10 reservados).
- **Bloqueio funcionou:** pedido de estorno acima do disponível foi recusado **antes do POST**, com a mensagem "O Mercado Pago tem 5,00 em estornos sem vínculo com o sistema… esse valor também conta". Nenhum estorno novo foi criado (conferido no banco).
- **Evidência para A-5:** o valor realmente devolvível seria R$ 50,00, mas a tela só permite R$ 40,00 por causa dos R$ 10,00 `unknown` que não existem no Mercado Pago, e não há ação administrativa para encerrá-lo.
- **Não provado:** estorno **total** externo (efeito em status do pedido, estoque e no `unknown`); notificação (webhook) real de estorno.

## 3. Diagnóstico de rede (corrigido)

Durante o teste, `curl` para `api.mercadopago.com` retornou **403 vazio**, e foi levantada a hipótese de bloqueio de IP. **A hipótese estava errada.** Os comandos de teste usavam o token **com as aspas** do `.env` (`grep | cut` as leva junto), e `/sites/MLB` sem token também dá 403. Com o token sem aspas (`tr -d "'\""`), `/users/me` respondeu **200** (conta esperada, MLB), e o worker da Infinity consultou o Mercado Pago normalmente o tempo todo. Não houve bloqueio. A Infinity lê o `.env` sem as aspas e nunca foi afetada. Lição para o roteiro: o `.env` de homologação não deve usar aspas em volta do token, ou os comandos de apoio devem removê-las.

## 4. Aberto, sem explicação

- Notificação real de **`merchant_order`** chegou com **502** (~21:31:56 UTC), nunca apareceu no inspetor do ngrok nem no app. Causa desconhecida.
- Nenhuma notificação real de **`payment`** foi vista.
- O simulador do painel acusou "timeout 22000 ms" enquanto o app respondeu 500 em 741 ms.

## 5. Não testado

Estorno **total** externo pelo painel (passo 9, ainda não decidido: com A-10 vira o caminho oficial e precisa ser provado); Pix (geração e abandono); parcelamento com totais maiores (K7); cancelamento com cobrança pendente (K2); segunda aprovação como exceção; concorrência; disputa (K4); relatórios (K5).

## 6. Achados no PR #9

> **Situação em 03/10/2026:** A-1, A-2, A-3, A-5, A-6, A-7, A-8 e A-10 corrigidos no código da mesma branch (commits e evidência em
> `CHECKOUT_PRO.md` §16 e `docs/evidence/checkout-pro-homolog-fixes/`); A-9 aplicado em `HOMOLOGACAO_R06.md` §11.6; **A-4 sem
> mudança** (análise e proposta para decisão do dono, `CHECKOUT_PRO.md` §16; R-44). As correções foram provadas com Mercado Pago
> SIMULADO — **nenhuma delas comprova contrato real**; R-06 e K1–K8 seguem pendentes; as seções 4 e 5 continuam abertas.

Cada item traz a evidência e a correção **sugerida**, para ser confirmada contra o código antes de implementar.

### A-1 — Redirecionamento do retorno quebra atrás de proxy/túnel
- **Onde:** `src/app/(storefront)/pedido/[id]/retorno-mp/route.ts` → `NextResponse.redirect(new URL(\`/pedido/${id}?retorno=mp\`, req.url), 303)`.
- **Efeito:** atrás do ngrok, `req.url` vira `https://localhost:3000`; o comprador cai numa URL inexistente (contorno manual).
- **Sugestão:** montar a URL a partir do site configurado (`NEXT_PUBLIC_SITE_URL`/`siteUrl`) ou de cabeçalhos de proxy confiáveis. Adicionar teste de rota.

### A-2 — Tela de pagamento oferece Pix e boleto com o Checkout Pro ligado
- **Onde:** `src/components/store/checkout/checkout-flow.tsx` não conhece o Checkout Pro.
- **Sugestão:** com Checkout Pro ativo, a etapa de pagamento deve refletir o fluxo real (redirecionar para a sessão), sem oferecer opções que o fluxo não atende dessa forma.

### A-3 — Preferência não exclui meios não aceitos (K8)
- **Onde:** `config/checkout-pro.ts` (`excludedPaymentTypes: ["ticket"]`).
- **Efeito:** a página do Mercado Pago ofereceu saldo e pré-pago; o desenho aceita só `credit_card` e `bank_transfer/pix`.
- **Sugestão:** restringir/excluir na preferência todos os tipos não aceitos, mantendo a retenção por veredito como defesa.

### A-4 — `live_mode` não separa teste de produção (K6)
- **Evidência:** pagamentos de conta de teste vêm com `live_mode = true`; a merchant order traz `is_test = true`.
- **Atenção:** as proteções do PR #8 e a regra de ambiente dependem desse campo. Mudar com análise de impacto, testes e rollback.

### A-5 — Estorno `unknown` não tem fluxo de encerramento
- **Efeito:** 401/403 viram `unknown` e o valor fica reservado, sem tela ou ação administrativa para reconciliar, encerrar ou liberar (limitação conhecida do R-38).
- **Sugestão:** ação administrativa auditada, com prova externa, para encerrar `unknown`.
- **Situação (10/10/2026, revisão do PR #9):** a ação de encerramento implementada liberava o valor sem prova de não execução e foi **removida**; o `unknown` continua reservado e só a análise humana é registrada (`CHECKOUT_PRO.md` §16, "Estorno `unknown`: análise humana").

### A-10 — Decisão de produto: estorno do Checkout Pro só pelo painel do Mercado Pago
- **Decisão (dono do projeto, 02/10/2026):** para pagamentos do **Checkout Pro**, o estorno é feito **apenas no painel do Mercado Pago**, não pelo admin da Infinity. A Infinity só **lê e reflete** o estorno externo.
- **Motivo:** o estorno por API foi recusado em teste (D4; pode ser limite só do ambiente de teste), o painel funcionou, e o fluxo pela Infinity gerou o `unknown` preso (A-5). Menos pontos com poder de devolver dinheiro.
- **Implementação pedida:**
  1. Para pagamentos do Checkout Pro, **remover (ocultar/desativar) o botão "Estornar"** do admin e exibir a orientação: *"Estorne no painel do Mercado Pago; a Infinity atualiza sozinha."*
  2. O **código de estorno não é apagado**: apenas desativado por configuração/regra, para reverter com facilidade. Estornos de outros meios de pagamento **não mudam** nesta fase.
  3. **Garantir no servidor** (não só na tela) que a ação de estorno recusa pagamentos do Checkout Pro.
  4. Resolver o `unknown` preso (A-5): ação administrativa auditada e justificada, com prova externa, para encerrar um estorno `unknown` e liberar o valor reservado. Estornos `unknown` já existentes continuam tratados com cuidado.
  5. Revisar quem chamava `refundOrder`/estorno (pós-venda, trocas, devoluções) para Checkout Pro, e mostrar a mesma orientação.
  6. Como o estorno passa a ser **externo**, a leitura precisa ser comprovada: estorno parcial já foi observado (seção 2); falta provar o **total** (status do pedido, estoque, `unknown`) e a notificação real de estorno. Sem registro de quem fez/por quê no Infinity: avaliar um registro manual opcional de motivo.
- **Não pedido:** apagar o ledger de estornos nem as proteções de PR #8.

### A-6 — Datas assumem banco em UTC
- **Onde:** `src/lib/db.ts` (`PrismaPg` sem tratamento de fuso).
- **Efeito:** banco com `TimeZone` diferente (aqui America/Sao_Paulo) desloca os horários. Só o banco local foi corrigido (`TimeZone = UTC`).
- **Sugestão:** exigir UTC em documentação/readiness ou tratar o fuso na conexão.

### A-7 — `readiness` só reconhece credencial com prefixo `TEST-`
- **Onde:** `src/modules/ops/readiness.ts` (`MP_CREDENTIALS`).
- **Evidência:** a conta de teste usa token `APP_USR-…`. O readiness é só relatório e não bloqueia sessões.

### A-8 — Webhook responde 500 para id de pagamento desconhecido
- **Onde:** `src/modules/payments/payments.service.ts` (`handleWebhook`) e a rota `/api/webhooks/mercadopago`.
- **Efeito:** pagamento nunca visto gera 500 e retentativas do Mercado Pago.
- **Sugestão:** resposta tratada (200 com registro, ou código adequado) e teste.

### A-9 — Divergências do roteiro (`docs/04-pagamentos/HOMOLOGACAO_R06.md`)
Atualizar o roteiro com o que foi observado: estorno por API recusado em teste (D4); `live_mode`/ambiente (A-4); oferta de saldo e pré-pago (A-3); redirecionamento do retorno (A-1); necessidade de banco em UTC (A-6); webhook com id desconhecido (A-8).

## 7. Pendências formais

- R-06 e K1–K8 pendentes; `MP_HOMOLOGATED_AT` vazio.
- Ao encerrar o ambiente local: `~/bin/homolog-stop` (fecha o túnel público) e apagar `~/infinity/.env.bak-*`.
- Concluir a verificação do estorno do painel (valor devolvido e percepção pela Infinity) quando o bloqueio de rede passar.

---

## 8. Instruções para quem for corrigir (modelo Opus 5.5)

**Escopo:** corrigir A-1 a A-3 e A-5 a A-10 neste PR (A-10 é decisão já tomada pelo dono do projeto; A-5 é resolvido dentro dela). **A-4 (K6)** exige análise de impacto e decisão do dono do projeto antes de mudar; entregar a análise e uma proposta, **sem alterar a regra de ambiente por conta própria**.

**Regras (do `CLAUDE.md` e do histórico do PR):**
- Responder em português do Brasil. Ler `PROJECT_CONTEXT.md` antes de mudanças relevantes.
- Mudanças de alto risco (checkout, pagamento, estoque, pedidos, migrations, auth) exigem análise de impacto e plano de rollback antes.
- Preservar a arquitetura modular e as proteções do PR #8; não duplicar fontes de verdade.
- Migrations aditivas, com rollback fail-closed. Não rodar seed destrutivo, reset de banco nem atualização de dependências sem confirmação.
- Cada correção com teste que **falha antes e passa depois**; rodar a suíte completa, lint, typecheck e build; relatar falhas sem pular nem desabilitar testes.
- **Não fazer merge, deploy, ativação, alteração de infraestrutura nem operação financeira real.** Não usar credenciais reais/produção. Segredos nunca no chat nem em arquivos.
- Manter `CHECKOUT_PRO_ENABLED` desligado por padrão.
- Ao terminar: commit, push na branch do PR #9, parar e pedir revisão independente. Não declarar R-06 nem K1–K8 resolvidos.

**Não afirmar como provado** nada da seção 4 ou 5 deste documento.
