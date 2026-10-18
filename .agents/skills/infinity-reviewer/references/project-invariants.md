# Invariantes do projeto — Infinity Technology

> Referência da skill `infinity-reviewer`. Resume as decisões aprovadas em `PROJECT_CONTEXT.md` e nos docs do
> projeto. Nenhuma fonte vence automaticamente — ver §0.

## 0. Fontes: o que É × o que DEVE SER

| Fonte | O que prova |
|---|---|
| código atual | **WHAT IS** — o comportamento implementado (que pode conter exatamente o bug procurado) |
| documentação aprovada, decisões do proprietário, esta lista | **WHAT SHOULD BE** — o comportamento pretendido |
| migrations, testes, CI | evidências adicionais do que foi implementado e validado |

- **Nenhuma dessas fontes vence automaticamente** em toda divergência. Divergência é sinal a investigar, não algo
  a resolver por precedência.
- Código que contradiz decisão de negócio ou invariante aprovada → pode ser **BUG CONFIRMADO** ou
  **RISCO PLAUSÍVEL**.
- Documentação que não acompanhou uma mudança corretamente aprovada → pode ser **DOCUMENTAÇÃO DESATUALIZADA**.
- Se não for possível determinar qual lado está correto → registrar como hipótese marcada **REQUER REVISÃO**
  (decisão do proprietário), sem inventar resolução.
- Esta lista também pode estar desatualizada: divergência entre ela e `PROJECT_CONTEXT.md`/decisões mais
  recentes segue a mesma regra.

## 1. Fonte de verdade

- **O navegador nunca é fonte de verdade.**
- O servidor revalida, a cada operação relevante:
  - preço;
  - desconto;
  - frete;
  - estoque;
  - total;
  - autorização (quem pode fazer o quê sobre qual recurso).
- Valor cobrado vem do pedido persistido no servidor, nunca de campo enviado pelo cliente.

## 2. Arquitetura

```
app (rotas, Server Actions, UI)
→ modules (services, regras de negócio)
→ repositories/domain
→ Prisma
```

- UI **não** acessa Prisma nem provedor externo diretamente; leitura pública só via `*.public-repo.ts`/services.
- Integrações ficam atrás de **ports/adapters** (`src/modules/*/ports` ↔ `src/integrations/<tipo>/<provedor>`).
- Adapters de teste (fixture/outbox) são recusados em produção.
- Não duplicar regra nem fonte de verdade: reutilizar o service existente.
- Configuração tipada em `config/`.

## 3. Domínios separados

Cada um tem estado e ciclo de vida próprios; mudar um não deve alterar outro implicitamente:

- `Order`
- `Payment`
- `Refund`
- `Return`
- `Reservation`
- `InventoryMovement`
- `Shipment`
- `FiscalDocument`

## 4. Dados e tempo

- Dinheiro em **centavos inteiros** (nunca float).
- Banco em **UTC**; exibição em **America/Sao_Paulo**.
- Exceção conhecida: frete de canal (Mercado Livre) **pode ser negativo** (subsídio) — não é bug.
- Custo ausente → custo/lucro/margem `NULL`, nunca zero.

## 5. Estoque

- Movimentos de estoque **preservam histórico** (append-only; correção = novo movimento).
- **Nunca criar estoque negativo.**

## 6. Exposição pública

Dados públicos (loja, APIs públicas, HTML, JSON de páginas, logs acessíveis ao cliente) nunca expõem:

- custo;
- margem;
- lucro;
- markup;
- fee interno;
- estoque exato;
- segredo (token, chave, senha);
- PII de outro cliente.

## 7. Cartão

- **PAN completo: NUNCA** (nem em banco, log, fixture ou mensagem de erro).
- **CVV: NUNCA.**
- Guardar no máximo bandeira e últimos 4 dígitos; o cartão chega tokenizado pelo provedor.

## 8. Evolução

- Preservar a possibilidade futura de productização (módulos coesos, config fora do código, integrações por port).
- **Não implementar multi-tenancy prematuramente.**
- **Nota fiscal no lançamento é emitida à mão** (decisão do dono (15/10/2026, "NF sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae)): sob pedido e sempre para comprador CNPJ; a NF-e
  **automática** (Etapa 27) é pós-lançamento. BLOCKER DE PRODUÇÃO é a trava `FISCAL` da prontidão sem a declaração
  (`FISCAL_MANUAL_INVOICE_DECLARED_AT` + `_BY`) **e o registro dela na auditoria** (`pnpm ops:fiscal-declare`, `fiscal.manual_invoice.*`,
  confirmado num terminal — `via: "terminal"`; ensaio não vale; NF_EMITIDA_A_MAO.md §7 e §8); afrouxar essa trava, aceitar a variável
  sem o registro, aceitar registro de ensaio, ou tratá-la como pronta sem a declaração, é BLOQUEANTE.
  Ver `docs/07-lancamento/NF_EMITIDA_A_MAO.md` e o R-39 (com o gatilho que a faz voltar a travar).

## 9. Banco e migrations

- Migrations são aditivas; nunca editar migration já aplicada.
- Toda migration relevante tem rollback documentado (`docs/rollback/`) e análise de dados legados.
- Banco de teste termina exatamente em `_test`; as travas que recusam outros nomes não podem ser enfraquecidas.
- Mudanças de alto risco (checkout, pagamento, estoque, pedidos, migrations, auth) exigem análise de impacto e
  plano de rollback.

## 10. UX

- Desktop e mobile têm igual importância; nada essencial depende de hover.
- Placeholder de layout nunca vira dado comercial real no banco.
