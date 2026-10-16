# NEXT STEPS — ordem aprovada (29/09/2026)

> [Índice da documentação](../README.md) › **Comece aqui**

> Ordem aprovada pelo dono do projeto. Cada item é um bloco próprio: auditoria sem editar → plano → implementação →
> testes → CI verde → PR → merge autorizado. Mudança de ordem só com aprovação explícita.
> Estado de partida: [`CURRENT_STATE.md`](CURRENT_STATE.md). Riscos citados: [`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md).

## ORDEM ATUAL APROVADA
1. ~~**R-37 — cobrança com resultado ambíguo.**~~ Incorporado à `main` (PR #4, `3f41054`).
2. ~~**R-38 — conciliação de estorno sem atribuição por valor.**~~ Incorporado à `main` (PR #8, `e8d483a`, 10/10/2026;
   CI pós-merge verde).
3. **Homologação real do Mercado Pago (R-06)** — o Checkout Pro (a única forma de pagamento) está na `main` desde 10/10
   (#9). Antes, o dono roda o teste local com as contas de TESTE (`RODAR_LOCAL.md`, PR #27); a homologação real precisa
   de domínio público com HTTPS.
   Pix, cartão, webhook no domínio real, estorno parcial/total pelo painel do Mercado Pago e conciliação; prova dos contratos
   K1/K6 (`CHECKOUT_PRO.md`, PR #9);
   só então registrar `MP_HOMOLOGATED_AT`.
4. **Nota fiscal no lançamento: emitida à mão** (decisão do dono (15/10/2026, "NF sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae)): sob pedido e sempre para comprador CNPJ; declaração na prontidão
   (`FISCAL_MANUAL_INVOICE_DECLARED_AT` + `_BY` — [`NF_EMITIDA_A_MAO.md`](../07-lancamento/NF_EMITIDA_A_MAO.md)). A **STAGE 27 — NF-e
   automática** saiu do caminho do lançamento e virou **pós-lançamento** (detalhes abaixo).
5. **Backup/restore completo**, incluindo arquivos e documentos fiscais (R-04), criptografado e offsite, com restore provado.
6. **Integrações reais e configuração de produção** (domínio/HTTPS, proxy e `CLIENT_IP_SOURCE`, Resend, Melhor Envio,
   segredos no cofre, dados legais) — R-01, R-07, R-09.
7. **Observabilidade** (R-23): alertas de 5xx, checkout, webhook, `refund.*`, `email.failed`, jobs, fiscal.
8. **Hardening restante:** R-35, R-36, #418, R-74–R-80, R-82 e demais itens do RISK_REGISTER (R-33/R-57 corrigidos no PR #25).
9. **Segurança final:** MFA do admin (R-02), LGPD (R-08), revisão do threat model (R-28).
10. **Produção interna** (Fase 1 do [`PRODUCTION_ROLLOUT_PLAN.md`](../07-lancamento/PRODUCTION_ROLLOUT_PLAN.md)).
11. **Beta controlado** (Fase 2).
12. **Lançamento** (Fase 3).

### ANTES DO ITEM 3 — aprovado pelo dono em 10/10/2026
Fechar a fila de PRs que são segurança e corrigir o R-71 (cookie de pedido não assinado, HIGH, existe na `main`); integrar o
Checkout Pro como única forma de pagamento. **Feito em 10/10:** R-71 (#21, #24), Checkout Pro (#9) e trilho do orçamento
(#10, #12, #13); depois, #26 (R-72), #27 (demonstração local) e #25 (R-33/R-57). Falta só o PR de documentação:
[`CURRENT_STATE.md`](CURRENT_STATE.md) § "Fila de PRs abertos".

## IMPORTANTE — NOTA FISCAL NO LANÇAMENTO (emitida à mão)
Decisão do dono (15/10/2026, "NF sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae): a loja lança com **nota fiscal emitida à mão**, **sob pedido** do cliente e **sempre que o comprador for
CNPJ**; o dono acompanha o faturamento perto do limite do MEI. Nenhuma venda real (inclusive a produção interna da Fase 1) acontece
sem a **declaração** dessa decisão na prontidão (trava `FISCAL`; gate `G-FISCAL` em [`LAUNCH_READINESS.md`](../07-lancamento/LAUNCH_READINESS.md)).
A NF-e **automática** (STAGE 27, abaixo) é pós-lançamento. Risco: R-39 (HIGH; o que o faz voltar a travar está no R-39).

## STAGE 27 — FISCAL / NF-e (diretrizes obrigatórias)
**Pesquisa normativa (antes de qualquer código, repetida na data da implementação):**
- pesquisar de novo TODA a legislação vigente na data; fontes prioritariamente oficiais: Portal da NF-e / ENCAT, Receita
  Federal, CGIBS, CONFAZ, legislação oficial, Notas Técnicas e Atos Técnicos;
- considerar também mudanças futuras oficialmente publicadas;
- classificar cada regra como **VIGENTE AGORA · PUBLICADA COM VIGÊNCIA FUTURA · CRONOGRAMA OFICIAL · NÃO CONFIRMADA**;
- regra NÃO CONFIRMADA **nunca** vira automação.

**Arquitetura:**
- arquitetura fiscal VERSIONADA (regras com vigência);
- snapshot fiscal IMUTÁVEL por emissão; NF-e antiga não muda quando regras futuras mudarem;
- NCM/CFOP/CEST/origem/tributação incertos ⇒ `NEEDS_REVIEW` (nunca chute);
- não usar IA para inventar classificação fiscal;
- preparar a transição IBS/CBS sem espalhar regras fiscais por Order/Checkout (módulo fiscal próprio, atrás de port/adapter
  do provedor emissor — padrão do projeto);
- emissão MANUAL primeiro; arquitetura pronta para automação futura.
- Ponto de partida já existente: requisito "Central Fiscal" em `PROJECT_CONTEXT.md` (§11r) e `order_documents` (download
  privado de DANFE/XML, hoje só com dados de teste).

**Sub-etapas:**
| Etapa | Escopo |
|---|---|
| 27A | pesquisa normativa + escolha do provedor emissor + arquitetura |
| 27B | emissão manual |
| 27C | Central Fiscal + XML/DANFE |
| 27D | cancelamento, devolução e emissões parciais |
| 27E | homologação + segurança + idempotência + falhas (mesmo rigor da 26C.3: resultado desconhecido nunca vira "falhou") |

A checagem `FISCAL` do `pnpm ops:readiness` já existe (exige a declaração da nota emitida à mão). Quando a STAGE 27 entrar, ela
passa a exigir a emissão configurada e homologada.

## Fora da ordem (não iniciar sem aprovação)
IA, recomendação, novos dashboards, redesign amplo, novos gateways/marketplaces, multi-tenant/SaaS.
