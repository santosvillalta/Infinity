# Infinity AI — arquitetura do agente operacional controlado (PLANEJAMENTO)

> **Este documento é planejamento. Nada aqui está implementado nem autorizado.** Nenhuma ferramenta de escrita, migration,
> endpoint ou mudança de autenticação foi criada nesta etapa. A implementação de cada bloco (§12) exige aprovação própria.
> Fonte do comportamento ATUAL (somente leitura): [`HANDOFF_AI_R1.md`](HANDOFF_AI_R1.md). Este documento não o repete.

## 0. Base analisada e status
| Item | Valor |
|---|---|
| Base | `main` @ `66800c9` |
| Branch analisada | `claude/infinity-ai-r1` (PR #15), HEAD `96e0f9c` |
| Branch deste documento | `claude/infinity-ai-agent-architecture` (empilhada sobre o PR #15) |

| Capacidade | IMPLEMENTADO | VALIDADO LOCALMENTE | VALIDADO EM CI | HOMOLOGADO COM PROVIDER REAL |
|---|---|---|---|---|
| R1 — consulta/análise somente leitura | sim | sim | sim (run 37918724873, `f7930fd`) | **não** (R-41) |
| R2 — chat, histórico 7 d, referências, bruto × estornos | sim | sim (Vitest 1110 ✓; E2E 108 ✓ + 3 pulados por desenho, 6 ✓) | **pendente** (run 37971538747 em `96e0f9c`: install→build ✓, E2E em andamento quando este documento foi escrito) | **não** |
| Propostas / execução de ações | **não** | — | — | — |

Dependências desta arquitetura: PR #15 (merge humano), CI verde no `96e0f9c`, homologação do provider real (R-41).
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
| Conversas e retenção | 7 d por interação, expurgo | `ai_conversations`, `ai_chat_requests` (migrations `20261010120000`, `20261011120000`), job `purge-ai-history` | sim | propostas NÃO podem morrer com a conversa (§9) | — |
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
   ▼  SERVIDOR execute():  revalida sessão/permissão → re-prepara (estado atual) → fingerprint igual? → CLAIM atômico
   │                       AWAITING_CONFIRMATION → EXECUTING → service de domínio com referência {ai_proposal, id}
   ▼  SUCCEEDED / FAILED / NEEDS_REVIEW  (+ auditoria do domínio + transição da proposta)
```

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
| AWAITING → EXECUTING | `UPDATE ... WHERE id = $1 AND status = 'awaiting_confirmation' AND fingerprint = $2 AND expires_at > now()` afetou 1 linha; ator confirmante; sessão revalidada |
| EXECUTING → SUCCEEDED | id(s) do efeito (movimento, promoção, pedido) encontrados pela referência da proposta |
| EXECUTING → FAILED | erro de domínio **antes** de qualquer efeito (transação revertida) ou reconciliação prova ausência |
| EXECUTING → NEEDS_REVIEW | resultado ambíguo (timeout, queda, chamada externa sem resposta, lote parcial) |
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
### 6.2 Confirmação
`POST /admin/ia/propostas/confirmar { proposalId, fingerprint, acks[] , irreversibleAck? }` (`.strict()`).
- Servidor relê a proposta **do próprio usuário** (outro usuário ⇒ 404), revalida sessão e permissão da ferramenta **e do alvo**,
  **re-prepara** com o estado atual. Fingerprint novo ≠ confirmado ⇒ proposta CANCELLED ("mudou desde a prévia") e uma
  nova é oferecida — nunca executa o que o usuário não viu.
- `acks` = exatamente os códigos exigidos pelo preview (padrão `savePromotion`); ação irreversível pede a 2ª confirmação
  (padrão 26A.5 "Sei que esta ação NÃO pode ser desfeita").
- Texto no chat ("sim", "confirmo", "pode fazer") **nunca** confirma. O plano trata isso como pergunta comum.
- Preview não reserva nada (preço, margem, estoque): a revalidação na confirmação é obrigatória.

## 7. Concorrência e recuperação
| Situação | Tratamento |
|---|---|
| Duas abas / clique duplo / confirmação repetida | claim condicional (§5): só um `UPDATE` vence; os outros recebem o estado atual ("já em execução"/"executada") |
| Proposta desatualizada | re-preparo na confirmação; fingerprint divergente ⇒ não executa |
| Perda de permissão / usuário desativado | revalidação no banco antes do claim e antes de chamar o service; o service também exige a permissão |
| Produto/pedido alterado após o preview | entra no `observed` (versão/saldo/status/preço) ⇒ fingerprint muda ⇒ não executa |
| Timeout / queda do processo / resposta perdida | proposta fica EXECUTING; job `reconcile-ai-proposals` (trava própria) procura o efeito pela referência `{ai_proposal, id}`: achou ⇒ SUCCEEDED; não achou e a ferramenta é só-banco ⇒ FAILED (o usuário pode propor de novo); envolve externo ⇒ NEEDS_REVIEW |
| Reinício / várias instâncias | estado e claims no banco; nada em memória decide execução; jobs com `pg_try_advisory_xact_lock` |
| Chamada externa ambígua | nunca repetir; reconciliação SÓ-CONSULTA do domínio (padrão R-37/26C.3); proposta em NEEDS_REVIEW até prova |
| Execução parcial (lote) | cada ação declara `atomic: true|false`. Atômica: um service, uma transação. Não atômica: um item = uma sub-execução com chave `{proposalId}:{itemIndex}`; resultado por item; proposta SUCCEEDED só se todos; senão NEEDS_REVIEW com a lista |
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
- **Preparo:** `promotionDraftSchema` com `type: percent`, `value: 8`, `startsAt` = início indicado ou agora (São Paulo),
  `endsAt` = início + 5 dias às 23:59:59 do 5º dia (regra a confirmar com o dono: "cinco dias" corridos inclusivos),
  `scope: products`. `previewPromotion` calcula por oferta: preço promo = `promoUnitPrice` (regular − `percentOf`, sobre o
  REGULAR, centavos inteiros, mesma fórmula do checkout), margem com imposto e taxa configurados.
- **Margem mínima pedida (25%)** é uma condição da PROPOSTA, não do domínio: oferta com margem < 25% ⇒ item marcado
  "violaria a margem pedida" e a proposta só segue se o usuário removê-lo (ou nova proposta sem ele). **Custo ausente ⇒
  margem desconhecida ⇒ bloqueio desse item** (não presumir que cumpre). Promoções sobrepostas e vencedor aparecem no preview.
- **Confirmação:** cartão com tabela por oferta (regular → promocional, margem, estoque, flags) + `acks` do domínio.
- **Execução:** `savePromotion({mode: publish, fingerprint, ack})` — o próprio service rejeita se o impacto mudou.
- **Falha:** fingerprint do domínio divergente ⇒ CANCELLED + nova proposta; erro de validação ⇒ FAILED sem efeito.
### B. "Adicione 100 unidades deste SKU."
- **Conversa:** "deste" ⇒ SKU resolvido por `products.sku` EXATO (ou alias `resolved`); 0 ou >1 resultado ⇒ pergunta,
  sem proposta. Kit com estoque derivado ⇒ recusa explicada.
- **Preparo:** exige **motivo** (texto curto do usuário, minimizado — sem PII); preview: em estoque/reservado/disponível
  antes → depois (+100).
- **Execução:** `adjustStock({kind: entrada, quantity: 100, reason})` → `recordMovement` com referência `ai_proposal`
  (pré-requisito §7). Nunca escreve saldo.
- **Falha/queda:** reconciliação procura o movimento pela referência ⇒ SUCCEEDED ou FAILED; nunca 200 unidades.
- **Desfazer:** compensação por `reverseMovement` (nova proposta, com motivo).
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
| **2 — execução confirmada de ações B/M selecionadas** | rascunho de produto; entrada/saída de estoque; promoção (via `savePromotion`); migrations de idempotência no efeito; confirmar/cancelar; jobs de expiração/reconciliação | Bloco 1 aprovado; homologação real do provider (R-41) **para o fluxo de proposta**; dono aprovou a lista | sem efeito duplicado em testes de concorrência/crash; auditoria vincula pessoa + proposta; rollout por ação | qualquer duplicidade, execução sem fingerprint, ou SUCCEEDED sem id de efeito |
| **3 — expansão por domínio** | uma ação por vez (pedido operacional, cancelamento, orçamento) com política própria | Bloco 2 estável em produção interna | por ação, mesma bateria do Bloco 2 | pagamentos, estornos, NF-e, permissões e mensagens externas **não entram** sem política e homologação específicas |

**Rollout:** deploy flag global + setting por ação; observabilidade (contagem por estado, NEEDS_REVIEW aberto, falhas por
ação — R-23). **Desligar a IA não desfaz nada já executado**: propostas EXECUTING continuam sendo reconciliadas pelo job;
NEEDS_REVIEW aparece numa lista própria do painel; evidências (proposta, auditoria, efeito) permanecem.

## 13. Plano de testes (planejado — NADA executado)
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
3. Lista inicial do Bloco 2 (sugestão: rascunho de produto, entrada de estoque, promoção).
4. Semântica de "cinco dias" em promoções (corridos inclusivos até 23:59 do 5º dia?).
5. "Margem mínima" pedida na conversa: bloqueia o item (sugerido) ou só avisa?
6. Se o agente pode preparar ações que enviam e-mail ao cliente (cancelamento) já no Bloco 3.
7. Destino do `executeConfirmedTool` legado (aliases da busca): migrar para propostas ou manter fora do agente.

## 15. Riscos residuais
- Provider real não homologado (R-41): a qualidade do plano/linguagem só está provada com o simulador.
- Services sem idempotência no efeito (estoque, criação) exigem migrations antes do Bloco 2.
- Cancelamento de cobrança no Mercado Pago é melhor esforço (R-37 cobre o dinheiro, não evita o pagamento).
- Circuit breaker por processo (R-42) — não afeta execução (que não chama a IA).
- Minimização por regex do texto livre (R-43) — o "motivo" de ajuste de estoque é texto livre e passa pela mesma barreira.
