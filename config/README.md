# config/

Constantes de negócio **não persistidas** e o mapeamento das variáveis de ambiente.

| Arquivo | Conteúdo |
|---|---|
| `env.ts` | Validação Zod de `process.env` (técnico: banco, chaves, URLs) |
| `store.ts` | Defaults exibíveis quando `settings` ainda não foi preenchido — todos `[CONFIGURAR_*]` |
| `checkout.ts` | Passos, TTL de reserva, limites |
| `pricing.ts` | Precedência de preço, arredondamento, margem mínima default |
| `shipping.ts` | Provedores habilitados, ordem, timeout, fallback |
| `payments.ts` | Gateways habilitados, parcelas |
| `order-status.ts` | Transições permitidas — **importa** `OrderStatus` de `@prisma/client` (a partir da Etapa 4) |
| `roles.ts` | Papéis × permissões (seed da Etapa 5) |
| `channels.ts` | Canais habilitados |

Regra: se um valor precisa ser alterado pelo administrador sem deploy, ele **não** fica aqui — vai para a tabela `settings` (chave documentada em `docs/02-arquitetura/03-MODELO-DADOS.md` §10).
