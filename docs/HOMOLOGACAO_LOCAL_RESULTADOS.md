# Homologação local do Checkout Pro — resultados e achados (PR #9)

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
- **Pelo painel do Mercado Pago:** a conta vendedora de teste conseguiu devolver (tela "Pronto, o dinheiro será devolvido!", pagamento 181073212953, R$ 55,00). **Não confirmado:** o valor digitado (R$ 5,00 ou R$ 55,00) e se o pagamento registrou o estorno.
- **Não provado:** que a Infinity percebe um estorno externo (cenário H-13).

## 3. Bloqueio de rede em andamento

Depois do estorno no painel, todas as chamadas a `api.mercadopago.com` passaram a dar **HTTP 403 com corpo vazio** (`curl` e Python, com ou sem token, inclusive no endereço público `/sites/MLB`). **Causa não confirmada** (hipóteses: proteção por excesso de chamadas, bloqueio de IP, instabilidade do Mercado Pago, VPN). Ação combinada: esperar 30 minutos ou mais e testar apenas
`curl -s -o /dev/null -w 'HTTP %{http_code}\n' https://api.mercadopago.com/sites/MLB`.

Nota: o `.env` local guarda o token entre aspas; comandos `grep | cut` levam as aspas junto. A Infinity lê sem as aspas e não é afetada.

## 4. Aberto, sem explicação

- Notificação real de **`merchant_order`** chegou com **502** (~21:31:56 UTC), nunca apareceu no inspetor do ngrok nem no app. Causa desconhecida.
- Nenhuma notificação real de **`payment`** foi vista.
- O simulador do painel acusou "timeout 22000 ms" enquanto o app respondeu 500 em 741 ms.

## 5. Não testado

Estorno total; Pix (geração e abandono); parcelamento com totais maiores (K7); cancelamento com cobrança pendente (K2); segunda aprovação como exceção; concorrência; disputa (K4); relatórios (K5).

## 6. Achados no PR #9 (nenhum corrigido)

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

### A-9 — Divergências do roteiro (`docs/HOMOLOGACAO_R06.md`)
Atualizar o roteiro com o que foi observado: estorno por API recusado em teste (D4); `live_mode`/ambiente (A-4); oferta de saldo e pré-pago (A-3); redirecionamento do retorno (A-1); necessidade de banco em UTC (A-6); webhook com id desconhecido (A-8).

## 7. Pendências formais

- R-06 e K1–K8 pendentes; `MP_HOMOLOGATED_AT` vazio.
- Ao encerrar o ambiente local: `~/bin/homolog-stop` (fecha o túnel público) e apagar `~/infinity/.env.bak-*`.
- Concluir a verificação do estorno do painel (valor devolvido e percepção pela Infinity) quando o bloqueio de rede passar.

---

## 8. Instruções para quem for corrigir (modelo Opus 5.5)

**Escopo:** corrigir A-1 a A-3 e A-5 a A-9 neste PR. **A-4 (K6)** exige análise de impacto e decisão do dono do projeto antes de mudar; entregar a análise e uma proposta, **sem alterar a regra de ambiente por conta própria**.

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
