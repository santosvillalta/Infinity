# HANDOFF — Infinity AI, Rodada 1 (AI-00 + AI-01 + AI-02)

> Consulta e análise em linguagem natural DENTRO do painel. **Somente leitura**: nenhuma ferramenta altera dado
> comercial. Base: `origin/main` @ `66800c9`. Autorização do dono do projeto para iniciar a IA (que o `NEXT_STEPS.md`
> listava "fora da ordem") registrada nesta rodada. Status por item no fim deste arquivo.

## 1. Mapa (registrado ANTES da implementação)

### 1.1 Caminho da pergunta até a resposta
```
navegador (/admin/ia, componente cliente)
  └─ POST /admin/ia/consultar  (JSON; requestKey gerado no cliente)
       1. middleware do painel: sessão + permissão da rota (ai.query)                       [barreira 1]
       2. handler: Origin obrigatório e igual ao Host; content-type JSON; corpo ≤ 4 KB      [CSRF/abuso]
       3. currentUser() relido do BANCO (desativado/senha trocada → 401)                    [barreira 2]
       4. chat.service.ask():
          a. feature flag (env AI_CHAT_ENABLED) E interruptor operacional (setting ai.chat.enabled)
          b. requirePermission(ai.query); provedor configurado? senão "IA não configurada"
          c. minimização da pergunta (bloqueia CPF/CNPJ/e-mail/telefone/cartão — não redige em silêncio)
          d. ai_chat_requests: (usuário, requestKey) único → refresh/clique duplo/reenvio NÃO chamam de novo;
             1 consulta em andamento por usuário (índice único parcial)
          e. RESERVA de orçamento no Postgres (advisory lock: conta e grava na mesma transação; multi-processo)
          f. chamada 1 (PLANO): o modelo escolhe ferramentas SÓ do catálogo de leitura permitido a ESTE usuário
          g. servidor valida nome (allowlist) + argumentos (Zod .strict) + permissão; executa as leituras
          h. RESERVA de novo → chamada 2 (RESPOSTA): o modelo explica os RESULTADOS das ferramentas
          i. validação: Zod estrito, fontes ⊆ fontes executadas, todo número citado existe nos resultados,
             sem causalidade afirmada, sem "executei", sem vazamento de prompt, texto saneado
          j. grava a resposta validada (24 h, só do próprio usuário) + auditoria resumida
  └─ resposta JSON → renderização como TEXTO (sem HTML/markdown/links/imagens do modelo);
     métricas e links vêm do SERVIDOR (resultados das ferramentas), não do texto do modelo
```

### 1.2 Autenticação e permissões em cada ponto
- Abrir o recurso: permissão nova `ai.query` (só o papel `admin` por padrão; migration aditiva). NÃO concede dado algum.
- Cada ferramenta declara a(s) permissão(ões) do DADO e é filtrada antes de ser oferecida ao modelo **e** rechecada
  antes de executar (o servidor nunca confia no nome vindo do modelo).
- Custo/lucro/margem só com `finance.read` **e** `costs.read` (mesma regra do context builder da 23D.2; mais
  estrita que o `getKpis`, que expõe lucro a quem tem só `finance.read`).
- Usuário, papéis e permissões vêm SEMPRE do banco a cada requisição. Campos `userId`, `role`, `permissions`,
  `costScope` no corpo são rejeitados (`.strict()`).
- Resposta guardada: só o próprio autor lê, e só se as permissões atuais tiverem a MESMA impressão digital das usadas
  na geração (perdeu permissão → a resposta antiga não é mostrada).

### 1.3 Ferramentas de leitura (catálogo exclusivo `modules/ai/agent/read-tools.ts`)
| Ferramenta | Permissão | Fonte (serviço reaproveitado) |
|---|---|---|
| `vendas_periodo` | finance.read (+costs.read p/ custo) | `periodTotals` (v_sale_lines_profit) — período atual × anterior equivalente |
| `produtos_mais_vendidos` | finance.read (+costs.read p/ margem) | `getProductPerformance` (sem custo p/ quem não tem costs.read) |
| `estoque_baixo` | products.read | `v_low_stock` (lista + total) |
| `risco_de_ruptura` | finance.read | motor de insights 23D.1 (`getInsights`, tipo `risco_estoque`) — só leitura |
| `ruptura_x_vendas` | finance.read + products.read | estoque atual × vendas atual/anterior (sem histórico diário: limitação explícita) |
| `pedidos_que_precisam_de_atencao` | orders.read | contagens do painel (atrasados, a preparar, sem pagar, pós-venda, cobrança não confirmada) |
| `orcamentos_aguardando` | quotes.write | fila de orçamentos de produtos (só número, idade, situação — sem PII) |
| `fila_de_manutencao` | quotes.write | orçamentos `kind=maintenance` + grupos de sintoma (códigos) |
| `lacunas_de_custo` | costs.read (+finance.read p/ vendas sem custo) | `v_products_without_cost` + linhas vendidas sem custo |
| `excecoes_financeiras` | orders.read (+refunds.execute p/ estornos) | contagens de exceções de pagamento abertas, cobranças e estornos não confirmados |

Serviços com EFEITO COLATERAL descartados de propósito: `getQuote` (recalcula e grava `totalCents`),
`listQuotes` (devolve e-mail/telefone/documento/notas), `getAttentionItems` (registra observações),
verificações no Mercado Pago (`verify*`/`reconcile*` consultam o provedor e ATUALIZAM pagamentos/estornos),
`refreshTracking`. Nenhuma ferramenta de escrita (incluindo `AI_TOOLS` de aliases da busca) é importada pelo agente.

### 1.4 Dados enviados ao provedor
- A pergunta (≤ 500 caracteres) só depois da minimização; com dado pessoal detectado, NADA é enviado e a tela pede
  para reformular. Regex não garante proteção total — é a primeira barreira, não a única (o contexto do servidor
  também não contém PII).
- Catálogo das ferramentas PERMITIDAS ao usuário (nome, finalidade, argumentos).
- Resultados das ferramentas: agregados, SKU/nome de produto (saneados como DADO, ≤ 80 caracteres), números de
  pedido/orçamento, datas. Nunca: nome/e-mail/telefone/documento/endereço de cliente, notas internas, mensagens,
  payloads de provedor, tokens, segredos.
- Tudo o que vem do banco é DADO não confiável, entregue dentro de `<dados_da_loja>`; o servidor — não o prompt — é
  quem limita ferramentas, permissões e destinos.

### 1.5 Cálculo das métricas
Determinístico no servidor, pelas definições já aprovadas (`v_sale_lines_profit`): faturamento = itens de pedidos
`paid/preparing/shipped/delivered` + vendas importadas do Mercado Livre; cancelados/estornados ficam FORA; estorno
parcial NÃO é descontado; frete cobrado do cliente não entra no faturamento; custo ausente ⇒ custo/lucro/margem
NULL (nunca zero) e a resposta diz quantas linhas estão sem custo. O modelo só cita números que o servidor calculou.

### 1.6 Limites e consumo (`config/ai.ts`, `AI_CHAT`)
Orçamento GLOBAL compartilhado com a interpretação de insights (mesmo dia/mês/usuário): ledger
`ai_usage_reservations` gravado ANTES de cada chamada, com `pg_advisory_xact_lock` (conta + grava atômico,
multi-processo). Reserva nunca é devolvida (a chamada pode ter sido cobrada). Linhas antigas da auditoria da 23D.2
continuam contando (sem dupla contagem). Por pergunta: 2 chamadas ao provedor, ≤ 4 ferramentas, ≤ 20 linhas por
ferramenta, contexto ≤ 16 KB, saída 600/1.200 tokens, 45 s no total; por usuário: 12 perguntas/hora (no banco) e
1 em andamento.

### 1.7 Auditoria
`ai.chat.answered | ai.chat.failed | ai.chat.denied` com: ator, ferramentas consultadas, decisão de autorização,
resultado, duração, uso, `requestId` (correlação). Sem pergunta, sem resposta, sem dados. O controle de consumo NÃO
depende da auditoria (é o ledger): perder um evento de auditoria não abre bypass de orçamento.

### 1.8 Falhas
Provedor ausente → "IA não configurada" (nenhuma resposta fictícia). Credencial inválida/rate limit/HTTP/
indisponível/timeout/resposta inválida/banco fora/limite interno/sessão perdida/cancelamento → mensagem humana,
sem stack, sem payload. Cancelamento propaga `AbortSignal` até o `fetch` do adapter; a reserva fica consumida.
Qualquer controle essencial (autorização, orçamento) que não puder ser verificado → BLOQUEIA.

### 1.9 Isolamento da escrita
O agente importa SOMENTE `read-tools.ts`. Teste estático garante que nada de `modules/ai/agent` importa
`modules/ai/tools.ts` nem funções de escrita; nome desconhecido/`__proto__`/`constructor` → recusado; "eu confirmo"
não muda nada (não existe caminho de execução). Teste de integração prova que entidades comerciais não mudam.

### 1.10 Impactos e rollback
Aditivo: permissão `ai.query`, tabelas `ai_chat_requests` e `ai_usage_reservations`, rota e página novas.
Desligar sem deploy: setting `ai.chat.enabled=false`. Desligar no deploy: `AI_CHAT_ENABLED=false` (padrão).
Rollback do schema: `docs/rollback/20261010120000_ai_chat.down.sql` (ver §5).

## 2. O que a rodada entrega
- **AI-00 (arquitetura/segurança/política):** permissão `ai.query`; flag de deploy `AI_CHAT_ENABLED` (padrão `false`) +
  interruptor operacional `ai.chat.enabled` (tela `/admin/ia`, `settings.write`, auditado); ledger de consumo
  (`modules/ai/budget.ts`) usado também pela interpretação de insights (23D.2); política do agente (`agent/contract.ts`);
  minimização da pergunta (`agent/privacy.ts`); rotas com Origin obrigatório (`app/(admin)/admin/ia/http.ts`).
- **AI-01 (consulta com dados reais e autorizados):** catálogo de 10 ferramentas de leitura (`agent/read-tools.ts`),
  orquestração em duas chamadas (plano → leituras do servidor → resposta) em `agent/chat.service.ts`.
- **AI-02 (análises cruzadas):** comparação de períodos equivalentes (inclusive parciais), ruptura × vendas,
  lacunas de custo × faturamento, risco de ruptura (motor 23D.1), exceções financeiras registradas.
- **Tela:** `/admin/ia` (menu Inteligência → Infinity AI): pergunta, exemplos conforme o acesso, carregamento,
  trava de envio duplo, cancelar, resposta (fatos / hipóteses / o que conferir / limitações), métricas e tabelas do
  servidor por fonte, período e comparação, "dados consultados em", link "Abrir no painel" montado pelo servidor.

## 3. Limites (finitos, em `config/ai.ts`)
| Limite | Valor |
|---|---|
| chamadas ao provedor por dia (loja) / mês (loja) / dia por usuário | 200 / 3.000 / 40 — **compartilhados** com a 23D.2 |
| perguntas por usuário por hora (no banco) | 12 |
| consultas em andamento por usuário | 1 (índice único parcial) |
| chamadas ao provedor por pergunta | 2 (plano + resposta; sem laço) |
| ferramentas por pergunta / linhas por ferramenta | 4 / 20 (total real sempre informado) |
| contexto da resposta | 16 KB (tabelas encolhem com aviso) |
| tokens de saída | 600 (plano) / 1.200 (resposta) |
| tempo total / por chamada / por ferramenta | 45 s / ≤ 25 s (`providerTimeoutMs`) / 8 s |
| retenção da resposta | 24 h, só o autor, só com as mesmas permissões |
Sem retry automático. Custo em reais NÃO é exibido (sem preço confiável por chamada); tokens ficam no ledger quando o
provedor informa.

## 4. Testes
- `tests/db/ai-chat.test.ts` (23): sem permissão; `ai.query` sozinho não lê nada; flag/interruptor; provedor ausente;
  usuário desativado no meio da consulta; outro usuário; permissão alterada depois (cache/histórico); nomes
  desconhecidos/`__proto__`/`constructor`/ferramentas de escrita; "eu confirmo"; pedido de alteração; argumentos
  malformados e campos de identidade; venda sem acesso a custo (inclusive por plano do modelo); import estático
  (agente não importa escrita); métricas do servidor e custo ausente; injeção em pergunta e em nome de produto;
  resposta inventando fonte/métrica/número/causa/execução e malformada; dados insuficientes; PII não sai;
  entidades comerciais intactas (hash); períodos parciais; clique duplo/refresh/reenvio (1 execução); concorrência
  (advisory lock) somando 23D.2; **3 processos separados** no mesmo orçamento; limite por hora; controle de consumo
  indisponível (lock preso) BLOQUEIA; timeout/erro/cancelamento com reserva não devolvida; auditoria sem pergunta.
- `tests/db/ai-chat-route.test.ts` (5): CSRF (sem Origin, outra origem, `null`, formulário, text/plain, corpo grande)
  sem gravar nem reservar; sem sessão / desativado → 401; sem `ai.query` → 403; campos extras → 400; fluxo com o
  `fixture`; outro usuário → 404; cancelar.
- `tests/e2e/infinity-ai.spec.ts` (5): menu → exemplo → resposta (1280, 390, 320, sem overflow, sem erro de
  hidratação/React); pedido de alteração recusado; PII; operador sem `ai.query`; CSRF com sessão válida.
- Testes existentes da 23D.2/23D.3C (26) seguem verdes com o orçamento no ledger.

## 5. Rollback
1. Desligar sem deploy: `ai.chat.enabled = false` (botão na tela ou settings). Desligar no deploy: `AI_CHAT_ENABLED=false`.
2. Código: reverter os commits da branch. 3. Schema: `docs/rollback/20261010120000_ai_chat.down.sql` — remove a
   permissão, o setting e `ai_chat_requests`; **preserva** `ai_usage_reservations` (histórico de consumo) e a auditoria;
   recusa se houver consulta em andamento. A 23D.2 volta a contar pela auditoria (código anterior).

## 6. Status
| Item | Status |
|---|---|
| AI-00, AI-01, AI-02 | **IMPLEMENTADO** |
| Contrato de segurança, consumo e leitura | **VALIDADO COM FIXTURES** (provedor falso + `fixture`) |
| CI | ver PR (preenchido no relatório final) |
| Provedor real (Anthropic) | **HOMOLOGAÇÃO REAL PENDENTE** (R-41) — nunca chamado nesta rodada |
NÃO é requisito de lançamento; não encerra R-38, homologação do Mercado Pago nem Stage 27/NF-e.

## 7. Limitações conhecidas
- Circuit breaker e abort imediato são por processo (R-42); orçamento e limites por usuário são do banco.
- Minimização por padrão (regex) não reconhece todo dado pessoal (R-43).
- Sem histórico diário de disponibilidade: "ruptura × vendas" é observação, não mede dias sem estoque.
- "Itens" = ofertas vendidas (pacote conta 1); unidades-base aparecem só em ruptura × vendas.
- Cancelamento entre instâncias é cooperativo (a consulta para no próximo ponto de checagem); a chamada externa em
  curso noutra instância pode completar (e já foi reservada).
- Uma pergunta por vez (sem conversa multi-turno); exemplos dependem das permissões.

## 8. Próximas etapas (NÃO iniciadas)
AI-03 (agente contextual por tela) em diante, somente com nova aprovação. Antes de ligar em qualquer ambiente real:
homologação do adapter real (R-41), revisão LGPD do uso de provedor externo (R-08/R-43) e decisão deliberada sobre
`AI_CHAT_ENABLED`.
