# CURRENT STATE — foto de 20/12/2026

> [Índice da documentação](../README.md) › **Comece aqui**

> **Esta é uma FOTO DE HOJE, curta de propósito — não é diário.** Responde: o que está no ar, o que está aberto, o que o dono decidiu
> e que continua valendo, e como trabalhar. Se divergir do código ou dos documentos oficiais (`RISK_REGISTER`, `BUG_TRIAGE`,
> `LAUNCH_READINESS`), o código e esses documentos vencem — e esta foto deve ser corrigida.
>
> **Regra de manutenção (dono, 08/12/2026):** PR novo **atualiza esta foto** (troca o que mudou: produção, abertos, decisões) e o
> **histórico vai para o diário** em [`../08-historico/DIARIO_CURRENT_STATE.md`](../08-historico/DIARIO_CURRENT_STATE.md) (e, para
> o contexto geral, [`../08-historico/DIARIO_PROJECT_CONTEXT.md`](../08-historico/DIARIO_PROJECT_CONTEXT.md)). Não se acrescenta linha
> "o que este PR fez" aqui. O diário traz, sem cortes, tudo o que esta página dizia até 07/12/2026: o "CONCLUÍDO" de cada PR, a fila de
> PRs de outubro, o diário de 09/10 a 07/12 e as decisões do dono de 10 a 16/10.
>
> Este arquivo **não guarda** o SHA de cada PR aberto, o estado do CI de cada PR nem o próximo número de risco livre (envelhecem em
> horas): veja `git log origin/main`, a página de cada PR (`gh pr list`) e o "próximo livre" em
> [`RESERVAS.md`](../06-riscos-e-bugs/RESERVAS.md) (o resumo dos riscos abertos sai de `pnpm risk:summary`).

## 1. No ar hoje
- **`main` = produção = `fa17f73e`** (#250, link de parceiro; no ar desde 20/12/2026, 18h04 BRT; com a migration `20261220100000_partners`).
  **Rollback:** primeiro, pausar o parceiro no painel. `infinity-atualizar 9fff0877` (a versão anterior) é **recusado** enquanto a migration
  estiver no banco: a ordem é parar a loja, rodar o `down.sql` e só então voltar o código ([`LINK_PARCEIRO.md`](../03-funcionalidades/LINK_PARCEIRO.md) §8).
- Loja pública em `infinityled.com.br` (Hostinger VPS atrás do Cloudflare "Full (strict)"; roteiro e riscos em
  [`IMPLANTACAO_SERVIDOR.md`](../07-lancamento/IMPLANTACAO_SERVIDOR.md)). **Pagamento online em modo produção** (Mercado Pago, só pelo
  Checkout Pro). A prontidão (`pnpm ops:readiness`) em 07/12 acusa BLOCKED só em dois itens conhecidos: prova de restauração do backup
  (R-04) e alertas (R-23).
- Banco: **65 migrations**; a última da `main` é `20261220100000_partners`. Migration nova usa timestamp posterior a ela **e** a
  todo PR aberto ([`START_HERE.md`](START_HERE.md) §10).
- **Quem instala no servidor** é o Arquiteto 35, só com a frase de autorização do dono ("autorizo instalar a versão <SHA>").

## 2. O que a loja tem (resumo — o detalhe vive nos documentos de cada assunto; índice em [`../README.md`](../README.md))
- **Loja:** home, catálogo/busca, página do produto (caixa de compra fixa e compacta, "Comprar agora", foto ampliada, avaliações,
  perguntas), carrinho, checkout, conta do cliente (com senha e código por e-mail), pós-compra (cancelar/devolver, inclusive sem
  conta), orçamento e manutenção guiada, Projetos (antes "Trabalhos"), políticas.
- **Painel:** produtos/ofertas/preços/promoções/cupons/custos, estoque e reservas, pedidos/expedição/pós-venda, atendimento,
  financeiro, analytics/insights/Centro de Atenção, importação (planilha e vendas do ML), usuários com 2FA, painel de impacto em toda
  ação sensível, auditoria.
- **Dinheiro e estoque:** cobrança e estorno com resultado desconhecido ficam reservados e conciliados (R-37/R-38); reserva de estoque
  expira (`reservationTtlMinutes`; com cobrança desconhecida, teto `reservationHoldMaxMinutes`); nota fiscal **emitida à mão** no
  lançamento (R-39; NF-e automática é pós-lançamento).
- **Integrações:** Mercado Pago, Melhor Envio (cotação), Resend (e-mail), Mercado Livre (leitura + aviso de venda), Google (feed do
  Merchant, medição de anúncios, login) — todas atrás de ports/adapters.
- **Desligado por padrão no código** (só liga por decisão do dono): retirada expressa por app, medição de anúncios, pedido de
  avaliação por e-mail, "Entrar com o Google"; a Infinity AI está estacionada por decisão do dono (PRs #15→#17→#19→#23, ninguém mexe).
  O estado real das chaves no servidor está no painel (Integrações/Status) e nas evidências de deploy.

## 3. Aberto agora (principais; a lista completa e a severidade estão em `RISK_REGISTER.md` / `BUG_TRIAGE.md`)
| Assunto | Situação | Onde está o detalhe |
|---|---|---|
| Backup fora do PC (R-04) | código pronto; falta a **prova de restauração** com o dono (BLOCKED na prontidão) | [`R-04_BACKUP_FORA_DO_PC.md`](../07-lancamento/R-04_BACKUP_FORA_DO_PC.md) |
| Alertas e monitor (R-23) | alertas completos no código; falta o dono autorizar `ALERTS_CONFIGURED_AT` depois do teste dos avisos | [`ALERTAS_SEGURANCA_EMAIL.md`](../05-seguranca/ALERTAS_SEGURANCA_EMAIL.md) |
| Fiscal (R-39, HIGH) | nota emitida à mão sob pedido, comprador CNPJ; a pergunta ao Sebrae/contador sobre o momento do estorno no arrependimento segue aberta | [`NF_EMITIDA_A_MAO.md`](../07-lancamento/NF_EMITIDA_A_MAO.md) |
| Link de parceiro (Arq 51, R-221; pedido do dono, 19 e 20/12) | **PR 1 (#250) na `main` (`fa17f73e`) e no ar desde 20/12/2026; PR 2 em revisão**: `/parceiro/<apelido>` e `?parceiro=` dão desconto automático pelo cupom próprio do parceiro (motor R11, um desconto por pedido: **vale o maior** entre ele e o cupom digitado — dono, 20/12), marca de origem no pedido, Painel › Parceiros (datas, %, dias do clique, posições, aviso por e-mail, resumo por período) e aviso de venda; a RGBTech vem pela migration `20261220100000_partners` (aditiva). **PR 2** (branch `claude/arq51-parceiro-pr2-editor-logo`, sem migration): o dono edita os textos de cada posição (com variáveis), a cor da faixa (contraste AA conferido no servidor), vê a prévia no celular e no computador e envia a logo do parceiro; mais C-2/C-3 da r250-c e o `docker pull` do CI com novas tentativas. **PR 3** (Arq 49, branch `claude/arq49-preco-parceria`, depende do #251, sem migration): para quem veio pelo link, o preço cheio aparece cortado com o valor da parceria e o selo Infinity + parceiro em início, catálogo, busca, produto, carrinho, checkout e pedido, com a mesma conta do motor; sem o link, no JSON-LD e no feed nada muda; logo limitada a 4.000 px; no computador, o botão do WhatsApp fica à esquerda na página do produto. Também muda o pedido mínimo (PR 2): o desconto do parceiro não conta, o cupom digitado conta (dono, 20/12). Entra com CI verde, revisão independente Opus e o "sim" do dono às telas | [`LINK_PARCEIRO.md`](../03-funcionalidades/LINK_PARCEIRO.md) · [`GUIA_LINK_PARCEIRO.md`](../03-funcionalidades/GUIA_LINK_PARCEIRO.md) |
| Foto do produto ao compartilhar o link (Arq 50; pedido do dono, 19/12) | no ar (seção 1); falta só o dono conferir um envio real no WhatsApp, com um link ainda não compartilhado | [`FOTO_NO_COMPARTILHAMENTO.md`](../03-funcionalidades/FOTO_NO_COMPARTILHAMENTO.md) |
| Projetos + vídeo que toca ao rolar (Arq 52; pedido do dono, 20 e 21/12) | **PR 1 em rascunho** (sem migration): nome "Projetos" no menu, lista com capa vertical, componente `ScrollVideo` (toca sozinho e sem som ao rolar; só capa + ▶ em economia de dados, reduzir movimento, 2G ou iPhone em baixa energia), `/projetos` → 308 para os endereços já indexados, cache de 1 dia só no arquivo de vídeo. PR 2 (vídeo no produto) e PR 3 (faixa no início) vêm depois | [`GUIA_VIDEO_AO_ROLAR.md`](../03-funcionalidades/GUIA_VIDEO_AO_ROLAR.md), [`TRABALHOS_E_MANUTENCAO.md`](../03-funcionalidades/TRABALHOS_E_MANUTENCAO.md) §13 |
| Google Merchant | Merchant Center em análise (em 19/11 houve reprovação por "Deturpação", tratada na transparência: telefone, compatibilidade, logo); medição de anúncios desligada até o dono colar a frase de privacidade e o `AW-…` | [`TRANSPARENCIA_MERCHANT.md`](../03-funcionalidades/TRANSPARENCIA_MERCHANT.md) · [`GUIA_ANUNCIOS_GOOGLE.md`](../03-funcionalidades/GUIA_ANUNCIOS_GOOGLE.md) |
| LGPD | política a publicar, `PRIVACY_RETENTION=on` e perguntas ao contador | [`NEXT_STEPS.md`](NEXT_STEPS.md) (seção LGPD) |
| Riscos de severidade MEDIUM/LOW | registrados, sem bloqueio de lançamento | [`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md) |
| Pós-lançamento | dividir os 4 `*.service.ts` com mais de 850 linhas (um por PR, revisão Opus), NF-e automática, integração de etiqueta | [`POS_LANCAMENTO.md`](../07-lancamento/POS_LANCAMENTO.md) · `coordenacao\PENDENCIAS_POS_LANCAMENTO.md` |

`LAUNCH_READINESS.md` ainda traz o veredito escrito em 24/10 ("NÃO PRONTO PARA PRODUÇÃO"); o estado real de hoje é o da seção 1. Quem
atualiza o veredito e a bateria final é a coordenação, com o dono.

## 4. Fila de PRs
Quem faz os merges é a coordenação, um PR de cada vez, pela trava do [`START_HERE.md`](START_HERE.md) §10 (CI verde no SHA exato, revisão
independente sem achado BLOQUEANTE ou ALTA, "sim" visual do dono registrado no PR quando há tela). **A lista viva é `gh pr list`**; esta
foto não guarda quantos PRs há abertos nem quais (isso envelhece em horas): consulte `gh pr list`. A fila antiga (outubro) está no
diário.

## 5. Decisões do dono que continuam valendo (as datadas, com as frases, estão no diário e em `lista-aprovacoes.md`)
- **Pagamento só pelo Checkout Pro** (sem fallback de cobrança direta); estorno só pelo painel do MP.
- **Segurança e dinheiro vêm antes de prazo**; segurança é um dos pilares (2FA do painel, reautenticação, plano de emergência, alertas).
- **Nota fiscal emitida à mão** no lançamento; NF-e automática depois (sem confirmação do Sebrae — decisão do dono).
- **Arrependimento (F=2):** o estorno sai quando o produto voltar; quem compra sem conta cancela, troca e devolve pelo site (lei).
- **Etiqueta de envio à mão** no lançamento; integração de transportadoras fica para depois.
- **Frete grátis com teto:** a loja paga até R$ 30,00 do frete a partir de R$ 150,00 (R-190).
- **Nome da loja: "Infinity LED"** (10/11/2026).
- **Aprovação visual:** toda mudança de tela precisa do "sim" do dono, por item, registrado no PR; mudança só de texto interno, teste ou
  documento não precisa.
- **Diretriz permanente:** todo chat novo mantém SEMPRE atualizados os documentos do projeto (`PROJECT_CONTEXT`, `CURRENT_STATE`,
  `RISK_REGISTER`, `RESERVAS`, guias, relatórios) e o graphify a cada implementação, teste, relatório, recurso novo, bug ou mudança relevante.

## 6. Como trabalhar (ambiente — o que NÃO está no repositório)
- `.env` / `.env.test` são locais e gitignored; o banco de teste termina em `_test`. Nenhuma credencial real foi usada em teste.
- **CI roda no GitHub** (`CI_RUNNER=ubuntu-24.04`, desde 06/12); os runners do PC estão parados. Como voltar ao runner do PC:
  [`CI_LOCAL.md`](CI_LOCAL.md). O PC do dono tem pouca memória: sessões evitam Docker, build de produção e E2E locais e rodam só os
  testes das áreas que mudaram (docs/config).
- **Mapa do código (graphify):** o mapa **válido da `main`** fica em `%USERPROFILE%\Downloads\infinity\graphify-main\graphify-out`
  (atualizado pela coordenação depois de cada merge). A pasta principal do projeto pode estar numa branch antiga: confira
  `git rev-parse origin/main` contra "Built from commit" do `GRAPH_REPORT.md` antes de confiar no mapa (ver `CLAUDE.md`).
- Regras de coordenação (IDs de risco, timestamp de migration, merge): [`START_HERE.md`](START_HERE.md) §10. Processo de mudança
  sensível: skills em `.agents/skills/`.
