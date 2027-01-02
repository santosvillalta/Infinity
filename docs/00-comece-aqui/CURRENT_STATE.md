# CURRENT STATE — foto de 22/12/2026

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
- **Produção = `5ac003c7`** (`5ac003c7309c1585922d7507d8bbe75392ba677c`; no ar desde 31/12/2026, 12h10; entraram #287, #288, #291 e #292 (marca em um lugar só), #290 (carrinho com a rede falhando), #293 (ficha do cliente) e o pacote #297 (frete grátis só na entrega mais barata, preço do envio no pedido e imagem do link com quatro fotos); **sem migration (72)**. Cópia do banco antes: `de-c0ee7f0-para-5ac003c-20261231-120458.dump`. Parada medida de fora: cerca de 10 s. **Não conferido:** painel por dentro (ficha, preço do envio, escolha do frete) e a imagem nova no WhatsApp de verdade. Evidência: `coordenacao/evidencias/deploy-5ac003c7.md`.
  Antes dela, a `c0ee7f00` (`c0ee7f00b56975c2b553f5127d8c37cec1e516c2`; no ar desde 30/12/2026, 16h17; entraram #279 e #280 (avisos de pagamento pela fila, com o aviso que já saiu não saindo de novo), #286 (acertos da revisão: alerta por aviso, varredura que segue após erro de um pedido, limites de tempo), #284 e #285 (marca em um lugar só: fonte única, catraca e conta do cliente), e o pacote de integração #289 (que, pela evidência do deploy, leva #278, #281, #282 e #283); **72 migrations** — nova: `20261230120000_products_delete_permission` (só dados: liga `products.delete` ao papel `admin`; 0 produtos excluídos). Cópia do banco antes: `de-003b6bb-para-c0ee7f0-20261230-161031.dump`. Parada medida de fora: cerca de 10 a 15 s. Conferido no servidor 12 min depois: 4 contêineres de pé, worker 0 erro, fila de avisos com 35 linhas, todas enviadas e iguais antes e depois, nenhum aviso antigo reenviado; 23 de 23 preços iguais. **Não conferido:** aviso de pedido pago de verdade (sai na próxima venda), botão Excluir e telas de erro no painel (dono). Evidência: `coordenacao/evidencias/deploy-c0ee7f00.md`.
  Antes dela, a `003b6bbe` (`003b6bbef391e45d92975b4d0a842613c95b46e3`; no ar desde 30/12/2026, 01h28; entraram #272 logo da abertura, #273 peso do frete num lugar só, #274 limite de alterações no carrinho, #275 copiar dados do envio, #276 telas de erro e #277 carrinho por link; **71 migrations** — nova: `20261229120000_shared_carts`, com `.down.sql` em `docs/rollback`; a ordem da volta está em [`R-232_CARRINHO_POR_LINK.md`](../03-funcionalidades/R-232_CARRINHO_POR_LINK.md)).
  Antes dela, a `1960d2ff` (`1960d2ff46d0d771736d97fb1c40c70113b1f0df`; no ar desde 29/12/2026, 11h21; entraram #267 [só as travas internas de excluir produto; **sem botão Excluir**], #269, #270 e #271; **70 migrations** — nova: `20261228150000_cart_last_order`). Antes dela, a `46c4e12b` (`46c4e12ba67b0673d3e555f912b5ca3784a61b58`; 28/12, 18h22; #265 aba "Arquivados", #266 tela "Guias" e #268 conferências do carrinho e da compra na própria transação; 69 migrations). A migration nova tem `.down.sql` em `docs/rollback` (`20261228150000_cart_last_order.down.sql`).
  Antes dela, a `faf59139` (`faf59139ea5742f2a7bb11a7687c5daef6b4f58f`; 27/12, 07h41; #261 guias, #262 Projetos, #263 importar vendas do ML e
  #264 Manutenção no celular; **2 migrations**). **Rollback para `603da42a` (com banco):** cópia do banco → exportar os guias e anotar as
  importações com custo estimado → parar `app`, `worker` e `backup` → rodar os DOIS `.down.sql` de `docs/rollback`, **primeiro
  `20261227120000_ml_import_cost_estimated`, depois `20261222140000_guides`** → `infinity-atualizar 603da42a`.
  Antes dela, a `603da42a` (22/12, 23h08; #258 a #260, sem banco) e a `dbb926e2` (15h58; #257 vídeo na página do produto e #256 tela Clientes, parte A) trouxe **duas migrations**.
  **Rollback para `8e217b88` (com banco):** cópia do banco → parar `app`, `worker` e `backup` → rodar os DOIS `.down.sql` de `docs/rollback`,
  **primeiro `20261222130000_customers_overview_permission`, depois `20261222120000_product_videos`** → `infinity-atualizar 8e217b88` (o comando
  recusa voltar enquanto o banco tiver migration que o commit antigo não conhece). O segundo apaga o cadastro dos vídeos de produto: se o
  dono já tiver enviado algum, **parar e perguntar a ele antes**. Voltar mais que isso: `cde5f618` e `fa17f73e` não pedem banco além desses dois;
  antes do link de parceiro (`9fff0877`) exige também o `down.sql` dele ([`LINK_PARCEIRO.md`](../03-funcionalidades/LINK_PARCEIRO.md) §8).
- Loja pública em `infinityled.com.br` (Hostinger VPS atrás do Cloudflare "Full (strict)"; roteiro e riscos em
  [`IMPLANTACAO_SERVIDOR.md`](../07-lancamento/IMPLANTACAO_SERVIDOR.md)). **Pagamento online em modo produção** (Mercado Pago, só pelo
  Checkout Pro). A prontidão (`pnpm ops:readiness`) em 07/12 acusa BLOCKED só em dois itens conhecidos: prova de restauração do backup
  (R-04) e alertas (R-23).
- Banco: **72 migrations**; a última da `main` é `20261230120000_products_delete_permission` (só dados; instalada em `c0ee7f00`). Migration nova usa timestamp posterior a ela **e** a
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
| Link de parceiro (R-221; pedidos do dono, 19 a 21/12) | **No ar (`cde5f618`)**: desconto automático pelo link (vale o maior entre ele e o cupom digitado), painel de parceiros com textos, cor e logo, e o preço cortado com o selo em todas as telas de quem veio pelo link. A RGBTech está com a logo. **No ar (`8e217b88`, #253)** (Arq 49, sem migration): prévia ao vivo no editor do parceiro (faixa, cartões, produto e carrinho; celular e computador; claro e escuro; logo antes do envio). Só painel: não muda preço, desconto nem a loja. | [`LINK_PARCEIRO.md`](../03-funcionalidades/LINK_PARCEIRO.md) · [`GUIA_LINK_PARCEIRO.md`](../03-funcionalidades/GUIA_LINK_PARCEIRO.md) |
| Foto do produto ao compartilhar o link (Arq 50; pedido do dono, 19/12) | no ar (seção 1); falta só o dono conferir um envio real no WhatsApp, com um link ainda não compartilhado | [`FOTO_NO_COMPARTILHAMENTO.md`](../03-funcionalidades/FOTO_NO_COMPARTILHAMENTO.md) |
| Projetos + vídeo que toca ao rolar (Arq 52; pedido do dono, 20 e 21/12) | **PR 1 no ar (`8e217b88`, #255)** (sem migration): nome "Projetos" no menu, lista com capa vertical, componente `ScrollVideo` (toca sozinho e sem som ao rolar; só capa + ▶ em economia de dados, reduzir movimento, 2G ou iPhone em baixa energia), `/projetos` → 308 para os endereços já indexados, cache de 1 dia só no arquivo de vídeo. PR 2 (vídeo no produto) na linha seguinte; PR 3 (faixa no início) vem depois | [`GUIA_VIDEO_AO_ROLAR.md`](../03-funcionalidades/GUIA_VIDEO_AO_ROLAR.md), [`TRABALHOS_E_MANUTENCAO.md`](../03-funcionalidades/TRABALHOS_E_MANUTENCAO.md) §13 |
| Vídeo na página do produto (Arq 52, PR 2; pedido do dono, 22/12) | **No ar (`dbb926e2`, #257), COM migration** `20261222120000_product_videos` (tabela nova, só aditiva; rollback em `docs/rollback`): o dono sobe até 3 vídeos por produto (aba Fotos → Vídeos); na loja entram na galeria **depois das fotos** e tocam pelas regras do `ScrollVideo`. Feed, JSON-LD, preço e OG idênticos (teste byte a byte) | [`VIDEO_NO_PRODUTO.md`](../03-funcionalidades/VIDEO_NO_PRODUTO.md) |
| Tela Clientes do painel (R-223, Arq 53; pedido do dono, 21/12) | **PR A no ar (`dbb926e2`, #256)** (migration de dados `20261222130000_customers_overview_permission`; quem já estava logado precisa sair e entrar de novo para ver o menu): números, gráficos e lista com busca, filtros, ordenação e páginas no banco, só a Administração (permissão própria `customers.overview`), abertura registrada no histórico. **Ficha do cliente (PR B, Arq 56; pedido do dono, 30/12): no ar (`5ac003c7`, #293)**, sem migration (§9 do documento). Falta o dono conferir no painel. Etiquetas/anotações/planilha (PR C) depois | [`R-223_TELA_CLIENTES.md`](../05-seguranca/R-223_TELA_CLIENTES.md) |
| Painel: a página subia sozinha ao salvar (Arq 54; pedido do dono, 22/12) | **No ar (`603da42a`, #259)**, sem migration: uma solução só (`KeepScroll`) para todas as telas; erro e troca de tela continuam indo ao topo | [`PAINEL_ROLAGEM.md`](../03-funcionalidades/PAINEL_ROLAGEM.md) |
| Painel: menu mais curto (Arq 54 e 55; pedido e "sim" do dono, 22/12) | **No ar (`603da42a`, #260)**, sem migration: 34 itens em 8 grupos viraram 11 linhas com abas no alto e busca "Ir para uma tela"; endereços, permissões e o que cada papel vê não mudaram. Falta o dono conferir dentro do painel | [`PAINEL_MENU.md`](../03-funcionalidades/PAINEL_MENU.md) |
| Guias para o Google, editáveis no painel (R-224, Arq 54 e 56; pedido do dono, 22/12) | **PR A no ar (`faf59139`, #261)** (base e páginas, **COM migration** `20261222140000_guides`, só tabelas novas): os 3 guias entram como rascunho, nada aparece na loja. **PR B (tela do painel) no ar (`46c4e12b`, #266)**, sem migration: *Páginas do site → Guias* (editor por blocos, prévia, Textos, publicar, tirar do ar), só Administrador e com código do aplicativo ao publicar; revisões r266 e r266b acertadas e fotos aprovadas pelo dono (27/12); Aberto: P1 a P7 sem resposta do dono | [`GUIAS.md`](../03-funcionalidades/GUIAS.md) |
| Projetos sem reparos e celular (R-225 e R-226, Arq 56; "sim" do dono ao desenho, 27/12) | **No ar (`faf59139`, #262)**, sem migration: reparo sai só de Projetos (continua no início e em Manutenção); no celular, botões "Comprar peças" e "Consertar painel" e ficha de Manutenção em 2º; Projetos com cartões menores, 8 por vez, e vídeo só na página do projeto. O link do início passou a dizer "Ver todos os projetos" (R-228, #264) | [`TRABALHOS_E_MANUTENCAO.md`](../03-funcionalidades/TRABALHOS_E_MANUTENCAO.md) §14 |
| Importar vendas do Mercado Livre pelo Excel (R-229, Arq 56; pedido do dono, 27/12) | **No ar (`faf59139`, #263), COM migration** `20261227120000_ml_import_cost_estimated` (uma coluna, só aditiva): relatório `.xlsx` direto, ligar código ao produto e à opção de venda na prévia, custo de hoje marcado "estimado", pacote × pedido sem duplicar. r263 (não aprovou a 1ª versão) corrigida e revista antes do merge; falta o dono conferir no painel. Nenhuma venda real importada; perguntar ao dono se o item `CI ICND2153AP` do ML é vendido por unidade | [`IMPORTAR_VENDAS_ML.md`](../03-funcionalidades/IMPORTAR_VENDAS_ML.md) |
| Manutenção mais curta no celular (R-228, Arq 43; "sim" do dono ao desenho, 27/12) | **No ar (`faf59139`, #264)**, sem migration: mesma ordem no celular e no computador (abertura, Antes e depois, sintomas, formulário, Como funciona, Duas formas, Pacotes, O que a gente conserta, Para qualquer negócio, Guias, Perguntas); no celular os blocos de leitura são `<details>` fechados, no computador tudo aberto; "Antes e depois" com o cartão pequeno (4 no celular, 8 no computador, "Ver mais consertos"); texto, âncoras, formulário e JSON-LD iguais. Soma da revisão r262: menu marca "Manutenção" na página do reparo e foco no 1º cartão novo do "Ver mais". | [`MANUTENCAO_CELULAR.md`](../03-funcionalidades/MANUTENCAO_CELULAR.md) |
| Produtos: arquivados e excluir (R-227, Arq 56; "sim" do dono, 27/12) | Aba "Arquivados (N)" **no ar (`46c4e12b`, #265)**. **Excluir:** dono aprovou a opção C (marca, o código não é reusado); **B1, a trava** contra escrita em produto excluído, **na `main` (`09d330d7`, #267)**, sem botão, sem migration, sem mudança visível; os dois complementos da revisão vão no PR do R-231; **B2** (botão "Excluir", só Administrador, **com migration de dados** `20261230120000_products_delete_permission`) **no ar (`c0ee7f00`, #283)**, 0 produtos excluídos; falta o dono conferir o botão e o texto guardado no painel | [`PRODUTOS_ARQUIVADOS.md`](../03-funcionalidades/PRODUTOS_ARQUIVADOS.md) |
| Cliques seguidos no + do carrinho (R-243, Arq 56; tarefa aprovada pelo dono, 30/12) | **No ar (`c0ee7f00`, #282)**, sem migration: o número muda na hora, a loja grava uma vez e o checkout espera; ajuste ao estoque de várias linhas conta uma alteração. Conferido em produção (PC e celular, visitante): 4 toques seguidos no +, 1 só envio, valor certo | [`R-243_CLIQUES_NO_CARRINHO.md`](../03-funcionalidades/R-243_CLIQUES_NO_CARRINHO.md) **Acertos (B1/O1 da r308, sem internet fica só o aviso, barra cinza do topo) na branch `claude/arq56-acertos-31-12`, falta revisão e instalar.** |
| Carrinho e compra: conferência na mesma transação (R-230, Arq 56; coordenação, 28/12) | **No ar (`46c4e12b`, #268)**, sem migration e sem mudança de tela, preço ou regra | [`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md) (R-230) |
| Espera máxima por conexão com o banco (R-230b, Arq 56; coordenação, 28/12) | **Na `main` (`15f56634`, #270)**, sem migration: desiste em 8 s; `/api/health` responde em até 3 s | [`evidence/r230b`](../evidence/r230b/README.md) |
| Um envio do carrinho vira um pedido (R-231, Arq 56; coordenação, 29/12) | **Na `main` (`21394a9f`, #271). COM migration** `20261228150000_cart_last_order` (uma coluna nula). Sem tela nem texto novo. No mesmo PR: kit com peça excluída não vira pedido e os testes de quantidade do R-227 | [`R-231_CARRINHO_ENVIADO_DUAS_VEZES.md`](../03-funcionalidades/R-231_CARRINHO_ENVIADO_DUAS_VEZES.md) |
| Preço do envio no Melhor Envio, no pedido (R-237 P3, Arq 56; dono aprovou o desenho em 30/12) | **No ar (`5ac003c7`, #295 pelo #297)**, sem migration, só consulta (nada comprado nem gravado). Falta o dono conferir no painel; remetente e compra da etiqueta vêm depois | [`PRECO_DO_ENVIO_NO_PEDIDO.md`](../03-funcionalidades/PRECO_DO_ENVIO_NO_PEDIDO.md) |
| Limite de alterações no carrinho (R-236) e texto do item que saiu (R-238 parte 1), Arq 56; textos com "sim" do dono, 28/12 | **No ar (`003b6bbe`, #274)**, sem migration; telas com "sim" do dono (29/12) | [`R-236_LIMITE_CARRINHO.md`](../03-funcionalidades/R-236_LIMITE_CARRINHO.md) |
| Carrinho montado pela loja e enviado por link (R-232, Arq 56; desenho, telas, imagem e textos com "sim" do dono, 28 e 29/12) | **No ar (`003b6bbe`, #277)**. **COM migration** `20261229120000_shared_carts` (três tabelas e a permissão `shared_carts.write`). Telas e imagens com "sim" do dono (29/12, relatado pela coordenação); R-245 corrigido antes do merge; a prévia no WhatsApp só se confere instalada | [`R-232_CARRINHO_POR_LINK.md`](../03-funcionalidades/R-232_CARRINHO_POR_LINK.md) **Imagem da prévia com as fotos dos produtos (dono, 30/12): no ar (`5ac003c7`, #296 pelo #297).** Link sem foto passa a usar a imagem fixa da marca: branch `claude/arq56-acertos-31-12`, falta PR e revisão. |
| Complementos da compra (R-242 e R-238 parte 2, Arq 56; tarefas aprovadas pelo dono, 30/12) | **No ar (`c0ee7f00`, #281)**, sem migration. Falta o dono conferir as frases novas do painel | [`R-242_COMPLEMENTOS_DA_COMPRA.md`](../03-funcionalidades/R-242_COMPLEMENTOS_DA_COMPRA.md) |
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
- **Frete grátis com teto:** a loja paga até R$ 30,00 do frete a partir de R$ 150,00 (R-190). Onde a loja ajuda é uma escolha do dono no painel (Frete › Frete grátis): "Em todas as entregas" (o jeito de sempre; vale enquanto nada for escolhido) ou "Pela entrega mais barata" (aprovada em 31/12: a mesma ajuda sai de todas as entregas e só a mais barata fica grátis) — [`FRETE_GRATIS_MAIS_BARATA.md`](../03-funcionalidades/FRETE_GRATIS_MAIS_BARATA.md).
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
