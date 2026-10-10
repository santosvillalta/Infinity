# Guia — Preços, custos e promoções (Etapa 9)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Dado financeiro crítico. "Simples por fora, robusto por dentro" (`docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md`): a tela pede o novo preço; o sistema cuida de canal, vigência, histórico, auditoria e validação.

## Telas
| Tela | O que o usuário faz |
|---|---|
| **Preços** (`/admin/precos`) | vê produto · oferta · preço do site · referência do ML; filtra "só sem preço" |
| **Alterar preço** (`/admin/precos/<oferta>`) | digita o novo preço e salva (um campo). Margem estimada aparece abaixo. *Mais opções* (recolhido): promocional com período, atacado, ativo/inativo, faixas por quantidade |
| **Custos** (`/admin/custos`) | vê custo por unidade vigente e registra um novo (cria vigência; o passado não muda). Kits mostram a soma dos componentes |
| **Promoções** (`/admin/promocoes`) | cria promoção (nome, desconto, alcance, período) e vê situação: agendada / vigente / encerrada / desativada |

## Como o preço é decidido (servidor, `pricing.service.resolveUnitPrice`)
Entrada: oferta + canal + quantidade + data. Precedência **estrita** (R11), primeira regra aplicável vence:
`promotion` → `tier` (faixa por quantidade) → `wholesale` (atacado) → `promo_price` (promocional manual) → `regular`.
A resposta traz `candidates` com todas as regras avaliadas (por que aquele preço saiu). **Cupom não é preço unitário**: é desconto de pedido, aplicado sobre o subtotal já resolvido (`coupons.service.validateCoupon`).
Alternativa "menor preço vence" existe em `config/pricing.ts: strategy` — decisão D-9 pendente.

## Regras garantidas
- Preço só existe por **(canal, oferta)** — índices parciais (R2). **Nunca copiado entre canais** (R12): o preço do ML é só referência na tela.
- Promoção e promocional **nunca alteram** `regular_price_cents`; toda mudança grava `price_history` (trigger, com autor e motivo) e `audit_log`.
- Centavos inteiros em todo o caminho (`fromDecimal` aceita "49,75" e "49.75").
- Validações: promocional < regular; fim depois do início; período sem preço promocional recusado; atacado exige preço + quantidade alcançável e abaixo do regular; faixas crescentes em quantidade, decrescentes em preço, respeitando `minQty`/`qtyStep` da oferta; oferta inativa não tem preço.
- Produto sem preço ativo no canal `site` **não é vendável** (`PriceUnavailableError`) e não ativa (Etapa 7).
- **Custos versionados**: novo custo fecha a vigência anterior (`valid_to`) e cria outra; vigência anterior à atual é recusada. Venda antiga usa `unit_cost_snapshot_cents`; a view usa `product_cost_at(data)`.
- **Sem custo → lucro e margem NULL + alerta**, nunca custo 0. Kit sem BOM → custo NULL.
- Imposto vem de `settings.finance.tax_rate` (hoje 0 %, MEI) — configurável, nunca hard-coded. Alterar gera auditoria.
- Datas em `America/Sao_Paulo`: campos `datetime-local` são interpretados em -03:00; semana começa na segunda.

## Verificado (17/09/2026) — `tests/db/pricing.test.ts`, 12 cenários
Produto sem preço não vendável; permissão e centavos; site ≠ ML; promocional futuro/vigente/expirado com regular preservado; faixas (validação, precedência, passo, oferta inativa); atacado e tier > atacado; promoção (validações, vigente vence tier, aplicada sobre o regular, candidates, desativada); cupom (mínimo, expirado, esgotado, sobre o preço resolvido); custos históricos (passado intacto, kit derivado, permissão `costs.write`); alterar custo/preço não muda pedido antigo (snapshots + view); margem NULL com alerta, alerta abaixo do mínimo, imposto configurável; timezone (23h de domingo → semana anterior; promoção à meia-noite de SP).
**Regressão financeira da semana de 07/09/2026** reproduzida a partir do fixture das 11 linhas: receita 1.613,73 · custo 770,00 · tarifa 265,91 · frete 140,45 · lucro 437,37 · margem 27,10 % · **6 pedidos · 8 itens** · ticket 268,95 · 0 linhas sem custo; frete negativo agregado na semana de 24/08.
