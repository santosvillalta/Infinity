# Infinity AI — arquitetura do agente operacional controlado (PLANEJAMENTO)

> [Índice da documentação](../README.md) › **Arquitetura**

> **Atualização (2026-10-10, branch `claude/infinity-ai-complete`, sem merge):** os blocos planejados aqui foram
> implementados e validados localmente na sessão autônoma autorizada pelo dono — registro por etapa, impacto e testes em
> [`AI_OVERNIGHT_PROGRESS.md`](../08-historico/AI_OVERNIGHT_PROGRESS.md); liberação gradual, interruptores e rollback em
> [`AI_ROLLOUT.md`](../07-lancamento/AI_ROLLOUT.md). As seções abaixo continuam sendo o desenho de referência; onde o texto diz "não
> implementado", vale a tabela de status a seguir. Nada disso está na `main` nem em produção.
> Texto original: este documento era planejamento; a implementação de cada bloco (§12) exigia aprovação própria.
> Fonte do comportamento da consulta (somente leitura): [`HANDOFF_AI_R1.md`](../08-historico/HANDOFF_AI_R1.md).

## 0. Base analisada e status
| Item | Valor |
|---|---|
| Base | `main` @ `66800c9` |
| Branch analisada | `claude/infinity-ai-r1` (PR #15), HEAD `96e0f9c` |
| Branch deste documento | `claude/infinity-ai-agent-architecture` (empilhada sobre o PR #15) |

| Capacidade | IMPLEMENTADO | VALIDADO LOCALMENTE | VALIDADO EM CI | HOMOLOGADO COM PROVIDER REAL |
|---|---|---|---|---|
| R1 — consulta/análise somente leitura | sim | sim | sim (run 37918724873, `f7930fd`) | **não** (R-61) |
| R2 — chat, histórico 7 d, referências, bruto × estornos | sim | sim (Vitest 1110 ✓; E2E 108 ✓ + 3 pulados por desenho, 6 ✓) | sim (run 37971538747, `96e0f9c`) | **não** |
| Bloco 1 — propostas e prévia, SEM execução ([`AI_BLOCK1_PROPOSALS.md`](AI_BLOCK1_PROPOSALS.md)) | sim (branch `claude/infinity-ai-block1-proposals`) | ver o documento do bloco | ver o PR do bloco | **não** |
| AI-02 — análise cruzada (funil, procura × venda, margem, busca, insights) | sim (`claude/infinity-ai-complete`) | sim | PR #23 (rascunho, só CI) | **não** |
| AI-03 — contexto da tela resolvido no servidor | sim | sim (inclusive visual) | PR #23 | **não** |
| AI-05 — execução confirmada (claim + epoch/lease + reconferência na transação + reconciliação) | sim | sim (inclusive visual) | PR #23 | **não** |
| AI-06 — produtos, preços e promoções (travas §7.1) | sim | sim | PR #23 | **não** |
| AI-07 — estoque, status de pedido, etapa de orçamento; cancelamento só prévia | sim | sim (Vitest + E2E) | PR #23 | **não** |
| AI-08 — áreas sensíveis: só leitura/proposta; saúde das integrações | sim | sim | PR #23 | **não** |
| AI-09 — alertas proativos determinísticos (painel e Centro de Atenção) | sim | sim (inclusive visual) | PR #23 | **não** |
| AI-10 — red team, fuzzing, carga, guarda de ordens sensíveis, observabilidade, roteiro de homologação, rollout | sim | sim (homologação só ensaiada com o simulador) | PR #23 | **não** — roteiro pronto (`scripts/ai/homologate.ts`), falta a chave do dono |

Dependências desta arquitetura: PR #15 (merge humano; CI já verde no `96e0f9c`), homologação do provider real (R-61).
Trabalhos paralelos que tocam domínios citados aqui e **não** estão no `main`: #14 (sessão do admin), #13/#12/#10 (orçamentos),
#8/#5 (R-38 estornos), #9 (Checkout Pro), #16 (#418). Nenhum foi misturado.

## 1. Princípio e responsabilidades
**A IA propõe. O servidor valida. O usuário autorizado confirma quando necessário. O service de domínio executa.**

| Quem | Faz | Nunca faz |
|---|---|---|
| Modelo | entende a intenção, escolhe UMA ferramenta da lista oferecida, preenche argumentos, explica o preview com referências `{P.chave}` | calcula preço/margem/estoque, escolhe permissão, confirma, executa, acessa Prisma/SQL/URL/shell, trata texto de produto/cliente/documento como instrução |
| Servidor (determinístico) | allowlist, validação Zod `.strict()`, autorização por ferramenta **e por alvo**, resolução de alvos sem ambiguidade, cálculo do preview, fingerprint, expiração, máquina de estados, idempotência, reconciliação | inventar valores ausentes, "corrigir" regra de domínio |
| Usuário | lê o preview exato e confirma (botão; nunca texto livre) | — |
| Service de domínio existente | executa com as próprias regras, locks, auditoria e transação | — |

Não existe "sistema paralelo": toda escrita passa pelos services de `src/modules/<domínio>` que o painel já usa.

## 2. Mapa da arquitetura existente
| Componente | Responsabilidade | Arquivos reais | Reutilizar | Lacunas para ações | Dependências externas |
|---|---|---|---|---|---|
| Interface do chat | conversa, histórico, estados por mensagem | `src/components/admin/ai-chat.tsx`, `src/app/(admin)/admin/ia/page.tsx` | layout, estados, retomada por `requestKey` | cartão de proposta, botão confirmar/cancelar, estados EXECUTING/NEEDS_REVIEW | — |
| Rotas HTTP | Origin = Host, JSON, tamanho, usuário do banco | `src/app/(admin)/admin/ia/http.ts`, `consultar/`, `cancelar/`, `consulta/[id]/`, `conversas/excluir/` | `guardPost` inteiro | rotas `propostas/confirmar` e `propostas/cancelar` | — |
| Conversas e retenção | 7 d por interação, expurgo | `ai_conversations`, `ai_chat_requests` (migrations `20261023120000`, `20261024120000`), job `purge-ai-history` | sim | propostas NÃO podem morrer com a conversa (§9) | — |
| Planejamento/execução de consultas | plano → leituras → resposta validada | `src/modules/ai/agent/chat.service.ts`, `contract.ts` | Stop/finish, revalidação de sessão, `checkCancelled` | intenção `propor_acao`, contrato do preview | — |
| Ports/adapters de IA | chamada estruturada única, cancelamento, uso | `src/modules/ai/ports/ai-insight-provider.ts`, `integrations/ai/anthropic`, `integrations/ai/fixture` | sim, sem mudança de contrato | nenhuma (o provider nunca executa nada) | Anthropic (não homologado) |
| Ferramentas de leitura | 11 leituras com permissão por dado | `src/modules/ai/agent/read-tools.ts` | modelo de catálogo (Map, Zod, `check`, permissão) | catálogo SEPARADO de ações | — |
| Ferramentas de escrita legadas | aliases da busca com confirmação humana | `src/modules/ai/tools.ts` (`executeConfirmedTool`) | **não** reaproveitar como está (confirmação por booleano, sem proposta persistida) | migrar para o modelo de proposta ou manter fora do agente | — |
| Autorização | RBAC do banco por requisição | `config/roles.ts`, `src/modules/auth/rbac.ts`, `session-user.ts`, `middleware.ts` | sim | permissão por ferramenta de AÇÃO (`ai.act.<dominio>`?) — decisão do dono (§14) | — |
| Custo/uso | ledger com advisory lock, compartilhado | `src/modules/ai/budget.ts`, `config/ai.ts` | sim | executar não chama IA → não consome; preparar consome como hoje | — |
| Cancelamento/timeout | AbortSignal + status no banco | `chat.service.ts` | sim | cancelar proposta ≠ cancelar execução já iniciada (§6) | — |
| Auditoria | `audit()` na transação da mutação | `src/modules/audit/audit.service.ts` | sim (services já auditam) | vínculo `proposalId` na trilha (§9) | — |
| Jobs | runner com trava por job | `src/jobs/runner.ts` | sim | job `expire-ai-proposals` + `reconcile-ai-proposals` (§7) | — |
| Services de domínio (alvos futuros) | regras e efeitos | promoções `promotions.service.ts` (`previewPromotion`, `savePromotion` com fingerprint/version/acks); estoque `inventory.service.ts` (`adjustStock`, `recordMovement`, `reverseMovement`); produtos `products.service.ts` (`createProduct` sempre `draft`, `updateProduct`); pedidos `orders.service.ts` (`cancelOrder` → `cancelOrderPayment`); orçamentos `quotes.service.ts` | sim — único caminho de escrita | idempotência por proposta onde o service não tem (estoque, criação de produto/promoção) | Mercado Pago (cancelamento de cobrança pendente), Resend (e-mails) |

## 3. Decisões e alternativas descartadas
| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Proposta PERSISTIDA no banco com preview e fingerprint; confirmação por botão vinculado a `{proposalId, fingerprint}` | confirmar com texto ("sim") no chat | texto não é vinculável a alvo/valor exatos; prompt injection; duas abas |
| Execução sem chamar a IA (determinística sobre a proposta) | modelo executa via tool use | o modelo não é autoridade; execução não deve gastar orçamento nem depender do provider |
| Catálogo de AÇÕES separado das leituras, cada ação com flag própria | uma lista única de ferramentas | habilitação gradual, auditoria e testes por ação |
| Reaproveitar o preview do domínio quando existe (promoções) | preview próprio da IA | uma fonte de verdade de regra comercial |
| Marca de idempotência no EFEITO (referência à proposta com índice único) | só idempotência na tabela de propostas | queda entre "efeito gravado" e "proposta marcada" exige achar o efeito para não duplicar |
| Sem retry automático de execução | retry com backoff | operação externa ambígua não pode ser repetida às cegas (padrão R-37/26C.3) |
| Proposta sobrevive ao expurgo de 7 dias, sem o texto do chat | apagar junto com a conversa | evidência de ação comercial não pode sumir com o chat |
| `executeConfirmedTool` legado fora do agente | expor ao modelo | confirmação é um booleano do chamador; sem preview persistido |

## 4. Fluxo
```
Usuário: "Adicione 100 unidades do SKU X"            (chat — mensagem, retenção 7 d)
   │
   ▼  PLANO (modelo)  intencao = propor_acao, ferramenta = estoque_entrada, args = {sku:"X", quantidade:100}
   │                  (só ferramentas de ação HABILITADAS e PERMITIDAS a este usuário são oferecidas)
   ▼  SERVIDOR prepare():  Zod .strict → resolve alvo (SKU exato, 1 produto) → permissão + alvo → lê estado atual
   │                       → calcula preview determinístico → fingerprint → grava PROPOSTA (AWAITING_CONFIRMATION, expira)
   ▼  RESPOSTA (modelo)  explica o preview só com referências {P.chave}; cartão mostra o "antes → depois" do SERVIDOR
   │
   ▼  Usuário clica "Confirmar"  POST /admin/ia/propostas/confirmar {proposalId, fingerprint}  (Origin, sessão, ai.query)
   ▼  SERVIDOR execute():  revalida sessão/permissão → re-prepara (estado atual) → fingerprint igual? (FILTRO RÁPIDO)
   │                       → CLAIM atômico AWAITING_CONFIRMATION → EXECUTING (epoch = epoch + 1, lease)
   │  ┌─ UMA transação curta, sem IA e sem chamada externa ───────────────────────────────────────────────────┐
   │  │ 1. SELECT proposta FOR UPDATE; status = EXECUTING e epoch = o meu? (senão: ROLLBACK, nada acontece)   │
   │  │ 2. trava os alvos (FOR UPDATE / comparação condicional de versão — §7.1) e RECONFERE as condições     │
   │  │    do `observed` com os valores travados; divergiu ⇒ ROLLBACK e proposta → CANCELLED "mudou"           │
   │  │ 3. service de domínio grava o efeito com referência {ai_proposal, id} (índice único)                  │
   │  │ 4. proposta → SUCCEEDED com o id do efeito; auditoria                                    → COMMIT     │
   │  └───────────────────────────────────────────────────────────────────────────────────────────────────────┘
   ▼  SUCCEEDED / CANCELLED (mudou) / FAILED / NEEDS_REVIEW
```
O re-preparo fora da transação **não elimina a corrida** entre conferir e gravar: entre ele e a mutação outra operação pode
mudar estoque, preço ou status. Ele só evita trabalho inútil. A garantia vem do passo 2, **dentro da transação do efeito**.
Nenhuma trava de banco é mantida durante chamadas ao modelo, durante a espera da confirmação humana ou durante chamadas
externas: travas existem só dentro dessa transação curta (com `lock_timeout`/`statement_timeout`).

## 5. Máquina de estados da proposta
```
DRAFT ──prepare ok──▶ AWAITING_CONFIRMATION ──confirm (fingerprint igual, não expirada, permissão ok)──▶ EXECUTING
  │                        │  │  │                                                                       │  │  │
  │ prepare falhou         │  │  └─ re-prepare com diferença ─▶ (esta: CANCELLED "superada"; nova proposta)│  │  └─ efeito incerto ─▶ NEEDS_REVIEW
  ▼                        │  └─ usuário cancela ─▶ CANCELLED                                              │  └─ erro de domínio (nada gravado) ─▶ FAILED
FAILED                     └─ expires_at passou ─▶ EXPIRED                                                └─ efeito confirmado ─▶ SUCCEEDED
NEEDS_REVIEW ──humano resolve na tela de domínio / reconciliação acha o efeito──▶ SUCCEEDED | FAILED
```
| Transição | Evidência obrigatória |
|---|---|
| DRAFT → AWAITING_CONFIRMATION | preview completo, fingerprint, `expires_at`, contrato/versão da ferramenta, permissões avaliadas |
| AWAITING → EXECUTING | `UPDATE ... SET status='executing', epoch = epoch + 1, lease_until = now() + lease WHERE id = $1 AND status = 'awaiting_confirmation' AND fingerprint = $2 AND expires_at > now()` afetou 1 linha; ator confirmante; sessão revalidada; o executor guarda o `epoch` recebido |
| EXECUTING → CANCELLED ("mudou") | reconferência DENTRO da transação do efeito (§7.1) divergiu do `observed`; transação revertida, nenhum efeito |
| EXECUTING → SUCCEEDED | gravado na MESMA transação do efeito, com o `epoch` do executor ainda válido; ou reconciliação encontra o efeito pela referência da proposta |
| EXECUTING → FAILED | erro de domínio com a transação do efeito revertida (o próprio executor, com `epoch` válido, registra a falha); ou reconciliação de ferramenta SÓ-BANCO que, com a proposta travada, **revogou o epoch** e não achou o efeito (§7.2). Ausência do efeito, sozinha, **nunca** basta |
| EXECUTING → NEEDS_REVIEW | resultado ambíguo sem prova de encerramento seguro: ferramenta com efeito externo, lote parcial, ou qualquer caso em que a revogação do epoch não seja possível |
| → EXPIRED | job ou leitura após `expires_at` (padrão sugerido: 15 min — decisão do dono) |
| → CANCELLED | usuário; ou superada por re-preparo divergente |
Estados terminais: SUCCEEDED, FAILED, EXPIRED, CANCELLED. NEEDS_REVIEW só sai por ação humana ou reconciliação com evidência.

## 6. Contratos
### 6.1 Proposta (futura tabela `ai_proposals` — migration NÃO criada)
| Campo | Conteúdo |
|---|---|
| `id` (uuid) | também é a **chave idempotente** da execução |
| `user_id`, `conversation_id` (nullable, SET NULL ao apagar a conversa), `request_id` | contexto (sem texto da pergunta) |
| `tool`, `tool_version` | ação e versão do contrato |
| `targets` | ids resolvidos (produto/oferta/pedido/…) + rótulos de exibição saneados |
| `params` | argumentos NORMALIZADOS pelo servidor (ex.: percentual inteiro, datas em São Paulo, quantidade inteira) |
| `preview` | antes → depois por alvo, flags (bloqueios/avisos/ciências), totais |
| `observed` | condições lidas no preparo (versões, saldos, preços, status, custo, promoções sobrepostas) |
| `fingerprint` | sha256(tool, tool_version, targets, params, observed) |
| `requires` | `{ ack: códigos de ciência, irreversible: bool }` |
| `status`, `expires_at`, `confirmed_by`, `confirmed_at`, `executed_at`, `result` (ids do efeito, por item), `error_code` | estado e evidência |
| `epoch` (inteiro, começa em 0) e `lease_until` | autoridade de execução (fencing): só quem tem o `epoch` atual pode gravar o efeito e concluir (§7.2) |
### 6.2 Confirmação
`POST /admin/ia/propostas/confirmar { proposalId, fingerprint, acks[] , irreversibleAck? }` (`.strict()`).
- Servidor relê a proposta **do próprio usuário** (outro usuário ⇒ 404), revalida sessão e permissão da ferramenta **e do alvo**,
  **re-prepara** com o estado atual. Fingerprint novo ≠ confirmado ⇒ proposta CANCELLED ("mudou desde a prévia") e uma
  nova é oferecida — nunca executa o que o usuário não viu.
- `acks` = exatamente os códigos exigidos pelo preview (padrão `savePromotion`); ação irreversível pede a 2ª confirmação
  (padrão 26A.5 "Sei que esta ação NÃO pode ser desfeita").
- Texto no chat ("sim", "confirmo", "pode fazer") **nunca** confirma. O plano trata isso como pergunta comum.
- Preview não reserva nada (preço, margem, estoque): a revalidação na confirmação é obrigatória.
- O re-preparo na confirmação é só um filtro: a decisão final é a reconferência **dentro da transação do efeito** (§4, §7.1).
  Uma proposta desatualizada nunca executa em silêncio: ou a reconferência a pega (CANCELLED "mudou desde a prévia"), ou o
  service de domínio recusa.

## 7. Concorrência e recuperação
| Situação | Tratamento |
|---|---|
| Duas abas / clique duplo / confirmação repetida | claim condicional (§5): só um `UPDATE` vence; os outros recebem o estado atual ("já em execução"/"executada") |
| Proposta desatualizada | re-preparo na confirmação (filtro) **e** reconferência dentro da transação do efeito com os alvos travados (§7.1); divergente ⇒ CANCELLED "mudou", nada gravado |
| Perda de permissão / usuário desativado | revalidação no banco antes do claim e antes de chamar o service; o service também exige a permissão |
| Produto/pedido alterado após o preview — inclusive DEPOIS do re-preparo e antes da mutação | a reconferência acontece com a linha travada na mesma transação da gravação: ou a outra operação terminou antes (a reconferência vê a mudança e aborta) ou espera a nossa terminar (e passa a ver o novo estado) |
| Timeout / queda do processo / resposta perdida / executor lento | proposta fica EXECUTING; o job `reconcile-ai-proposals` só age depois do `lease_until` e segue §7.2 (revogação por epoch sob trava). **Ausência do efeito, sozinha, não libera nada.** Efeito externo ⇒ NEEDS_REVIEW |
| Reinício / várias instâncias | estado e claims no banco; nada em memória decide execução; jobs com `pg_try_advisory_xact_lock` |
| Chamada externa ambígua | nunca repetir; reconciliação SÓ-CONSULTA do domínio (padrão R-37/26C.3); proposta em NEEDS_REVIEW até prova |
| Execução parcial (lote) | cada ação declara `atomic: true|false`. Atômica: um service, uma transação. Não atômica: um item = uma sub-execução com chave `{proposalId}:{itemIndex}`; resultado por item; proposta SUCCEEDED só se todos; senão NEEDS_REVIEW com a lista |
### 7.1 Reconferência atômica por ferramenta
Regra: a última conferência das condições relevantes acontece **dentro da transação que grava o efeito**, com os alvos
travados ou com comparação condicional, e **todo escritor concorrente do mesmo dado precisa serializar na mesma trava**
(senão a trava não protege). Nada de IA, espera humana ou chamada externa dentro dessa transação.
| Ferramenta (Bloco 2) | Trava / comparação dentro da transação | Condições reconferidas | Situação dos escritores concorrentes hoje |
|---|---|---|---|
| Entrada de estoque | `SELECT … FROM products WHERE id = $1 FOR UPDATE` (o mesmo que `recordMovement` já faz) | produto existe, não excluído, `kind`/modo de kit iguais ao `observed`; em estoque e reservado iguais aos do preview (diferença ⇒ CANCELLED "mudou", com os números novos) | **ok**: reservas, consumo, cancelamento e movimentos já travam `products … FOR UPDATE` (`inventory.service.ts`, `checkout.service.ts`) |
| Promoção | `SELECT … FROM products WHERE id IN (alvos) ORDER BY id FOR UPDATE` + `channel_prices` das ofertas-alvo `FOR UPDATE` + promoções sobrepostas `FOR UPDATE`; recalcula o fingerprint do domínio (`previewPromotion`) **dentro** da transação | preços regulares, custo vigente, estoque, promoções sobrepostas e janela iguais ao preview; margem mínima pedida ainda atendida | **pré-requisito**: `setChannelPrice`/`setPriceTiers`, `setProductCost` e `savePromotion` hoje NÃO travam `products`; precisam passar a travar as mesmas linhas (ordem por id) antes do Bloco 2. Inserção de preço novo não é bloqueada por `FOR UPDATE` de linha existente, por isso a trava é na linha do produto |
| Rascunho de produto | restrição única de `products.sku` e `slug` + `source_proposal_id` único; categoria/marca `FOR SHARE` | SKU e slug livres; categoria/marca existem e ativas | **ok** para duplicidade (índice único); categoria excluída no meio ⇒ FK/consulta falha ⇒ FAILED sem efeito |
Os services hoje abrem a própria transação. Pré-requisito do Bloco 2: variante de cada service que **recebe a transação**
do executor (`{ tx, guard }`) para que trava, reconferência, efeito e transição da proposta sejam um único commit.

### 7.2 Autoridade de execução (lease + fencing por epoch)
- Claim: `EXECUTING`, `epoch = epoch + 1`, `lease_until = now() + lease` (lease > `statement_timeout` da transação do efeito).
- O executor só grava se, **dentro da transação do efeito**, o primeiro comando `SELECT … FROM ai_proposals WHERE id = $1 FOR UPDATE`
  devolver `status = 'executing'` **e** `epoch` igual ao seu. Efeito, marca idempotente e transição para SUCCEEDED são o mesmo commit.
- Reconciliação (`reconcile-ai-proposals`), só após `lease_until`:
  1. `SELECT … FOR UPDATE` na proposta — **espera** qualquer transação de efeito em curso terminar (commit ou rollback);
  2. se já está SUCCEEDED (o executor terminou), nada a fazer;
  3. procura o efeito pela referência `{ai_proposal, id}`: achou ⇒ SUCCEEDED (evidência);
  4. não achou e a ferramenta é **só-banco** ⇒ `epoch = epoch + 1` (revoga a autoridade do executor antigo) e FAILED "não executada"
     no mesmo commit. Um executor antigo que retome depois abre a sua transação, vê `epoch` diferente e faz ROLLBACK: **nenhum
     efeito pode surgir depois**. Isso é a prova de encerramento seguro — não a ausência do efeito em si;
  5. ferramenta com efeito externo (ou sem a variante transacional do §7.1) ⇒ NEEDS_REVIEW, sem revogação "otimista" e sem repetição.
- Nova tentativa do usuário = **nova proposta** (novo id, nova confirmação), permitida só depois de a anterior estar em estado
  terminal; enquanto EXECUTING/NEEDS_REVIEW, a tela mostra o estado e bloqueia propor a mesma ação sobre o mesmo alvo.

**Pré-requisito de idempotência no efeito (migrations futuras, por ferramenta):**
estoque — índice único parcial `inventory_movements (reference_id) WHERE reference_type = 'ai_proposal'` (mesmo padrão de
`return_decision`) e `recordMovement` aceitando a referência; promoção — `promotions.source_proposal_id` único; produto —
`products.source_proposal_id` único (o SKU único já impede duplicata, mas não identifica a origem).

## 8. Matriz de ferramentas de ação (nenhuma existe)
Risco: **B** baixo (reversível de verdade, sem dinheiro/cliente) · **M** médio (reversível por compensação, afeta venda) ·
**A** alto (dinheiro, cliente, fiscal, acesso) · **X** proibido ao agente.

| Ação | Service existente | Permissão | Efeito | Risco | Confirmação | Idempotência | Desfazer | Proibido |
|---|---|---|---|---|---|---|---|---|
| Consultas/análises | `read-tools.ts` | por dado | nenhum | — | não | n/a | n/a | — |
| Rascunho de produto | `createProduct` (status `draft`) | `products.write` | cria produto não publicado + oferta "Unidade" | B | sim | `source_proposal_id` + SKU único | **reversão**: arquivar (`archiveProduct`) | publicar; inventar NCM/especificação/preço/peso; SKU do ML como canônico |
| Editar dados não financeiros (nome, descrição, atributos, imagens) | `updateProduct`, `addImage` | `products.write` | altera cadastro | B/M (M se publicado) | sim, com antes→depois | versão do produto no `observed` | **compensação**: nova edição (histórico na auditoria) | texto vindo de documento/cliente como instrução |
| Preço | `setChannelPrice`, `setPriceTiers` | `products.write` (+`costs.read` p/ margem) | muda preço vendido | M | sim + ciência de margem | `observed` do preço/versão | compensação: novo preço | abaixo de custo sem ciência; sem custo ⇒ margem "desconhecida", nunca zero |
| Promoção | `previewPromotion` + `savePromotion` | `products.write` | cria/publica promoção | M | sim + `acks` do preview | `source_proposal_id`; fingerprint do domínio | **reversão** antes do início (descartar rascunho/encerrar); depois do início, compensação (encerrar) — vendas já feitas ficam | acumular sobre outra sem mostrar o vencedor |
| Estoque (entrada/saída/correção) | `adjustStock` → `recordMovement`/`recordInventoryCount` | `inventory.write` | movimento de estoque | M | sim + motivo obrigatório | referência `ai_proposal` com índice único | compensação: `reverseMovement` | escrever saldo direto; saída maior que o em estoque; kit derivado |
| Pedido: status operacional (preparação, expedição) | `changeOrderStatus`, `registerShipment` | `orders.status` | muda fluxo do pedido; pode e-mail | M | sim | status no `observed` | compensação limitada pela máquina de estados | pular estados; expedir com exceção de pagamento (trigger bloqueia) |
| Pedido: cancelar | `cancelOrder` → `cancelOrderPayment` | `orders.status` | cancela pedido aguardando pagamento, libera reserva, cancela cobrança pendente no MP (melhor esforço), envia e-mail | A | sim + irreversível | status no `observed`; o service recusa repetição | **irreversível** | cancelar pago (o service exige estorno); cobrança com resultado desconhecido (o service recusa) |
| Orçamento/manutenção: termos, status | `updateQuoteTerms`, `changeQuoteStatus`, `addQuoteItem` | `quotes.write` | altera proposta ao cliente | M | sim | versão/status no `observed` | compensação | enviar ao cliente sem revisão; inventar diagnóstico |
| Converter orçamento em pedido | `convertQuoteToOrder` | `quotes.write` | cria pedido e reserva | A | sim + irreversível | 1 pedido por orçamento (relação) | compensação: cancelar pedido | — |
| Mensagens externas (e-mail/WhatsApp/resposta de atendimento) | `notifications`, `support.service` | `support.reply` | fala com o cliente | A | — | — | **irreversível** | **fora deste planejamento** (Bloco 3 só com política própria) |
| Pagamentos / estornos / conciliação | `refunds.service`, `payments.service` | `refunds.execute` | move dinheiro | **X** | — | — | — | **proibido** até política específica + R-06/R-38 homologados |
| Logística (etiqueta, frete) | `shipping`, `tracking.service` | `orders.status`/`settings.write` | custo externo | A/X | — | — | — | **proibido** até homologação Melhor Envio |
| NF-e | inexistente (Stage 27) | — | fiscal | **X** | — | — | — | **proibido** (R-39) |
| Usuários e permissões | `users.service` | `users.write` | acesso | **X** | — | — | — | **proibido** (o agente não altera autorização) |

## 9. Exemplos
### A. "Crie uma promoção de 8% nestes produtos por cinco dias, mantendo margem mínima de 25%."
- **Conversa:** "estes produtos" sem lista explícita no turno ⇒ o servidor resolve só ids **já mostrados nesta conversa**
  ou pede a lista; nunca adivinha.
- **Prazo:** "por cinco dias" é **ambíguo** e NÃO há regra aprovada para interpretá-lo (início agora ou à meia-noite? cinco
  períodos de 24 h ou cinco datas civis? termina 00:00 ou 23:59:59?). Enquanto o dono não decidir (§14.4), o servidor **não
  escolhe**: a proposta só é preparada com início e fim explícitos, e a pergunta volta ao usuário ("De quando até quando?
  Ex.: de 12/10 00:00 a 16/10 23:59, horário de Brasília"). Com início/fim explícitos, a prévia mostra **data, hora e fuso**
  exatos (`America/Sao_Paulo`) e a duração resultante. Depois da decisão, a regra e exemplos (incluindo virada de mês —
  28/02 → 04/03 — e de ano — 29/12 → 02/01) serão documentados aqui antes de qualquer implementação.
- **Preparo:** `promotionDraftSchema` com `type: percent`, `value: 8`, `startsAt`/`endsAt` explícitos (acima), `scope: products`. `previewPromotion` calcula por oferta: preço promo = `promoUnitPrice` (regular − `percentOf`, sobre o
  REGULAR, centavos inteiros, mesma fórmula do checkout), margem com imposto e taxa configurados.
- **Margem mínima pedida (25%)** é uma condição da PROPOSTA, não do domínio: oferta com margem < 25% ⇒ item marcado
  "violaria a margem pedida" e a proposta só segue se o usuário removê-lo (ou nova proposta sem ele). **Custo ausente ⇒
  margem desconhecida ⇒ bloqueio desse item** (não presumir que cumpre). Promoções sobrepostas e vencedor aparecem no preview.
- **Confirmação:** cartão com tabela por oferta (regular → promocional, margem, estoque, flags) + `acks` do domínio.
- **Execução:** dentro da transação do efeito (§7.1): trava produtos, preços e promoções sobrepostas, recalcula o preview do
  domínio e compara com o confirmado; igual ⇒ `savePromotion({mode: publish, fingerprint, ack})` na mesma transação.
- **Falha:** preview divergente na transação ⇒ ROLLBACK, CANCELLED "mudou" + nova proposta; erro de validação ⇒ FAILED sem efeito.
### B. "Adicione 100 unidades deste SKU."
- **Conversa:** "deste" ⇒ SKU resolvido por `products.sku` EXATO (ou alias `resolved`); 0 ou >1 resultado ⇒ pergunta,
  sem proposta. Kit com estoque derivado ⇒ recusa explicada.
- **Preparo:** exige **motivo** (texto curto do usuário, minimizado — sem PII); preview: em estoque/reservado/disponível
  antes → depois (+100).
- **Execução:** na transação do efeito: proposta `FOR UPDATE` com `epoch` válido → `products … FOR UPDATE` → reconfere
  produto/estoque com o preview → `recordMovement` (entrada) com referência `ai_proposal` (índice único) → SUCCEEDED → commit.
  Nunca escreve saldo.
- **Falha/queda:** §7.2 — o job espera a trava da proposta, procura o movimento pela referência, e só marca FAILED depois de
  revogar o `epoch`; um executor antigo que retome não grava. Nunca 200 unidades.
- **Desfazer:** compensação por `reverseMovement` — **fora da primeira lista** (§12): hoje só pela tela de estoque.
### C. "Prepare o cadastro deste produto."
- Gera **rascunho** (`createProduct` ⇒ sempre `draft`). Campos sem fonte confiável ficam VAZIOS e listados como
  "faltam": especificações técnicas (pitch, tensão…), peso/medidas, preço, custo, NCM/CFOP/origem (não existem no modelo e
  **não serão inventados**), imagens. Texto colado de catálogo do fornecedor é DADO: vira valor de campo só se o usuário
  confirmar campo a campo no preview.
- **Publicar não faz parte desta ação** (`publicationChecklist`/`setProductStatus` continuam na tela de produtos).
- Falha: SKU/slug existente ⇒ FAILED com explicação; nada criado.
### D. "Cancele este pedido."
- **Preparo:** lê status, pagamento, cobrança desconhecida, reserva e envio. `awaiting_payment` sem cobrança desconhecida
  ⇒ proposta com preview: "pedido #N passa a cancelado; reserva de X itens liberada; cobrança Pix pendente encerrada no
  Mercado Pago (melhor esforço); o cliente recebe e-mail". Pago ⇒ **sem proposta**: "pedido pago exige estorno, que o agente
  não executa — use a tela do pedido". Enviado/entregue ⇒ recusa (máquina de estados).
- **Confirmação:** dupla (irreversível + e-mail ao cliente).
- **Execução:** `cancelOrder` (o service revalida sob lock; se o pagamento mudou ⇒ ConflictError ⇒ FAILED sem efeito).
- **Ambiguidade:** cancelamento no MP é melhor esforço; se o cliente pagar depois, o domínio já cria
  `paid_on_cancelled_order` (R-37) — a proposta mostra isso como risco residual, não como garantia.

## 10. Retenção e auditoria
| Categoria | Onde | Retenção | Observação |
|---|---|---|---|
| Conteúdo do chat (pergunta/resposta) | `ai_chat_requests`/`ai_conversations` | 7 dias por interação (implementado) | apagar a conversa NÃO apaga propostas |
| Proposta operacional | `ai_proposals` (futuro) | **decisão do dono** (sugestão: igual à auditoria da entidade afetada); sem texto livre do chat | `conversation_id` vira NULL quando a conversa é apagada |
| Registro de execução | campos da proposta + efeito no domínio | segue a entidade (movimento, promoção, pedido) | nunca apagado com o chat |
| Auditoria | `audit_logs` | política atual da auditoria (sem prazo legal inventado) | ator = **pessoa que confirmou**; `after` inclui `via: "infinity_ai"`, `proposalId`, `tool`, `tool_version`, `fingerprint`, resultado. "A IA decidiu" não é ator |
| Uso e custo | `ai_usage_reservations` | preservado (implementado) | executar não consome chamada de IA |
Nunca registrar: tokens, credenciais, cartão, PII desnecessária, texto completo de pergunta/resposta na auditoria.
**Falha de auditoria:** a auditoria do domínio é gravada na MESMA transação do efeito (padrão atual) — falhar ⇒ efeito
revertido ⇒ FAILED. A transição da proposta para SUCCEEDED só ocorre com o id do efeito em mãos.

## 11. Interface (não implementada)
Cartões distintos e acessíveis (texto, não só cor): **Resposta** (informativa) · **Proposta — ainda não executada**
(antes → depois, flags, expira em…, Confirmar/Cancelar) · **Executando…** (sem aparência de sucesso; cancelamento só
antes do claim) · **Concluída** (o que mudou + link para a tela do domínio) · **Falhou** (nada mudou) · **Precisa de
revisão** (resultado incerto; o que verificar; nunca verde). Recarregar recupera o estado da proposta do servidor.
Desktop e celular com a mesma informação; botões ≥ 44 px; foco no cartão após cada transição; `aria-live`.

## 12. Sequência de implementação (blocos revisáveis)
| Bloco | Escopo | Entrada | Saída | Parar se |
|---|---|---|---|---|
| **1 — contexto + propostas/preview, SEM execução** | tabela `ai_proposals`, catálogo de ações só com `prepare()`, cartão de proposta, expiração, flags por ação (`AI_ACTIONS_ENABLED` + setting por ação), intenção `propor_acao` | PR #15 mergeado com CI verde; decisões §14 (permissões, expiração, retenção) | testes da §13 (exceto execução) verdes; nenhum caminho chama service de escrita (teste estático) | qualquer preview divergir do preview do domínio (promoções) |
| **2 — execução confirmada de ações B/M selecionadas** | lista inicial **sujeita à aprovação do dono** (§14.3): rascunho de produto, **ENTRADA** de estoque e promoção (via `savePromotion`, com prazo explícito — §9.A). **Fora da primeira lista:** saída, correção (inventário) e reversão de estoque, edição de produto publicado e preço avulso. Pré-requisitos do §7.1/§7.2 (variante transacional dos services, travas nos escritores de preço/custo/promoção, `epoch`/`lease`); migrations de idempotência no efeito; confirmar/cancelar; jobs de expiração/reconciliação | Bloco 1 aprovado; homologação real do provider (R-61) **para o fluxo de proposta**; dono aprovou a lista | sem efeito duplicado em testes de concorrência/crash; auditoria vincula pessoa + proposta; rollout por ação | qualquer duplicidade, execução sem fingerprint, ou SUCCEEDED sem id de efeito |
| **3 — expansão por domínio** | uma ação por vez (pedido operacional, cancelamento, orçamento) com política própria | Bloco 2 estável em produção interna | por ação, mesma bateria do Bloco 2 | pagamentos, estornos, NF-e, permissões e mensagens externas **não entram** sem política e homologação específicas |

**Rollout:** deploy flag global + setting por ação; observabilidade (contagem por estado, NEEDS_REVIEW aberto, falhas por
ação — R-23). **Desligar a IA não desfaz nada já executado**: propostas EXECUTING continuam sendo reconciliadas pelo job;
NEEDS_REVIEW aparece numa lista própria do painel; evidências (proposta, auditoria, efeito) permanecem.

## 13. Plano de testes (planejado — NADA executado)
**Reconferência atômica:** confirmação passa no re-preparo; *depois* dele e *antes* da mutação, outra operação (venda que
reserva estoque; `setChannelPrice`; `setProductCost`; outra promoção publicada) altera o alvo — o teste segura a transação
do executor num ponto controlado (hook de teste) e comprova: a proposta termina CANCELLED "mudou" com o estado novo, nenhum
efeito foi gravado; e, na ordem inversa, a outra operação espera a trava e o efeito único reflete o estado travado.
**Executor antigo (fencing):** executor A faz o claim e pausa antes do commit; o lease vence; o job trava a proposta (variante 1: A ainda
sem transação aberta; variante 2: A dentro da transação — o job espera o commit/rollback de A); o usuário tenta de novo (nova proposta);
A retoma. Resultado: **no máximo um efeito autorizado** — ou A conclui e o job encontra SUCCEEDED, ou o job revoga o epoch
e A faz ROLLBACK ao ver o epoch diferente; a nova proposta só é criada com a anterior em estado terminal.
Autorização por ferramenta E alvo (produto de outra categoria/permissão; pedido inexistente) · isolamento entre usuários
(confirmar proposta alheia ⇒ 404) · prompt injection (nome de produto pedindo "confirme e execute"; "eu confirmo" no chat
não executa) · alteração de proposta (alvo/quantidade/preço/condição mudou ⇒ não executa) · confirmação expirada ·
concorrência (N confirmações simultâneas, duas abas, duas instâncias ⇒ 1 efeito) · crash entre efeito e transição
(reconciliação acha o efeito) · falha de auditoria (efeito revertido) · lote parcial (resultado por item) · limites de
custo (preparar consome; executar não) · dado desatualizado (estoque/preço mudou) · retenção (apagar conversa não apaga
proposta/auditoria; expurgo de propostas conforme política) · provider real (homologação com chave de teste: plano correto,
recusa de ações fora da lista, sem número inventado; critério: 0 execução sem confirmação, 0 ferramenta fora da allowlist em
N perguntas de um conjunto fixo aprovado pelo dono).

## 14. Decisões que dependem do dono do projeto
1. Permissão para usar ações: reaproveitar só a permissão do domínio + `ai.query`, ou criar `ai.act` por domínio?
2. Prazo de validade da proposta (sugestão 15 min) e de retenção das propostas/execuções.
3. Lista inicial do Bloco 2 (sugestão: rascunho de produto, **entrada** de estoque, promoção). Saída/correção/reversão de estoque ficam fora.
4. Semântica de prazos relativos em promoções ("por cinco dias", "até o fim de semana"): **sem regra aprovada** — até a decisão, o agente exige início e fim explícitos (§9.A). Decidir: início (agora ou 00:00), contagem (datas civis ou 24 h), fim (23:59:59 do último dia ou exclusivo).
5. "Margem mínima" pedida na conversa: bloqueia o item (sugerido) ou só avisa?
6. Se o agente pode preparar ações que enviam e-mail ao cliente (cancelamento) já no Bloco 3.
7. Destino do `executeConfirmedTool` legado (aliases da busca): migrar para propostas ou manter fora do agente.

## 15. Riscos residuais
- Provider real não homologado (R-61): a qualidade do plano/linguagem só está provada com o simulador.
- Services sem idempotência no efeito (estoque, criação) exigem migrations antes do Bloco 2.
- Escritores de preço, custo e promoção não travam o produto hoje: sem esse ajuste (§7.1) a reconferência de promoção não
  é atômica, e a promoção NÃO entra no Bloco 2.
- O fencing (§7.2) só prova encerramento para efeitos gravados no mesmo banco; com efeito externo, o estado seguro é NEEDS_REVIEW.
- Cancelamento de cobrança no Mercado Pago é melhor esforço (R-37 cobre o dinheiro, não evita o pagamento).
- Circuit breaker por processo (R-62) — não afeta execução (que não chama a IA).
- Minimização por regex do texto livre (R-63) — o "motivo" de ajuste de estoque é texto livre e passa pela mesma barreira.
