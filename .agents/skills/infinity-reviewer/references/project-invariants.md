# Invariantes do projeto — Infinity Technology

> Referência da skill `infinity-reviewer`. Fonte de verdade: `PROJECT_CONTEXT.md` e o código atual.
> Se esta lista divergir deles, **eles vencem** — e a divergência é achado de DOCUMENTAÇÃO DESATUALIZADA.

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
- **NF-e é core obrigatório antes de lançamento real** — ausência dela é BLOCKER DE PRODUÇÃO.

## 9. Banco e migrations

- Migrations são aditivas; nunca editar migration já aplicada.
- Toda migration relevante tem rollback documentado (`docs/rollback/`) e análise de dados legados.
- Banco de teste termina exatamente em `_test`; as travas que recusam outros nomes não podem ser enfraquecidas.
- Mudanças de alto risco (checkout, pagamento, estoque, pedidos, migrations, auth) exigem análise de impacto e
  plano de rollback.

## 10. UX

- Desktop e mobile têm igual importância; nada essencial depende de hover.
- Placeholder de layout nunca vira dado comercial real no banco.
