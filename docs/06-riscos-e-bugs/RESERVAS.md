# Reservas de números de risco e bug (R-xx, B-xx)

> [Índice da documentação](../README.md) › [Riscos e bugs](RISK_REGISTER.md) › **Reservas**

> **Arquivo só da coordenação** (decisão do dono, 18/10/2026): saiu do `RISK_REGISTER.md` para que nenhum PR precise editar uma linha
> compartilhada ao registrar um risco. A coordenação reserva o número (ID → PR) aqui **antes** do PR usá-lo; o PR só acrescenta a
> linha dele no `RISK_REGISTER.md`. Resumo por severidade: `pnpm risk:summary`.

## Numeração de IDs — regra de coordenação (10/10/2026; arquivo próprio desde 18/10/2026)

Motivo: PRs abertos em paralelo criaram IDs iguais com significados diferentes (R-41 na `main` = patch do Next; R-41–R-44
no trilho de IA = provedor de IA e renumeração do patch; R-42–R-50 no PR #9; R-50 também no trilho do orçamento).

**Regra:**
1. Todo trilho de trabalho (PR ou PRs empilhados) tem a **própria faixa** (o próximo bloco livre) registrada nesta tabela **pela
   coordenação**, depois de conferir os PRs abertos. Duas
   reservas do mesmo bloco ⇒ quem fizer merge depois renumera.
2. Um PR **nunca renumera** IDs da `main` nem de outro trilho. Colisão ⇒ quem renumera é o PR que está fora da sua faixa.
3. Risco descoberto num PR mas que **existe na `main`** recebe o próximo número livre da faixa da `main` (bloco "71–90",
   depois "91–110", "111–130", "131–140" e agora "141–150", abaixo); a reserva (ID → PR) é anotada nesta tabela pela coordenação. Se o PR não for integrado, a linha vai para a `main`
   num PR só de documentação. Vale para riscos registrados a partir de 10/10/2026 (não é retroativa: o R-42 do PR #9 e o
   R-57 do trilho do orçamento ficam nas faixas dos trilhos). Antes de reservar, conferir as reservas dos PRs abertos; o
   mesmo ID reservado por dois PRs ⇒ quem fizer merge depois renumera.
4. `B-xx` (`BUG_TRIAGE.md`) não tem faixas: usa o próximo livre da `main` (hoje B-11), com a reserva (ID → PR) anotada aqui,
   com o mesmo desempate da regra 3.

Tabela escrita como "bloco NN–NN" de propósito: assim um `grep "^| R-"` encontra só riscos, nunca faixas.

| Bloco | Dono | Situação / reservas |
|---|---|---|
| bloco 01–41 | `main` | usados; R-41 = patch do Next (definitivo) |
| bloco 42–50 | PR #9 (Checkout Pro) | usados no PR como estão |
| bloco 51–60 | trilho do orçamento (PR #10 → #12 → #13) | usa R-51 – R-59. O antigo R-50 desse trilho (cookie de pedido) é o **R-71** — a linha sai do trilho e as referências passam a R-71 |
| bloco 61–70 | trilho de IA (PR #15 → #17 → #19 → #23) | **ao retomar:** renumerar R-41/R-42/R-43 → R-61/R-62/R-63 e desfazer a renumeração do patch do Next (volta a ser R-41) |
| bloco 71–90 | riscos da `main` (novos, ou preexistentes achados em PR — regra 3) | R-71 (PR #20; corrigido no PR #21); R-72 (PR #13: pedido de orçamento público sem limite); R-73 (PR #13: frete a combinar pagável sem frete); R-74 – R-80 (PR de documentação de 10/10: achados baixos das revisões de #9, #21, #22, #24 e do trilho do orçamento); R-81 (PR #27: demonstração local não distingue token de teste de token real); B-10 (PR de documentação: e-mail de "orçamento pronto" prometido e não enviado); R-82 (PR #25: acompanhamento da revisão — testes e rótulo da auditoria); R-83 – R-90 (revisão do sistema de 10/10). **Faixa esgotada** |
| bloco 91–110 | riscos da `main` (continuação da 71–90) | R-91 – R-98 (revisão do sistema de 10/10); R-99, R-100 (PR #34: conferência do delta, riscos preexistentes); R-101 (PR #36: revisão independente); R-102 (PR #43: revisão do PR #37, A6); reservados: R-103 – R-105 (PR #38), R-106 (PR #46), R-107, R-108 (PR #48); R-109 (PR #52), R-110 (PR #53: revisão independente); **bloco esgotado** |
| bloco 111–130 | riscos da `main` (continuação da 91–110; decisão da coordenação, 11/10) | R-111 (PR #55: aviso do orçamento para e-mail digitado errado); R-112 – R-115 (PR dos baixos, parte 3: conferência do PR #54); R-116 (PR #58, login com o Google); R-117 – R-118 (PR #59, painel de impacto: e-mails do estorno e avisos que não saem); R-119 (PR #61, lembrete de pagamento); R-120 (reservado: PR #62, falar com o cliente); R-121 (reservado: PR #68, e-mails com a identidade da loja); R-122 – R-124 (reservados: sessão de E-mails, alertas por e-mail ao dono); R-125 (B1, 2FA do painel: sessão antiga revivia depois da troca de senha); R-126 (B1, revisão do #69: 1º cadastro do 2FA só com a senha); R-127 (B3, plano de emergência: sem tela de auditoria no painel — renumerado de R-126, que ficou com o 1º cadastro do 2FA do #69); R-128 (B3: acompanhamentos do plano de emergência); R-129 (PR #63, Financeiro e Custos: kit vendido sem custo gravado); R-130 (PR #63: lucro sem o frete cobrado; cupom e estorno parcial); **bloco esgotado** |
| bloco 131–140 | riscos da `main` (continuação da 111–130) | R-131 – R-133 (PR #63, Financeiro e Custos: custo de frete ausente conta R$ 0 no lucro; margem sem `costs.read`; centavos do rateio do frete); R-134 (PR #69, 2FA do painel: resíduos da 3ª e da 4ª revisão); R-135 (pacote financeiro: orçamento com kit de estoque pelos componentes não vira pedido); R-136, R-137 (R-04, backup fora do PC — `claude/offsite-backup`: proteção do destino e origem não assinada; limites aceitos); R-138 (PR #99, LGPD L2: o que fica depois da anonimização); R-139 (PR #102, LGPD PR-L4: o que fica da guarda e da limpeza automática); R-140 (PR #103, LGPD PR-L3: o que fica de baixar dados, excluir com carência e trocar e-mail); **bloco esgotado** |
| bloco 141–150 | riscos da `main` (continuação da 131–140; decisão da coordenação, 24/10) | R-141 (PR #105, deploy: Prisma sem motor no estágio `tools` da imagem de produção; V-58); R-142 (PR #104, deploy fase 0: o que fica da implantação no servidor; V-59); R-143 (reservado ao Arquiteto 6 para o V-62; **liberado**: o PR #111 não o usou, então a coordenação pode dá-lo a quem pedir); R-144 (PR #115, Arquiteto 8, planilha de produtos: baixar, prévia, aplicar e desfazer; V-64); R-145 (PR #122, Arquiteto 9, compra-teste real do Mercado Pago no servidor de produção fechado — reservado pela coordenação em 24/10); **próximo livre: R-146** |
| R-216, R-217 | reservados pela Coordenação 8 ao Arquiteto 36 (10/11), peso e medidas do pacote por opção de venda | R-216 usado (branch `claude/peso-pacote`, `PESO_DO_PACOTE.md`); R-217 **não usado**: a coordenação pode dá-lo a quem pedir. (As faixas entre R-146 e R-215 seguem as reservas que a coordenação anota no `HANDOFF_COORDENACAO.md`.) |
| R-218 | reservado pela Coordenação 9 (12/11, sobre `main` `ef831698`) ao Arquiteto 39: convite de avaliação por e-mail a quem comprou sem conta (link com token, descadastro, interruptor próprio) | **usado** (branch `claude/arq39-email-avaliacao-7c2067`, `CONVITE_AVALIACAO_EMAIL.md`). Próximo número livre: R-219 (R-217 segue não usado). |
| R-221 | reservado pela Coordenação 12 (20/12; PR #250 sobre `main` `9fff0877`) ao Arquiteto 51: desconto automático por link de parceiro (cookie assinado → cupom de parceiro no motor R11; marca de origem no pedido) | **usado** (branch `claude/arq51-parceiro-rgbtech-3cf986`, `LINK_PARCEIRO.md`). Próximo número livre: R-222 (R-217 segue não usado). |
| R-222 | reservado pela Coordenação 14 (21/12, sobre `main` `cde5f618`) ao Arquiteto 49: formulário volta ao valor inicial depois da resposta da action (React 19) | **usado** (branch `claude/arq49-hotfix-formularios`, `R-222_FORMULARIOS_REACT19.md`). Próximo número livre: R-223 (R-217 segue não usado). |
| R-223 | reservado pela Coordenação 14 (22/12, sobre `main` `8e217b88`) ao Arquiteto 53: tela Clientes do painel (permissão própria só da Administração, dados pessoais e trilha de auditoria); carimbo de migration `20261222130000` (`20261222130000_customers_overview_permission`, com `.down.sql`; o `20261222120000` é do Arq 52, `product_videos`) | **usado** (PR #256, na main e no ar em `dbb926e2` desde 22/12; branch `claude/arq53-clientes-a-6dfaea`, `R-223_TELA_CLIENTES.md`). Próximo número livre: R-224 (R-217 segue não usado). |
| R-224 | reservado pela Coordenação 15 (22/12, sobre `main` `dbb926e2`) ao Arquiteto 54: guias para o Google editáveis no painel (texto público da loja; `GUIAS.md`) | **usado** (PR A, branch `claude/arq54-guias-google-1e6ae8`). Próximo livre: **R-225** |
| R-225 | reservado pela Coordenação 15 (27/12, sobre `main` `cf625029`) ao Arquiteto 56: reparo fora da página Projetos (`TRABALHOS_E_MANUTENCAO.md` §14) | **usado** (branch `claude/arq56-projetos-celular-e57675`, sem migration) |
| R-226 | reservado pela Coordenação 15 (27/12, sobre `main` `cf625029`) ao Arquiteto 56: manutenção fácil de achar no celular e cartões compactos em Projetos (§14) | **usado** (mesma branch, sem migration) |
| R-228 | reservado pela Coordenação 15 (27/12, sobre `main` `74ad93dd`) ao Arquiteto 43: página Manutenção mais curta no celular (`MANUTENCAO_CELULAR.md`) | **usado** (branch `claude/arq43-manutencao-celular`, sem migration). R-227 não passa por esta branch. Próximo livre: **R-229** |
| carimbo 20261222120000 | reservado pela Coordenação 14 (22/12, sobre `main` `8e217b88`) ao Arquiteto 52: migration `20261222120000_product_videos` (tabela nova `product_videos`, só aditiva; sem R-xx novo) | **usado** (PR #257, na main `982bc5b7` e no ar em `dbb926e2` desde 22/12; branch `claude/arq52-video-produto`, `VIDEO_NO_PRODUTO.md`; rollback `docs/rollback/20261222120000_product_videos.down.sql`). O Arq 53 (Clientes) usa `20261222130000_customers_overview_permission` (reservado pela Coordenação 14; posterior ao nosso, sem conflito). As duas entraram na ordem dos carimbos e já estão aplicadas em produção: **não renomear**. Migration nova usa carimbo posterior a `20261222130000`. |
| carimbo 20261222140000 | reservado pela Coordenação 15 (22/12) ao Arquiteto 54: migration `20261222140000_guides` (tabelas novas `guides` e `guide_old_slugs`, só aditiva, com os 3 guias como rascunho; `.down.sql` em `docs/rollback`) | **usado** (PR A dos guias; na `main` desde `cf625029`, #261, ainda não instalado) |
