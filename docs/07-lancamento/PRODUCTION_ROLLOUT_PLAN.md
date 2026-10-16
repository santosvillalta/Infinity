# PRODUCTION ROLLOUT PLAN — Etapa 26B (28/09/2026)

> [Índice da documentação](../README.md) › **Lançamento**

> Lançamento em fases controladas. Nenhuma fase começa sem os critérios de entrada; qualquer critério de saída
> não atendido = volta para a fase anterior. Gates: `LAUNCH_READINESS.md`.

## Fase 0 — Pré-produção / homologação
- **Volume**: zero pedidos reais. **Produtos**: catálogo real em rascunho + 1–2 publicados para teste. **Usuários**: dono + 1 operador.
- **Entrada**: R-01 corrigido; B-03 (E2E autocontido) e CI verde; domínio HTTPS, `AUTH_URL`, segredos gerados no cofre; senha do admin trocada.
- **Fazer**: homologar Pix/boleto no sandbox MP com webhook no domínio real; nota fiscal: declarar a emissão à mão (G-FISCAL; a homologação da NF-e automática, STAGE 27E, é pós-lançamento); Resend com domínio verificado; `ops:readiness` sem BLOCKED de config; restore provado com ARQUIVOS; alertas mínimos (G-OBSERVABILITY).
- **Monitoring**: logs + alertas das chaves de falha; `/api/health` externo.
- **Rollback**: não há dado de cliente; recriar ambiente.
- **Saída**: gates G-SECURITY, G-CI, G-RECOVERY fechados; G-PAYMENT fechado em sandbox.

## Fase 1 — Produção interna
- **Volume**: pedidos feitos pela própria equipe (≤ 10), pagos com dinheiro real de baixo valor e estornados.
- **Produtos**: poucos, com preço/estoque/foto/medidas reais. **Usuários**: equipe.
- **Entrada**: Fase 0 concluída; **nota fiscal emitida à mão, sob pedido e sempre para comprador CNPJ, com a declaração na prontidão (gate G-FISCAL — decisão do dono (15/10/2026, "NF sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae))**; R-37 corrigido; Mercado Pago homologado (R-06); políticas e dados da empresa publicados. (R-03 e R-12 já corrigidos na 26C.3.)
- **Monitoring**: revisão diária de auditoria (`refund.*`, `payment.webhook.*`, `email.failed`, `auth.login.rate_limited`).
- **Rollback**: `git revert` + deploy da imagem anterior; banco: backup pré-deploy + restore em banco novo; migrations só aditivas (rollback SQL por migration, como `scripts/dev/rollback-*.sql`).
- **Saída**: 100% dos pedidos operados do início ao fim sem intervenção no banco; conciliação MP × `payments` bate; nenhum e-mail perdido.

## Fase 2 — Poucos pedidos reais controlados (beta)
- **Volume**: ≤ 20 pedidos/semana de clientes convidados. **Produtos**: catálogo inicial. **Usuários**: clientes convidados + equipe.
- **Entrada**: Fase 1 sem incidente; R-04 (backup de arquivos) e R-11 (fila de e-mails) resolvidos; procedimento manual de LGPD escrito (R-08).
- **Monitoring**: alertas ativos; conciliação semanal pagamento × pedido × estorno; checagem do #418 com captura persistente.
- **Rollback**: pausar vendas (produtos em rascunho) sem derrubar a conta do cliente; mesma estratégia de deploy.
- **Saída**: 4 semanas sem incidente financeiro/dados; tempo de resposta do atendimento dentro do combinado.

## Fase 3 — Lançamento público inicial
- **Volume**: aberto, sem mídia paga agressiva. **Usuários**: público.
- **Entrada**: **MFA obrigatório para admins + recovery codes + break-glass documentado** (R-02); políticas LGPD e fluxo de direitos do titular; R-10 corrigido; indexação liberada (domínio definitivo).
- **Monitoring**: alertas + revisão diária das métricas de checkout/pagamento; plantão definido.
- **Rollback**: feature flags de pagamento (desligar método), modo "sem pagamento online" já existente, rascunho em massa de produtos.
- **Saída**: estabilidade de 8 semanas; custo de operação conhecido.

## Fase 4 — Expansão
- **Entrada**: teste de carga sintético aprovado; rate limits compartilhados (R-13) se houver 2+ instâncias; auditoria de listas sem limite (R-19).
- **Monitoring**: métricas de desempenho (p95 de checkout, consultas lentas).

## Teste de carga futuro (plano — NUNCA no banco de desenvolvimento real)
Banco `_test` dedicado, dados sintéticos gerados por script com a guarda `_test`:
| Cenário | Volume | Medir |
|---|---|---|
| Catálogo | 1.000 e 10.000 produtos | listagem/busca (trigram) p95; tamanho de payload |
| Pedidos | 100.000 pedidos, 300.000 itens | painel de pedidos, financeiro, Minha Conta paginada |
| Clientes | 50.000 | login, busca de cliente no painel |
| Rastreio | 1.000.000 eventos | detalhe do pedido, job `sync-tracking` |
| Atendimento | 20.000 casos, 200.000 mensagens | fila priorizada, indicador global |
| Checkout concorrente | 50 compradores na mesma oferta | reservas, sem overselling, p95 |
Critério: sem N+1 visível, nenhuma lista sem limite, p95 aceitável definido antes do teste.
