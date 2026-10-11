# Evidência — R-89 (sem link do Mercado Pago com cobrança em andamento)

Documento: [`docs/04-pagamentos/R-89_SEM_SEGUNDA_COBRANCA.md`](../../04-pagamentos/R-89_SEM_SEGUNDA_COBRANCA.md). Rodado localmente em
11/10/2026, com banco de teste descartável (Postgres 16) e Mercado Pago SIMULADO. O CI do PR é a prova oficial.

| Arquivo | O que mostra |
|---|---|
| `before.log` | Testes escritos ANTES da correção, no código antigo. O bloco de pagamento falha 1 de 10; o teste de banco do R-89 falha 7 de 7. Com Pix pendente, cartão em análise ou cobrança retida, o link continuava sendo entregue, e uma sessão nova abria mesmo com cobrança retida. |
| `after.log` | Depois: bloco 10/10, R-89 7/7 e todas as suítes de banco do Checkout Pro (sessões 32, cobranças 43, ações 13, revisões 13 e 7, A-10 11, homologação 19, rollback 3, orçamento 2, R-37 32). |
| `e2e.log` | Suíte `checkout-pro` (servidor próprio, Checkout Pro ligado, gateway de teste): 11/11. Inclui a verificação invertida das linhas 71–75: com o Pix pendente, nenhum "Continuar no Mercado Pago" e o texto "se já pagou, não pague de novo". |
| `checks.log` | Lint e build. |

As capturas (computador e celular, Pix pendente e antes do pagamento) ficam com a coordenação, para o "sim" do dono.

## Revisão independente (PR #49, SHA `03ae6cb`: PODE SEGUIR) — correções
- **M-1:** os textos agora separam a cobrança **viva** (Pix ou cartão: "não pague de novo", "Verificar agora", "se ainda está
  com o código Pix, pode pagar por ele") da **retida** pela conferência ("a nossa equipe precisa conferir; não pague de novo",
  sem "Verificar agora"). `review-before.log`: os testes novos do bloco falham contra o componente e o texto do `03ae6cb`.
- **M-2:** o documento deixa claro que o Pix vence depois do prazo da sessão; na prática, o Pix gerado e não pago segue o
  R-90. O nome do teste foi corrigido.
- **B-1, B-2 e B-6:**
  - `CHECKOUT_PRO.md` atualizado;
  - os resíduos foram registrados na linha do R-89;
  - a recusa ao abrir de novo atualiza a página;
  - a célula do registro foi corrigida;
  - o comentário do texto agora diz que ele precisa do "sim" do dono.
- `review-after.log`: bloco 11/11, R-89 7/7, ações 13, sessões 32, cobranças 43, R-37 32.
- `review-e2e.log`: suíte `checkout-pro` 11/11.
- Capturas (com a coordenação): cobrança viva (Pix pendente) e cobrança retida, no computador e no celular.

## Conferência do delta (`2218eac`: PODE SEGUIR) — correções
- `delta-before.log`: os testes novos falham no código do `2218eac`, já com a base atualizada:
  - N-1: com Pix pendente e cobrança retida ao mesmo tempo, a tela dizia "viva";
  - N-2: ao voltar do Mercado Pago com a cobrança retida, aparecia o aviso "a confirmação aparece aqui".
- `delta-after.log`: bloco 12/12, R-89 8/8, ações 13, sessões 32, cobranças 43, R-37 32, R-87 19; typecheck limpo.
- `delta-e2e.log`: `checkout-pro` 11/11. As capturas da cobrança retida foram refeitas com o texto novo ("Identificamos…").
