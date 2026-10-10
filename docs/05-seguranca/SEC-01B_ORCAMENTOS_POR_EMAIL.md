# SEC-01B — Orçamentos por e-mail e "Minha conta → Orçamentos" (modelo)

> [Índice da documentação](../README.md) › **Segurança**

> PR separado, empilhado sobre o SEC-01 (PR #10, `claude/sec-01-quote-access` @ 99e58a4). O SEC-01 revisado não é
> alterado: este PR só ACRESCENTA uma forma de acesso. Decisão do dono (08/10/2026): o cliente não deve precisar
> lembrar o número do orçamento; a consulta é só pelo e-mail, e a conta ganha um espaço próprio para orçamentos.

## 1. Modelo de autorização

Quem pode ver e responder um orçamento (sempre decidido no servidor, a cada leitura e ação):

| Prova | Como se obtém | O que libera | Expira / cai |
|---|---|---|---|
| **Sessão de consulta por e-mail** (nova) | e-mail → código de 6 dígitos nesse e-mail (`quote_list`) → sessão no banco (`quote_viewer_sessions`, token aleatório só no cookie httpOnly `infinity_orcamentos_sessao`, `path=/orcamento`; no banco só o SHA-256) | os orçamentos cujo e-mail **atual** é o da sessão | 24 h; "Sair desta consulta" revoga; trocar o e-mail do orçamento tira o orçamento da sessão |
| **Conta com e-mail comprovado** (já existia no SEC-01) | login + e-mail confirmado | os orçamentos cujo e-mail atual é o da conta → "Minha conta → Orçamentos" (checkpoint 2) | sessão da conta revogada/expirada; e-mail não comprovado não vale |
| **Permissão por orçamento do SEC-01** (compatibilidade) | código `quote_access` (fluxo antigo por número) | só aquele orçamento, preso ao destinatário | continua sendo aceita até expirar (≤ 24 h); **não é mais emitida** pela interface |

- Número + e-mail continuam sem abrir nada; o número deixa de ser pedido.
- Responder (aceitar/recusar) continua igual ao SEC-01: linha do orçamento travada, autorização, estado, validade,
  troca condicional e auditoria na mesma transação; Origin obrigatório; cota por orçamento só depois da autorização.
  A auditoria passa a registrar `via: "email"` para a sessão por e-mail.
- A sessão por e-mail é **revogável no servidor** (diferente do cookie assinado do SEC-01): fecha parte do R-54.

## 2. Código `quote_list`

- Pedir: só o e-mail. Resposta **sempre igual** ("se houver orçamentos para este e-mail, enviaremos um código"),
  respondida antes de qualquer consulta (emissão em segundo plano, como no SEC-01). O código só é emitido — e o e-mail
  só é enviado — se existir ao menos um orçamento com esse e-mail (não vira canal de spam).
- Mesmo código do projeto: 6 dígitos, HMAC no banco, 10 min, 5 tentativas, uso único, "só o último vale" por
  (e-mail, finalidade) com a trava de emissão/consumo do SEC-01. Mesmos limites por IP (`rateLimitIpKey`) e por e-mail.
- Validar: caminho de banco uniforme e durável (marca transitória + mesmo UPDATE de tentativa), como o SEC-01. O acerto
  consome o código E cria a sessão **na mesma transação** (durável antes do cookie).

## 3. Compatibilidade com o que já existe

| Item existente | Depois deste PR |
|---|---|
| Códigos `quote_access` pendentes (≤ 10 min) | O serviço continua aceitando (função do SEC-01 intocada); a interface não pede mais número, então expiram sozinhos |
| Cookie `infinity_orcamentos` (permissão por orçamento, ≤ 24 h) | Continua aceito para ver/responder aquele orçamento até expirar; não é mais emitido |
| Links antigos `/orcamento?numero=N` (e-mails, assistente de manutenção) | Não abrem nada sozinhos; com sessão/conta/permissão válida, o orçamento N aparece destacado; sem prova, mostram a consulta por e-mail |
| Server Actions da página antiga abertas durante o deploy | IDs de action mudam a cada build: o navegador recebe erro e recarrega (sem efeito no banco) |
| Interruptor `QUOTE_PUBLIC_ACCESS=closed` | Fecha também a consulta por e-mail e a lista |
| Schema | Migration ADITIVA: finalidade `quote_list` no CHECK, tabela `quote_viewer_sessions`, índice em `quotes(email)`. Rollback: `scripts/dev/rollback-sec01b.sql` (só depois que nenhuma imagem deste PR estiver atendendo) |

## 4. Checkpoints

1. **Consulta por e-mail em `/orcamento`** — e-mail → código → lista dos orçamentos do e-mail, cada um com detalhes e
   aceitar/recusar; "Sair desta consulta". Capturas no computador e no celular → **aprovação visual**.
2. **"Minha conta → Orçamentos"** — mesma lista para a conta com e-mail comprovado, sem código. Capturas → aprovação.
