# DIÁRIO do CURRENT_STATE.md (até 07/12/2026)

> [Índice da documentação](../README.md) › **Histórico**

> **Isto é um registro histórico — não é a fonte de verdade de hoje.** Até 07/12/2026 o `CURRENT_STATE.md` foi crescendo como
> diário (uma linha por PR, uma tabela "CONCLUÍDO" enorme, fila de PRs de outubro). Em 08/12/2026 (Arquiteto 47, faxina de
> documentos) ele foi reescrito como uma **foto de hoje curta**
> ([`../00-comece-aqui/CURRENT_STATE.md`](../00-comece-aqui/CURRENT_STATE.md)) e o texto completo de antes veio para cá, **sem perder
> nenhuma linha** (as linhas abaixo são as originais; só mudou o destino de links relativos, porque o arquivo trocou de pasta).
> Datas, SHAs, "fila de PRs" e "pendentes" daqui são de quando foram escritos: **para hoje, vale a foto**.
> Regra nova: PR novo **atualiza a foto** (substitui) e o **histórico vai para o diário** (este arquivo).
>
> Texto original (começa na linha seguinte):

---

# CURRENT STATE — 24/10/2026

> [Índice da documentação](../README.md) › **Comece aqui**

> Estado REAL do repositório. Fonte de cada item: os documentos citados (não repetidos aqui).
> Atualize este arquivo ao fim de cada bloco; se divergir do código ou dos documentos oficiais, o código e os documentos
> oficiais (RISK_REGISTER, BUG_TRIAGE, LAUNCH_READINESS) vencem — e este arquivo deve ser corrigido.
> Este arquivo **não fixa** o SHA da `main`, o estado de cada PR aberto nem o próximo número de risco livre (envelhecem em horas):
> veja `git log origin/main`, a página de cada PR e o "próximo livre" em
> [`RESERVAS.md`](../06-riscos-e-bugs/RESERVAS.md) (o resumo dos riscos abertos sai de `pnpm risk:summary`).

## Referência
> SHA e CI de cada PR aberto ficam na página do PR (envelhecem rápido aqui); este arquivo guarda decisões, ordem e ações.
- **22/12/2026 — produção `dbb926e2`** (15h58 BRT; leva o #257 e o #256, com as migrations `20261222120000_product_videos` e `20261222130000_customers_overview_permission`; cópia do banco antes; rollback `8e217b88` com os dois `.down.sql`, o `130000` primeiro). Instalada pelo Arquiteto 35 com a autorização escrita do dono. Conferido de fora: feed idêntico byte a byte, preço no JSON-LD igual nos 20 produtos, `/admin/clientes` pede login, nenhum pedido criado. Ocorrência: na 1ª leitura, menos de 1 minuto depois do reinício, 3 páginas vieram sem preço no JSON-LD; 15 releituras certas; causa **não provada** (o código HTTP não foi guardado; gravar no próximo deploy).
- **22/12/2026 — produção `8e217b88`** (11h36 BRT; leva o #254, o #253 e o #255; sem migration; rollback `cde5f618`). Instalada pelo Arquiteto 35 com a autorização escrita do dono. No ar: correção dos formulários (R-222), prévia do parceiro no editor e Projetos com vídeo ao rolar.
- **21/12/2026 — prévia ao vivo no editor do parceiro (Arquiteto 49; pedido do dono: "eu gostaria de ter um preview de como ficaria cada cor assim que eu altero ela a mesma coisa para nome, logo e etc"):** branch `claude/arq49-previa-parceiro`, a partir de `cde5f618`. Sem migration e sem tocar no desconto. A prévia usa os componentes e a conta da loja, num quadro próprio com os estilos da página (celular e computador, claro e escuro), e mostra a logo escolhida antes do envio. A CSP não mudou. Detalhe em `LINK_PARCEIRO.md` §19.
- **21/12/2026 — produção `cde5f618`** (10h45 BRT; leva o #251 e o #252; sem migration; rollback `fa17f73e`). Instalada pelo Arquiteto 35 com a autorização escrita do dono. Conferido de fora: sem o link, feed idêntico e JSON-LD igual em 20 produtos; com o link, R$ 280,69 → R$ 252,62 no início, no produto e no carrinho; a logo da RGBTech carrega. Nenhum pedido criado no teste.
- **21/12/2026 — R-222, formulário que voltava ao valor inicial (Arquiteto 49; achado do Revisor Geral 2 na r253):** branch `claude/arq49-hotfix-formularios`, a partir de `cde5f618`. Depois de uma recusa, o reenvio do cupom mandava tipo e situação antigos (R$ 20 pausado → 20% ativo). `useKeepForm` aplicado em 10 componentes; a mensagem do cupom diz o que foi gravado; trava em teste e na skill `infinity-secure-change`. Sem migration.
- **21/12/2026 — link de parceiro, PR 3: preço cortado e selo no site inteiro (Arquiteto 49, R-221; pedido do dono: "um texto cortando o valor original e substituindo pelo valor com a parceria" e "o valor tem que estar condizente em todo o site"):** branch `claude/arq49-preco-parceria`, a partir do #251 (`9a3d3d10`). Sem migration e sem mudar o motor de cupom nem o valor cobrado. Conta única em `partner-price.ts`; carrinho, checkout e pedido repartem o desconto que o motor já deu. O carrinho e o parceiro da visita são lidos uma vez por renderização (`current-partner.ts`). Da revisão r251: L-1 (logo até 4.000 px), L-2 (foco visível na faixa), N-1 e N-3. Botão do WhatsApp à esquerda na página do produto (tablet e computador). Detalhe: `LINK_PARCEIRO.md` §17 e §18.
- **20/12/2026 — link de parceiro, PR 2 de 2: textos, cor, prévia e logo (Arquiteto 51, R-221; pedido do dono: editar "o que vai estar escrito, cor" no painel e "coloca a logo da empresa"):** branch `claude/arq51-parceiro-pr2-editor-logo`, a partir do #250 (`ec0283e9`). Sem migration: tudo em `partners.display`. Textos por posição com variáveis e limite (HTML recusado), cor da faixa com contraste mínimo 4,5:1 (recusada no servidor), prévia ao vivo com o MESMO componente da loja (a faixa passou a responder à própria largura, não à da janela), logo do parceiro pela rota de foto do painel (PNG/JPEG/WebP, 2 MB, sem SVG), numa plaquinha escura ou clara, só para quem veio pelo link; feed, JSON-LD e metadados iguais. Da r250-c: C-2 (carrinho sem valor não diz que os descontos são iguais) e C-3 (parceiro que aparece depois da revisão recusa o pedido). CI: `docker pull` do Postgres com 5 tentativas e Docker Hub como segunda fonte (caiu 3 vezes em `toomanyrequests` hoje). C-1 (dono, "2 sim", 20/12): o desconto automático do parceiro não conta para o pedido mínimo e o cupom digitado continua contando, com uma conta só no carrinho, na revisão e no pedido (`order-minimum.ts`). Rollback do PR 1 corrigido no §8 (o `infinity-atualizar` recusa voltar o código com a migration no banco: parar a loja, `down.sql`, só então o commit antigo; achado do Arq 35). PR 1 (#250) entrou na `main` (`fa17f73e`) e está no ar desde 20/12, 18h04 BRT. [`LINK_PARCEIRO.md`](../03-funcionalidades/LINK_PARCEIRO.md) §14.
- **20/12/2026 — produção `fa17f73e`** (18h04 BRT; leva o #250, com a migration `20261220100000_partners`). Instalada pelo Arquiteto 35 com a autorização escrita do dono. Conferido de fora: link, faixa, desconto no carrinho, preço cheio no JSON-LD e no feed; nenhum pedido criado no teste.
- **20/12/2026 — produção `9fff0877`** (14h46 BRT; leva o #249; sem migration; rollback `4f9baa8c`). Instalada pelo Arquiteto 35 com a autorização escrita do dono. O aquecimento gerou 81 de 81 fotos `og`, 0 falhas. Conferido de fora em 3 produtos: JPEG 1200×630, 59 a 152 KB, com `Content-Length`, e o validador opengraph.xyz mostra a foto. Falta conferir o envio real no WhatsApp e o Depurador do Facebook.
- **20/12/2026 — link de parceiro com desconto automático, PR 1 de 2 (Arquiteto 51, R-221; pedido do dono, 19/12: "a partir de um link que ela mande, um desconto seja aplicado [...] sem precisar aplicar cupom"; e 20/12: "deixa isso de alguma maneira modular"):** PR #250, branch `claude/arq51-parceiro-rgbtech-3cf986`, sobre `main` `9fff0877`. Revisão independente r250 (Opus): aprovado com ressalvas (2 médias, 11 baixas); corrigidas no mesmo PR M-1 (validade × data de fim), M-2 (frete grátis sem efeito não tira o desconto do parceiro), B-2, B-3, B-4, B-9, B-10 e B-11. **Decisão do dono, 20/12 ("sim às telas do 250 e sim ao maior desconto")**: entre o cupom digitado e o do parceiro vale o maior, em centavos economizados (frete grátis compara com o frete cotado; empate = parceiro; quem perde não gasta uso); junto, N-1 (frete cotado a R$ 0,00) e N-2 (destino do link até 1.500 caracteres) da conferência r250-b. Tabela `partners` + marca congelada no pedido (`partner_id`, `partner_name`, `partner_discount`), migration aditiva `20261220100000_partners` que já cria a RGBTech (10%, 7 dias); o desconto é o cupom PRÓPRIO do parceiro no motor R11 (`resolveOrderDiscount`: um por pedido, o maior); cookie `infinity_parceiro` assinado (só apelido + validade); Painel › Parceiros (grupo Vendas) com datas, %, dias, posições, aviso por e-mail e resumo por período; selo e filtro em Pedidos; aviso `owner_partner_sale` sem dado do cliente; linha do desconto nos e-mails do pedido; quadro do cookie na página de privacidade; o carrinho passa a usar a mesma conta do pedido mínimo (produtos − desconto). PR 2 (só apresentação): textos com variáveis, cor com contraste AA e prévia. Detalhe e rollback em `docs/03-funcionalidades/LINK_PARCEIRO.md`; guia do dono em `GUIA_LINK_PARCEIRO.md`.
- **19/12/2026 — foto do produto na prévia do WhatsApp (Arquiteto 50; pedido do dono: "na hora de compartilhar o link dos produtos em específico eu queria que a imagem do próprio produto ficasse, por exemplo compartilhar por whats"):** branch `claude/arq50-foto-compartilhar-*`. Diagnóstico da coordenação: o `og:image` do produto já era a foto, mas o PNG original (ex.: 1,87 MB) é pesado demais para a prévia. Agora `og:image`/`twitter:image` do produto = `/fotos/v1/og/products/<id>/<arquivo>` (JPEG 1200×630, foto inteira sobre branco, ≤ 300.000 bytes, `og:image:width/height/type`), pela mesma rota, fila e travas das fotos leves (`config/photo-variants.ts` → `share`; `src/modules/photo-variants/share-image.ts`). Medido com 3 fotos reais do site: 1.871.934 → 51.086 bytes, 1.757.505 → 52.835, 1.491.341 → 30.387 (todas 1200×630). JSON-LD, feed e sitemap seguem no original; `og-infinity.png` padrão tem 33 KB. Estado de produção corrigido na foto: `4f9baa8c` desde 08/12 21h39, rollback `93a9675d`. Ver `docs/03-funcionalidades/FOTO_NO_COMPARTILHAMENTO.md`.
- **08/12/2026 — produção `4f9baa8c`** (21h39 BRT; #246 + #247 + #248; rollback `93a9675d`). As linhas do Arq 48 (balão do WhatsApp) e do Arq 49 (cupom no checkout) saíram da tabela "Aberto agora" da foto: estão na `main` e no ar.
- **08/12/2026 — cupom também na tela de finalizar (Arquiteto 49; pedido do dono: "é super interessante que as pessoas consigam colocar o cupom ao finalizar a compra"):** branch `claude/arq49-cupom-checkout-29bbba` — o MESMO `CouponBox` do carrinho (mesmas actions `applyCouponAction`/`removeCouponAction`, mesmas frases, mesmo limite R-149) aparece no checkout: no resumo do pedido (coluna no computador; resumo recolhível no celular) e, no celular, no quadro Valores da revisão. Aplicar/remover apaga a revisão da tela e pede outra ao servidor (só vale a resposta mais recente); o "Finalizar" fica desligado com cupom pendente e a caixa fica desligada ao finalizar. Servidor: só leitura nova (`couponProblem` na revisão). Dinheiro: `placeOrder` continua recusando total diferente do revisado (`expected`) e o Mercado Pago recebe `order.totalCents`. "Remover" do carrinho virou botão (antes formulário) e o "aplicado" ganhou `role="status"`, foco e quebra de linha. Testes: `cupom-no-checkout.test.ts` (tela, falha antes), `tests/db/arq49-cupom-checkout.test.ts` (serviços reais: recusa da divergência, pausado entre revisão e pedido, corrida, valor da sessão do Checkout Pro simulado) e E2E `cupom-checkout.spec.ts` (cupom de TESTE `E2E-CHECKOUT10` no `prepare-db`). Sem migration, sem variável, sem risco novo. Doc: [`CUPOM_NO_CHECKOUT.md`](../03-funcionalidades/CUPOM_NO_CHECKOUT.md). Portfólio: `coordenacao\portfolio\2026-12-08-cupom-checkout`. Aguarda CI, revisão independente Opus e o "sim às telas" do dono.
- **08/12/2026 — balão do WhatsApp não abre na página do produto (Arquiteto 48; achado do Arq 35 em produção `93a9675d` e "sim" do dono):** branch `claude/arq48-balao-whatsapp-produto` — em notebook 1366×768 o balão "Vai comprar em quantidade? Fale com a gente e negocie." do botão flutuante (#242) cobria o "Adicionar ao carrinho" da caixa de compra fixa (#245). Agora, em `/p` e `/p/...`, o balão **nem é renderizado**, em qualquer tela (antes só no celular, por `max-lg:hidden`); o botão do WhatsApp continua e nas outras páginas nada muda. Uma regra só, `noteHiddenOn(path)` em `whatsapp-fab.tsx` (a `noteHiddenOnPhoneOn` e o `max-lg:hidden` saíram). Testes: unitário em `bulk-buy-notice.test.ts` (falhava antes: o balão saía em `/p/...`) e E2E novo `balao-whatsapp-produto.spec.ts` (1366×768, 1440×800, 390; catálogo/início como antes; catálogo → produto → voltar), com a fixture `scripts/e2e/whatsapp-number.ts` (número FICTÍCIO só durante o spec, valor anterior devolvido). Só interface: sem banco, preço, estoque, checkout, migration nem risco novo. Doc: [`COMPRA_EM_QUANTIDADE.md`](../03-funcionalidades/COMPRA_EM_QUANTIDADE.md) §6.2. Baixas da revisão do #246 no mesmo PR (só docs): link do R-39 para o diário e frase da fila de PRs que não envelhece. Portfólio: `coordenacao\portfolio\2026-12-08-balao-whatsapp`. Aguarda CI, revisão independente e o "sim às telas" do dono.
- **07/12/2026 — caixa de compra fixa sem corte (Arquiteto 46; defeito visto pelo dono no PCB-P29, computador, tema escuro; dono escolheu a opção B):** PR `claude/arq46-caixa-fixa-produto` — o topo da caixa de compra fixa nunca fica acima do cabeçalho: o título dentro da caixa tem no máximo 2 linhas (a partir do tablet; celular igual) e, se a caixa inteira não couber na tela, ela rola normal e, assim que os botões dela saem por cima, aparece a versão COMPACTA (sempre um par de botões na tela) (nome, preço, escolha, "Alterar" e os 2 botões) colada sob o cabeçalho; cabendo (1920×1080) nada muda. Só tela (mesmo formulário e mesmas ações; sem migration, sem risco novo). [`CAIXA_FIXA_PRODUTO.md`](../03-funcionalidades/CAIXA_FIXA_PRODUTO.md). Aguarda CI, revisão independente e o "sim" visual do dono.
- **07/12/2026 — produção e acertos pós-#243 (Arquiteto 46):** **produção = `06e5eabb` (07/12, 15:27 BRT; #242 aviso de compra em quantidade + #243 checkout no topo/frete/conta), sem migration; rollback = `65c4565d`**. PR `claude/arq46-acertos-pos-243` (nada muda na tela): B8 (pedido da Dora passa para `PIX-P39-OUT`, a receptora volta a ter folga) e B9 (`aria-live="polite"` sempre presente na área de frete do produto), ambos de `UX_FRETE_CHECKOUT_CONTA.md` §9; o padrão do runner do CI vira `ubuntu-24.04` (o `ubuntu-latest` = 26.04 quebra Playwright 1.51.1 e `pg_restore`; **desde 06/12 o CI roda no GitHub com `CI_RUNNER=ubuntu-24.04`**, runners do PC parados com `restart=no`, como voltar em [`CI_LOCAL.md`](../00-comece-aqui/CI_LOCAL.md) §0). Sem migration, sem risco novo. **Mergeado (#244, `df3ff4b6`, revisão r244 aprovada 0/0/0/3); as 3 BAIXAS da r244 entram no PR da caixa fixa:** `CI_LOCAL.md` sem `ubuntu-latest` e sem "repositório é privado" (hoje é PÚBLICO), aviso no "como voltar" (runner do PC com repo público roda PR de fork no PC do dono: só com repo privado ou aprovação manual de forks) e o ponto escapado no regex do `ci-workflow.test.ts`.
- **06/12/2026 — aviso de compra em quantidade (Arquiteto 44; pedido do dono: "mensagem destacada ... se desejar comprar uma quantidade grande pode entrar em contato para negociação"):** PR `claude/arq44-compra-quantidade` — balão ao lado do botão do WhatsApp (com X, lembrado só na visita), cartão no produto (com o nome do produto na mensagem) e no carrinho (coluna dos itens, fora do resumo), faixa no topo do rodapé; sem WhatsApp, leva ao orçamento. O texto só convida a negociar (sem desconto, preço, frete grátis nem quantidade mínima: Merchant em análise). Só interface (sem banco, preço, estoque, checkout nem risco novo). [`COMPRA_EM_QUANTIDADE.md`](../03-funcionalidades/COMPRA_EM_QUANTIDADE.md). Aguarda CI, revisão independente e o "sim às telas" do dono.
- **30/11/2026 — cartões de pixel/LED e módulo (Arquiteto 43b; "sim, troco LED, pixel e módulo no conserto"):** PR `claude/arq43b-cartoes-pixel-modulo` — "O que a gente conserta" volta a ter 5 cartões; ajusta um comentário e o nome de um teste (r240-b). Só texto; sem migration nem risco novo. [`SEO.md`](../03-funcionalidades/SEO.md) §15. Aguarda revisão, CI e o "sim" visual do dono.
- **07/12/2026 — frete que leva até a informação, checkout no topo e conta no iPhone (Arquiteto 45; 3 pedidos do dono de 06/12):** PR `claude/arq45-ux-frete-checkout-conta` — "Calcular frete" (produto e checkout) rola até as opções com foco ou até o 1º campo com problema (margem para cabeçalho/barra, movimento reduzido); o `/checkout` abre sempre no topo (`ScrollToTop`); as 13 páginas da conta fixam a trilha `minmax(0,1fr)` (o nome do último pedido esticava a página no celular). Só comportamento de tela: sem frete/preço/pedido/pagamento/banco, sem risco novo. [`UX_FRETE_CHECKOUT_CONTA.md`](../03-funcionalidades/UX_FRETE_CHECKOUT_CONTA.md). Aguarda CI (e2e em celular), revisão independente (área de checkout) e o "sim" do dono.
- **29/11/2026 — busca por manutenção (Arquiteto 43; "sim aos ajustes, pode escrever São Paulo" do dono):** PR `claude/arq43-seo-manutencao-48d665` — a `/manutencao` passa a dizer São Paulo, telão e o que é consertado; título/descrição novos; links com o nome do serviço no início, nos Trabalhos e nas categorias de insumos/kits. Só texto, `<head>`, JSON-LD de serviço e links (sem migration, sem risco novo; produto, feed e preços não mudam). **Com o dono:** colar no painel o texto do globo (Museu do Amanhã e Rock in Rio), pedir indexação no Search Console, completar o Perfil da Empresa; colar Sobre e Garantia com "na cidade de São Paulo" (conserto no local confirmado, só a capital); conferir o telefone no Perfil da Empresa e mandar o link fixo (sameAs em outro PR). [`SEO.md`](../03-funcionalidades/SEO.md) §15. Revisões r240 e r240-b aprovadas; **#240 no `main`** (`e0910da3`) com o "sim" visual do dono.

- **20/11/2026 — fotos leves (Arquiteto 42; "sim, pode otimizar as fotos" do dono):** PR `claude/arq42b-fotos-leves` — a loja exibe versões WebP reduzidas (320–1280 px, `srcset`) das fotos de produto por uma rota nova `GET /fotos/v1/<largura>/products/...` (gera na 1ª visita e guarda em `<UPLOAD_DIR>/_variantes`); no celular 390 o site no ar baixava 4,9 MB de imagem na 1ª tela da home, 25,2 MB no catálogo e 3,5 MB no produto, por PNG de 1,4–2,8 MB. Originais, `product_images.url`, feed do Google, JSON-LD, OG e sitemap NÃO mudam; upload NÃO muda; sem migration, sem risco novo; interruptor `photoVariants.enabled` em `config/photo-variants.ts`; `sharp` 0.35.4 virou dependência direta (mesma versão do lockfile). Rota pública que lê do disco: revisão forte (Opus). Runbook do Arq 35 e rollback em [`FOTOS_LEVES.md`](../03-funcionalidades/FOTOS_LEVES.md). Aguarda CI e revisão.
- **19/11/2026 — celular: a loja abre nos produtos (Arquiteto 42; pedido do dono: "no celular o foco tem que ser os produtos"):** PR `claude/arq42-celular-vitrine`, Checkpoint 1 (página inicial) — no celular a ordem é busca, fichas de categoria e 12 produtos com botão "Ver produto"; o 1º produto sobe de 2.122 px para ~381 px; a Retirada expressa desce para depois dos produtos; a arte animada do topo some no celular (`HERO_ART_ON_PHONE=false`). Computador igual (8 produtos). Só interface (sem migration, sem risco novo). [`HOME_CELULAR_VITRINE.md`](../03-funcionalidades/HOME_CELULAR_VITRINE.md). Aguarda CI, revisão independente e o "sim" visual do dono; faltam o Checkpoint 2 (catálogo `/c`) e o 3 (cabeçalho/WhatsApp/cookies, combinado com a coordenação).
- **19/11/2026 — transparência para o Merchant (Arquiteto 41; 17 produtos reprovados por "Deturpação"):** PR `claude/arq41-transparencia` — telefone por extenso/`tel:` (do número do painel) no rodapé e no Contato; sem seção "compatibilidade não cadastrada" (só o convite curto); logo com `aria-label` "Infinity LED". Sem migration. Alt da foto da gôndola e "NovaStar" ficam no painel (dados). [`TRANSPARENCIA_MERCHANT.md`](../03-funcionalidades/TRANSPARENCIA_MERCHANT.md). Aguarda CI, revisão e o "sim" visual do dono.
- **18/11/2026 — correções do painel de produtos (Arquiteto 41; auditoria dos anúncios, "pode arrumar tudo" do dono):** PR `claude/arq41-painel-correcoes` — Garantia/Prazo vazios gravam null (bug; o prazo volta ao padrão e a garantia mostra o texto padrão de `config/warranty.ts`, como o dono pediu), "Renomear" a opção de venda, `mpn` NovaStar no feed do Merchant. **Trocar o SKU NÃO foi feito**: o banco o declara imutável (trigger); proposta sem migration = "Criar produto parecido" (item 2 da fila), com migration só se o dono insistir (pede reserva de timestamp/R-xx). Sem migration, sem risco novo. [`PAINEL_CORRECOES_PRODUTO.md`](../03-funcionalidades/PAINEL_CORRECOES_PRODUTO.md). Aguarda CI, revisão independente e o "sim" visual do dono.
- **17/11/2026 — foto do produto ampliada em tela cheia (Arquiteto 41; pedido do dono: "O CLIENTE TEM QUE CONSEGUIR CLICAR NA IMAGEM E EXPANDIR"):** PR `claude/arq41-foto-ampliar-481a95` — clicar/tocar na foto principal abre a ampliação (`<dialog>` nativo, sem biblioteca): dica "Clique/Toque para ampliar" sempre visível, contador "2 de 5", setas, deslizar, zoom (lupa, duplo clique/toque, pinça), fecha por X, Esc, fora e Voltar do celular. Só interface (sem migration, sem risco novo); rollback = reverter o PR. [`FOTO_AMPLIAR_PRODUTO.md`](../03-funcionalidades/FOTO_AMPLIAR_PRODUTO.md). Aguarda CI, revisão independente e o "sim" visual do dono.
- **17/11/2026 — SEO da página de Manutenção (Arquiteto 41; "sim, pode aplicar" do dono):** PR `claude/arq41-seo-manutencao` — título "Manutenção e conserto de painel de LED com garantia | Infinity LED", descrição com conserto/telão de LED/sintomas, rótulo e JSON-LD com "assistência técnica", e `/manutencao/trabalhos` (antes 404) → 308 para `/trabalhos`. Só `<head>`/JSON-LD/redirect; sem migration nem risco novo. Dois desvios conscientes do texto proposto (verdade: "no serviço", "depois que o painel chega"; título de 66 caracteres, teto fixo): [`SEO.md`](../03-funcionalidades/SEO.md) §14. Aguarda CI e revisão independente.
- **17/11/2026 — medição das vendas dos anúncios do Google (Arquiteto 40, R-220; pedido do dono: "depois queria investir em anuncios" / "pode fazer a medição dos anúncios"):** PR `claude/arq40-medicao-ads-82f362` — faixa de cookies (Aceitar/Recusar iguais, nada pré-marcado, reversível em rodapé › Preferências de cookies), etiqueta do Google Ads com Consent Mode v2 (só carrega depois do aceite, só numa lista fechada de páginas — vitrine, produto, categoria, busca, carrinho e pedido —, com a página informada sem query e sem o id do pedido; nunca no checkout, onde também a CSP não tem o Google; o aceite libera só `ad_storage`/`ad_user_data`), evento de compra uma vez por pedido e só com pagamento aprovado (valor sem frete, BRL, `transaction_id` embaralhado, sem dado pessoal) e CSP só com os endereços do Google Ads na loja. **TUDO DESLIGADO por padrão:** o dono cola a frase de privacidade (`privacidade-cookies-anuncios.txt`) e depois o `AW-…` e o rótulo em Painel › Integrações (`GUIA_ANUNCIOS_GOOGLE.md`). Sem migration; só leitura do pedido. A revisão forte (Opus) do 8aacfe03 REPROVOU (2 ALTA, 3 MÉDIA, 8 BAIXA) e a rodada 2 corrigiu tudo no mesmo PR (`MEDICAO_ANUNCIOS_GOOGLE.md` §7): ligar/trocar o `AW-` agora pede o código do celular (desligar não), e o dono precisa conferir no Google Ads que "conversões otimizadas" e "dados fornecidos pelo usuário" estão DESLIGADAS (guia, Parte D). O dono já deu o "sim" visual da rodada 1; aguarda CI e a re-revisão do delta. `MEDICAO_ANUNCIOS_GOOGLE.md`.
- **12/11/2026 — Mercado Livre, Etapa 1 (Arquiteto 37, pedido do dono: "principalmente a integração com o mercado livre"):** PR
  E1-a "Conectar com o Mercado Livre" (OAuth + PKCE + `state` de uso único, conta esperada, trava da renovação, balde de taxa no
  banco; sai o "colar token"), migration aditiva `20261112100000_ml_oauth` com rollback ensaiado, R-158/R-159/R-161 corrigidos no
  código e R-171 registrado (leitura de anúncios, fecha no E1-b). Só leitura; tudo desligado; sem credencial o painel diz "não
  configurado". Depois do merge, o dono cria o app no DevCenter e cola a chave com `infinity-segredo` (guia
  [`MERCADO_LIVRE_INTEGRACAO.md`](../03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md) §13). **PR E1-b** (empilhado sobre o A): anúncios com variações e vendas do ML no painel, `worker-ml` próprio desligado por
  padrão, migration aditiva `20261112110000_ml_read_mirror` (rollback ensaiado), R-171 corrigido no código (§20). **PR C** (empilhado sobre o B): avisos do ML por webhook
  (rota que só valida e grava, `worker-ml` relê pela API; desligado por padrão; migration aditiva `20261112120000_ml_inbox`; R-160/R-174 — §21).
  **PR D** (sobre o C; pedido do dono de 12/11): e-mail "Nova venda no Mercado Livre" a cada venda paga, ligado por padrão (§22). Rerrevisão r231 aplicada: sai ~3 min depois com o carrinho completo, "desconhecido" quando falta preço, cancelamento por pedido e só se a venda foi avisada (R-219).
  Falta o E1-c do plano (registro automático no Financeiro, com a correção do R-163 antes).
- **06/11/2026 — pentest do 2FA do painel (Arquiteto 26, pedido do dono de 03/11):** 33 tentativas de intrusão ao Authenticator
  viraram teste de regressão (`tests/db/pentest-2fa.test.ts`), todas BARRADAS; nenhuma CRITICAL/HIGH/MEDIUM. Resíduos LOW R-204
  (guard do middleware não olha `mustEnrollMfa` — defesa em profundidade, sem vazamento) e R-205 (login revela se a conta tem 2FA a
  quem já tem a senha). Relatório: [`docs/05-seguranca/PENTEST_2FA_2026-11.md`](../05-seguranca/PENTEST_2FA_2026-11.md). PR próprio (só testes e docs), aguarda revisão Fable e CI pela coordenação.
- **24/10/2026 — o que entrou na `main` de 16 a 24/10** (PRs #62 a #106; cada um está na linha de "CONCLUÍDO" abaixo ou no `RISK_REGISTER.md`):
  e-mails com a identidade da loja, aviso de venda e alertas de segurança ao dono (#68, #64, #70, #97); "Falar com o cliente" partes 1 e 2
  (#62, #79); 2FA no painel, plano de emergência e nota fiscal à mão com declaração registrada pelo comando (#69, #72, #88, #98);
  Financeiro e Custos, pacote financeiro e kit com reserva das peças (#63, #77, #78); backup cifrado fora do PC (#81); CI em três
  partes paralelas (#84); Manual do dono (#75, #86, #92); LGPD: desenho, política, exportar, anonimizar, "Seus dados e privacidade" e
  limpeza por prazo (#89, #93, #94, #99, #103, #102); "Entrar com o Google" (#100, #101); roteiro e scripts de implantação no
  servidor e correção da imagem de produção (#104, #105).
- **24/10/2026 — produção:** existe um servidor de produção em **fase 0**: `infinityled.com.br` (Cloudflare "Full (strict)") em
  Hostinger VPS, **fechado ao público por senha de porta, sem indexação e com o pagamento online desligado** (primeira instalação em
  23/10/2026; passo a passo, riscos e o que falta ao dono em
  [`IMPLANTACAO_SERVIDOR.md`](../07-lancamento/IMPLANTACAO_SERVIDOR.md)). Não há cliente, pedido nem produto ativo lá. Veredito de
  lançamento: **continua NÃO PRONTO PARA PRODUÇÃO** ([`LAUNCH_READINESS.md`](../07-lancamento/LAUNCH_READINESS.md)).
- **16/10/2026 (manhã) — o que entrou na `main` nesse dia:** #67 (nota fiscal emitida à mão no lançamento: a trava `FISCAL` da
  prontidão aceita a declaração com data + responsável; R-39 CRITICAL → HIGH) e #61 (lembrete de pagamento: um e-mail ~10 min antes
  de a reserva vencer, só sem cobrança em andamento; o worker passa a abrir por nome exato de arquivo), além de skills de processo
  e de segurança. SHA atual e contagem de migrations: ver `git log origin/main` e `prisma/migrations/`. Antes: `2f7b49b` (#59,
  painel de impacto em toda ação sensível), `def5eab` (#60, erro do formulário à vista do botão), `f40dc78` (#58, "Entrar com o
  Google" para clientes, chave desligada por padrão).
- **11 a 15/10/2026: lote de segurança, acabamento e pedidos do dono** — integrados #31 a #58, um a um (ver "CONCLUÍDO"), cada
  um com a regra de merge do `START_HERE.md` §10 (CI verde no último commit, revisão independente sem BLOQUEANTE ou ALTA, "sim"
  visual do dono quando há tela). Cada "sim" do dono e a decisão de negócio ficaram em
  [`lista-aprovacoes.md`](coordenacao/lista-aprovacoes.md).
- **Veredito de lançamento em 16/10: continua NÃO PRONTO PARA PRODUÇÃO** ([`LAUNCH_READINESS.md`](../07-lancamento/LAUNCH_READINESS.md)):
  falta a homologação real do Mercado Pago (R-06), a configuração de produção (domínio com HTTPS, e-mail real, proxy) e o dono
  declarar a nota emitida à mão na prontidão (decisão de 15/10; a trava `FISCAL` já a aceita desde o #67). O que mudou desde 10/10 foi o código: os
  bloqueios de produção (R-83 a R-86) já estão na `main`.
- **Documentos de trabalho da coordenação** (diário de 11 a 16/10, aprovações do dono, handoffs da UI/UX e do Arquiteto,
  levantamento do painel de impacto) foram versionados, sem dado sensível, em
  [`08-historico/coordenacao/`](coordenacao/HANDOFF_COORDENACAO.md). São registro histórico; o estado vivo é este arquivo.
- **10/10/2026 (noite, ~20:40 UTC):** integrados #29 (UI/UX: 14 mudanças visuais da prévia; visual aprovado pelo dono;
  revisão independente APROVADO COM RESSALVAS — 1 MÉDIA e 9 BAIXAS para o PR de acabamento) e #30 (R-52: produção não
  sobe sem a política de IP).
- **10/10/2026 (fim da tarde, ~17:10 UTC): `main` = `a401ea6`** — #28 (documentação: riscos R-74–R-80 e B-10, `docs/`
  por categoria, índice e verificador de links). CI pós-merge verde (run 136). **Fila aprovada de 10/10 concluída.**
  **Revisão do sistema inteiro** nessa `main` (3 revisores, ~19:40–20:00 UTC): pagamento APROVADO COM RISCO RESIDUAL
  DOCUMENTADO; acesso e dados pessoais e prontidão BLOCKER DE PRODUÇÃO → R-83 a R-98 no `RISK_REGISTER`.
- 10/10/2026 (tarde, ~16:30 UTC): `main` = `13a6eee` — #25 (R-33/R-57: limites por IP da loja e do login do painel só
  pela origem confiável). Revisão independente: aprovado com risco residual documentado (R-52 reescrito; acompanhamento
  R-82). Sem migration (37).
- 10/10/2026 (tarde, ~15:45 UTC): `main` = `5defaf1`. Entraram #26 (R-72: o texto de quem pediu só aparece depois do
  envio do orçamento; `da25036`) e #27 (demonstração local no Docker; `5defaf1`). Migrations: **37** (nenhuma nova).
  **O #27 entrou antes do #25**, fora da ordem da fila aprovada (o #25 ainda aguardava a revisão independente). Conferido:
  os dois não conflitam nem dependem um do outro; a exceção foi informada ao dono.
- 10/10/2026 (tarde, 15h UTC): `main` = `3210e49`. Entraram:
  - o trilho do orçamento: #10 SEC-01, código no e-mail (`52038af`); #12 SEC-01B, consulta só pelo e-mail (`ec6b5df`); #13
    pedido guiado e correções da revisão, inclusive R-73, frete obrigatório para virar pedido (`0be6e18`). Migrations
    `20261020`–`20261022`, **37 no total**;
  - #24, acompanhamento do R-71: id de pedido conferido pelo tipo e teste estático de quem emite permissão (`3210e49`).
- 10/10/2026 (tarde): `main` = `2e85f6c` — PR #9 (Checkout Pro, a ÚNICA forma de pagamento; migrations
  `20261016`–`20261019`, 34 no total) sobre `afb71df`. R-71 corrigido (PR #21).
- 10/10/2026 (manhã): `main` = `afb71df` — PR #20 (estado, regras de coordenação, regra de segurança do dono;
  `a373155`) + PR #21 (R-71: permissão assinada no cookie de pedido; `afb71df`), sobre `103fa65`. Migrations na `main`:
  **30** (nenhuma nova). PRs abertos: ver § "Fila de PRs abertos".
- 10/10/2026 (madrugada): `main` = `103fa65` — `e8d483a` (merge do PR #8 — R-38, CI pós-merge verde run 38019711792)
  + PR #22 (Dockerfile de produção volta a montar) + PR #11 (skill de revisão visual). Migrations na `main`: 30 (a
  última é `20261015120000_r38_provider_status_confirmation`).
- 09/10/2026: `main` = `4026a89` (PR #16 backport do #418 via `patches/next@15.5.25.patch`; PR #18 `postgres:16` do
  ECR Public no CI; PR #14 `requireCurrentUser` nas páginas do painel). A branch `claude/affectionate-tesla-k1omga`
  (PR #8, R-38) incorporou essa `main` por merge commit; migrations: 30 (nenhuma nova na `main`). PR #8 integrado depois (`e8d483a`).
- 01/10/2026: `main` = `66800c9` (PR #6 skills do Codex, PR #7 Graphify no CLAUDE.md — só documentação). Trabalho em curso:
  branch `claude/affectionate-tesla-k1omga` (R-38 + 6 revisões do Codex; migrations novas 20261010–20261015: 30 no total).
- Antes de 01/10/2026: `main` = `3f41054` (merge do PR #4 — R-37). Antes: `9055194` (PR #3), `a1992f7` (PR #2), `e85dfe9` (PR #1).
- Na época do `3f41054`: migrations 24 (a última era `20261009120000_payment_exception_guards`). CI pós-merge do `main` verde (run 36648354392): Vitest 95
  arquivos / 1074 testes, build, E2E `main` 103 + 3 pulados por desenho, `endereco` 6/6.
- Histórico abaixo (PR #2):
- CI real verde no conteúdo do `main` (run 36517492741, commit `cf3bc21`, `ubuntu-latest`): migrations 21/21, typecheck,
  lint (0 erros; 1 aviso conhecido — R-32), Vitest 91 arquivos / 988 testes, build, E2E `main` 98 passados + 3 pulados por
  desenho, E2E `endereco` 6/6, nenhuma integração externa real, 0 `ECONNRESET`, 0 #418.
- Veredito de lançamento: **NÃO PRONTO PARA PRODUÇÃO** ([`LAUNCH_READINESS.md`](../07-lancamento/LAUNCH_READINESS.md)): nota fiscal
  emitida à mão ainda sem a declaração (gate `G-FISCAL`, R-39 — decisão do dono de 15/10/2026, sem confirmação do Sebrae; NF-e
  automática é pós-lançamento) + `pnpm ops:readiness` BLOCKED (configuração de produção e `PAYMENT_HOMOLOGATION`).

## CONCLUÍDO
| Bloco | O que entregou | Onde |
|---|---|---|
| Etapas 1–26 e 26A | loja, checkout, pagamento (código), pedidos, frete, painel, analytics, pós-venda, logística, atendimento | `PROJECT_CONTEXT.md` §11*, HANDOFFs |
| 26B — auditoria | risk register, triagem de bugs, launch readiness, plano de segurança e de rollout | `RISK_REGISTER.md`, `BUG_TRIAGE.md`, `LAUNCH_READINESS.md` |
| 26C.1 — IP confiável no login do admin (R-01) | política explícita `CLIENT_IP_SOURCE`; limite por conta sempre ativo. **Mitigado no código; depende de configurar o proxy em produção** | `HANDOFF_26C.md` §26C.1 |
| 26C.2 — CI autocontido (R-05 RESOLVIDO) | E2E sem preparo manual, suítes `main`/`endereco`, workflow endurecido, artefatos na falha; prova real no GitHub Actions | `HANDOFF_26C.md` §26C.2 |
| 26C.3 — estorno ambíguo + timeout + conciliação (R-03 resolvido na arquitetura; R-12 resolvido para o MP) | estado `unknown` reserva o teto; timeout e classificação de falhas no MP; conciliação só-consulta (botão, job, webhook); fixture de analytics determinística | `HANDOFF_26C.md` §26C.3 |
| CI real verde | PR #1 e PR #2 mergeados com CI verde no último commit | GitHub Actions |
| R-37 — cobrança com resultado ambíguo | tentativa + conciliação + liquidação atômica + exceções de pagamento | PR #4 (`3f41054`) |
| R-38 — conciliação de estorno | identidade financeira, conclusão recuperável, legado; 6 revisões do Codex tratadas; migrations `20261010`–`20261015` | PR #8 (`e8d483a`, 10/10) — `HANDOFF_26C.md` §R-38 |
| #418 (R-21/B-04), B-08, CI | backport do React (PR #16), `requireCurrentUser` no painel (PR #14), `postgres:16` do ECR Public no CI (PR #18) | `main` `4026a89` |
| Pagamento só pelo Checkout Pro (decisão do dono) | sessão ≠ cobrança, conta/ambiente conferidos, estorno só no painel do MP (A-10), cobrança direta desligada no servidor | PR #9 (`2e85f6c`) — `CHECKOUT_PRO.md` |
| R-71 — cookie de pedido | permissão ASSINADA e com prazo; id conferido pelo tipo; teste estático de quem emite | PR #21 (`afb71df`), PR #24 (`3210e49`) — `R-71_ACESSO_PEDIDO.md` |
| R-72 (resíduo) — texto plantado | na consulta do cliente, o texto de quem pediu só aparece depois do envio do orçamento | PR #26 (`da25036`) — `R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md` |
| Demonstração local para o dono | loja, painel e tarefas automáticas no Docker com dados fictícios; Checkout Pro com contas de TESTE (R-81: a loja não distingue token de teste de token real) | PR #27 (`5defaf1`) — `RODAR_LOCAL.md` |
| R-33/R-57 — IP confiável nos limites | todo limite por IP da loja e o login do painel usam a mesma política (`CLIENT_IP_SOURCE`); header ausente ou recusado cai no balde `ip-indisponivel`, nunca sem limite. Sem política, nenhum limite por IP funciona (R-52; a prontidão bloqueia produção) | PR #25 (`13a6eee`) — `R-33_R-57_IP_CONFIAVEL.md` |
| Orçamento público (SEC-01/01B) | código no e-mail, consulta só pelo e-mail, pedido guiado, cota e teto de tentativas (R-72), conversão travada (A1), frete obrigatório para virar pedido (R-73) | PRs #10, #12, #13 — `SEC-01_ORCAMENTO_PUBLICO.md`, `SEC-01B_ORCAMENTOS_POR_EMAIL.md`, `ORCAMENTO_MANUTENCAO_UX.md` |
| Revisão do sistema: bloqueios de produção (R-83 – R-86), R-82, R-52 | a prontidão ganha `FISCAL`, `BACKUP_RESTORE`, `ALERTS` e `RUNTIME`; produção não sobe com segredo fraco nem sem política de IP, e a prontidão bloqueia a cobrança direta religada; Checkout Pro `homologation` só em `APP_ENV=homologation` | PRs #30, #32, #33 — `R-83_R-86_BLOQUEIOS_PRODUCAO.md` |
| R-88, R-99 — códigos e enumeração | teto de 10 erradas por e-mail e finalidade em 24 h e teto diário de códigos; cadastro e login não revelam se há conta ou compra; botão "Liberar códigos deste e-mail" no painel | PRs #34, #47, #50 — `R-88_TETO_TENTATIVAS_CODIGO.md`, `R-99_CADASTRO_LOGIN_SEM_ORACULO.md`, `R-88_BOTAO_LIBERAR_CODIGOS.md` |
| R-87, R-104 — pedido sem conta | o pedido feito sem login nunca altera a conta; quem comprou sem conta cancela, troca e devolve pelo site (lei); a conta nova não herda telefone nem CPF do visitante | PRs #38, #46 — `R-87_PEDIDO_SEM_CONTA.md`, `R-104_CONTA_NAO_HERDA_DADOS.md` |
| R-89, R-90 — cobrança em andamento | sem "Continuar no Mercado Pago" com cobrança em andamento (nada de pagar duas vezes); rótulos do painel para sessão vencida ou não confirmada (cancelar e refazer) | PRs #49, #36 — `R-89_SEM_SEGUNDA_COBRANCA.md`, `R-90_PEDIDO_SEM_SAIDA.md` |
| Orçamento e arrependimento (R-102, R-103, R-73(e)) | valores travados depois da aprovação do cliente; frete 0 mostra R$ 0,00; validade até o fim do dia de Brasília; só se envia orçamento com frete definido; desistir pelo site com o pedido a caminho (estorno quando o produto voltar, F=2) | PRs #43, #37, #48 — `R-102_ORCAMENTO_VALORES_APOS_ACEITE.md`, `R-73E_FRETE_ANTES_DO_ENVIO.md`, `R-103_DESISTENCIA_A_CAMINHO.md` |
| B-10 — aviso de orçamento | e-mail "orçamento pronto/atualizado" e botão "Avisar pelo WhatsApp" (C1: o painel mostra para qual e-mail vai e a mensagem leva o e-mail mascarado; resíduo R-111 aceito pelo dono) | PR #55 — `B-10_AVISO_ORCAMENTO_PRONTO.md` |
| Nota fiscal sob pedido (aviso) | texto no checkout, na página do pedido, no e-mail e em Atendimento (MEI vendendo a pessoa física) | PR #35 — `NOTA_FISCAL_SOB_PEDIDO.md` |
| Baixos (R-91 – R-98, R-101, R-109, R-112 – R-115) | textos do painel sobre dinheiro; cancelar com cobrança retida avisa; texto provisório não chega à loja (títulos, marcas, opções de venda) | PRs #44, #45, #51, #52, #53, #57 — `BAIXOS_*.md`, `R-101_TEXTOS_PAINEL.md`, `TEXTO_PROVISORIO_PUBLICACAO.md` |
| UI/UX | 14 mudanças da prévia (#29); recomendações (#41); fotos nos pedidos do painel e da conta e "próxima ação" no topo do pedido (#40, #54); atalhos de período (#56); datas no dia de Brasília (#42); erro do formulário à vista do botão (#60) | PRs #29, #40, #41, #42, #54, #56, #60 — `UIUX_*.md` |
| "Entrar com o Google" (clientes) | OIDC com PKCE, `state` e `nonce`; chave desligada por padrão; fecha o R-106(c); R-116 | PR #58 — `LOGIN_GOOGLE.md` |
| Painel de impacto (pedido do dono) | toda ação sensível do painel mostra, antes de confirmar, o que muda para o cliente, a operação e o dinheiro; registro único `ADMIN_ACTIONS`/`ACTION_IMPACT` com teste que cobre toda ação nova | PR #59 — `PAINEL_IMPACTO_ACOES.md` |
| Nota fiscal emitida à mão no lançamento (decisão do dono, 15/10) | a trava `FISCAL` da prontidão aceita a declaração (`FISCAL_MANUAL_INVOICE_DECLARED_AT` e `_BY`: data + responsável); R-39 CRITICAL → HIGH; a NF-e automática (Etapa 27) vira pós-lançamento | PR #67 — `NF_EMITIDA_A_MAO.md` |
| Lembrete de pagamento (decisão do dono, 12/10, opção "A") | um e-mail ~10 min antes de a reserva vencer, só sem cobrança em andamento; R-119 | PR #61 — `LEMBRETE_PAGAMENTO.md` |
| CI em runner próprio opcional | `CI_RUNNER`: o CI pode rodar no computador do dono (precisa do Docker aberto) | PR #39 — `CI_LOCAL.md` |
| E-mails da loja (decisão do dono, 15/10) | um layout só com a identidade da Infinity (#68); aviso de venda e de novo pedido de orçamento/manutenção para a loja (#64); alerta "atenção no dinheiro" diz qual pedido (#97) | PRs #68, #64, #97 — `EMAILS_IDENTIDADE_VISUAL.md`, `AVISO_DE_VENDA.md`, `ALERTA_DINHEIRO_QUAL_PEDIDO.md` |
| "Falar com o cliente" | conversa iniciada pela loja a partir do orçamento e do pedido (parte 1) e na solicitação de cancelamento e devolução (parte 2); e-mail sem o texto, acesso pelo código; R-120 | PRs #62, #79 — `FALAR_COM_O_CLIENTE.md` |
| Segurança do painel (pilar, 15/10) | 2FA obrigatório para o administrador, sessão com prazo, reautenticação nas ações críticas, aparelho novo (R-02, R-125, R-126); plano de emergência com comandos (derrubar todas as sessões, resumo da auditoria); alertas de segurança por e-mail ao dono (R-23 parcial, R-122 – R-124) | PRs #69, #72, #70 — `R-02_2FA_PAINEL.md`, `PLANO_DE_EMERGENCIA.md`, `ALERTAS_SEGURANCA_EMAIL.md` |
| Nota fiscal à mão endurecida | a declaração é registrada pelo comando `ops:fiscal-declare` e conferida pela prontidão; o dono recebe e-mail a cada declaração ou revogação | PRs #88, #98 — `NF_EMITIDA_A_MAO.md`, `ALERTA_NF_A_MAO_EMAIL.md` |
| Financeiro e Custos / pacote financeiro | visual novo com comparação de período e margem por produto (#63); frete cobrado na receita, cupom e estorno parcial descontados, lucro estimado (#77); orçamento com kit converte e reserva as peças (R-135, #78) | PRs #63, #77, #78 — `UIUX_FINANCEIRO_CUSTOS.md`, `PACOTE_FINANCEIRO.md`, `R-135_KIT_RESERVA_PECAS.md` |
| Painel: frete, menu e links | página de Frete na ordem das coisas (#71); menu em 8 grupos e estilo único de link (#76, #80, #85, #87); mesmas rotas e permissões | PRs #71, #76, #80, #85, #87 — `UIUX_FRETE_MAIS_FACIL.md`, `UIUX_MENU_E_LINKS.md` |
| R-04 — backup fora do PC | banco + arquivos, cifrado com a chave pública do dono, enviado para fora do servidor, com restauração provada; prontidão `BACKUP_RESTORE` e `BACKUP_OFFSITE`. Falta operação: destino, chave, 1º teste com o dono | PR #81 — `R-04_BACKUP_FORA_DO_PC.md` |
| CI em partes paralelas | `verify-static`, `verify-db` e `verify-e2e` rodam ao mesmo tempo (`verify` junta as três); dois runners no mesmo PC; `test.slow()` só no E2E pesado de usuários (V-54) | PRs #84, #106 — `CI_LOCAL.md` |
| Manual do dono | rascunho por tarefa, em linguagem simples, sem "em breve" | PRs #75, #86, #92 — `MANUAL_DO_DONO.md` |
| LGPD (R-08) | desenho (#89); política para publicar e canal Privacidade (#93); `ops:privacy-export` (L1, #94); `ops:privacy-anonymize` com lápide (L2, #99); "Seus dados e privacidade" em Minha conta: baixar, excluir com 7 dias, trocar e-mail (L3, #103); guarda e limpeza automática por prazo, registro dos pedidos, teto de 12 meses do backup (L4, #102); trava da política recusa `PREENCHER:` (#96) | PRs #89, #93, #94, #99, #103, #102, #96 — `R-08_LGPD_DIREITOS_DO_TITULAR.md`, `R-08_L4_GUARDA_E_REGISTRO.md`, `PRIVACIDADE_TEXTO_PARA_PUBLICAR.md` |
| "Entrar com o Google" — ligação | guia do dono para ligar a chave (#100); conta existente fora do Gmail só entra com código no e-mail (M-1, #101); chave segue desligada por padrão | PRs #100, #101 — `GUIA_ENTRAR_COM_O_GOOGLE.md`, `LOGIN_GOOGLE.md` |
| Deploy fase 0 | roteiro e scripts de implantação no VPS (fechado, sem indexação, pagamento desligado) (#104); imagem `tools` com openssl para o Prisma (R-141, #105) | PRs #104, #105 — `IMPLANTACAO_SERVIDOR.md`, `R-141_PRISMA_MOTOR_IMAGEM.md` |
| Processo e skills | skills de autor, coordenação, Windows e segurança (#65, #66); lições V-41 a V-53 (#95); `risk:summary` sem contagem à mão (#83); teste que barra caminho local do PC (#90) | PRs #65, #66, #95, #83, #90 — `.agents/skills/`, `RESERVAS.md` |
| Loja mais rápida (Arq. 29) | prévia de promoção "loja inteira" 117→22 e tela Custos 141→19 consultas (número fixo), mesmos valores; estoque da devolução em lote; loja renovada após planilha/importação de vendas; histórico do Estoque com nomes em português; teste r72 estável. Os itens de vitrine/preço/estoque dos cartões já estavam feitos (Arq. 13-b/c/d) | PR do Arq. 29 — `ARQ29_LOJA_MAIS_RAPIDA_LOTE.md` |

## ABERTO (principais — a lista completa e a severidade estão em `RISK_REGISTER.md` / `BUG_TRIAGE.md`)
| ID | Situação | Próximo passo |
|---|---|---|
| **Fiscal / NF-e** (R-39, HIGH) | **não existe emissão fiscal automática**. Decisão do dono (15/10): lançar com a **nota fiscal emitida à mão**, sob pedido do cliente e sempre para comprador CNPJ; a NF-e automática (Etapa 27) vira pós-lançamento. É decisão do dono, **sem confirmação do Sebrae**. A trava `FISCAL` da prontidão aceita a declaração (data + responsável) e o R-39 foi para HIGH (#67, integrado); o dono acompanha o limite do MEI | o dono declarar a decisão na prontidão antes de lançar ([`NF_EMITIDA_A_MAO.md`](../07-lancamento/NF_EMITIDA_A_MAO.md)); endurecer o formato da declaração (pendente da revisão do #67, PR próprio). A pergunta ao Sebrae sobre o momento do estorno no arrependimento segue aberta (vale F=2: estorno quando o produto voltar) |
| R-06 | Mercado Pago nunca homologado com credenciais reais (readiness `PAYMENT_HOMOLOGATION` BLOCKED); o Checkout Pro é a única forma de pagamento | o dono roda o teste local com contas de TESTE ([`RODAR_LOCAL.md`](../00-comece-aqui/RODAR_LOCAL.md)); a homologação real exige domínio público com HTTPS |
| R-37, R-40 | R-37 **corrigido no código e integrado** (pendente só o que depende de R-06, inclusive o tratamento de cobrança `unknown` permanente). R-40: a validade do pagamento é a reserva + 30 min e a reserva não é estendida → pagamento tardio possível (realoca ou abre exceção visível) | homologação (R-06, K2/H-04) |
| R-01 | código pronto; no servidor da fase 0 o proxy está configurado (`CLIENT_IP_SOURCE=x-real-ip`, origem só pelas faixas do Cloudflare). Falta, antes de abrir ao público, o *Authenticated Origin Pulls* com certificado da zona (`IMPLANTACAO_SERVIDOR.md` §10) | configuração de produção |
| R-02 | **código integrado** (#69, #72): 2FA obrigatório para o administrador, sessão no servidor com prazo, reautenticação nas ações críticas, aparelho novo, plano de emergência. Falta: ligar as duas etapas e trocar a senha inicial no servidor de produção (`IMPLANTACAO_SERVIDOR.md` §12 item 3) e o 2FA nas contas fora do site | dono, na fase 0 |
| R-23 | **completo no código, falta declarar**: alertas de segurança (#70, #97, #98) e de OPERAÇÃO por e-mail (#163: 5xx, checkout, webhook, `refund.*`, `email.failed`, jobs, backup, token do Melhor Envio; `ALERTAS_SEGURANCA_EMAIL.md` §9) no servidor desde 30/10; worker parado: batimento + `/api/health?worker=1` (RG-10/R-185, #186 — `ALERTAS_SEGURANCA_EMAIL.md` §10). Monitor externo (UptimeRobot) criado pelo dono (V-60). Falta o teste dos 3 avisos falsos (§9) e o dono autorizar `ALERTS_CONFIGURED_AT` | dono (teste + autorização); depois do #186, trocar o endereço do UptimeRobot para `/api/health?worker=1` (`IMPLANTACAO_SERVIDOR.md` §12 item 4); gate `G-OBSERVABILITY` |
| R-120 – R-142 | riscos já integrados: R-120 (#62), R-121 (#68), R-122 – R-124 (#70), R-125 – R-128 (2FA e plano de emergência), R-129 – R-133 (#63), R-134, R-135, R-136 – R-137 (R-04), R-138 (#99), R-139 (#102), R-140 (#103), R-141 (#105; a conferência do worker no deploy está no #107), R-142 (#104). Números novos só com reserva em `RESERVAS.md` (próximo livre ali) | RISK_REGISTER |
| R-04, R-07, R-08, R-09 | R-04: código pronto (#81), falta destino, chave e 1º teste de restauração com o dono. R-07: e-mail real (Resend, SPF/DKIM/DMARC) ainda por fazer. R-08: PR-L1 a PR-L4 integrados; falta publicar a política, ligar `PRIVACY_RETENTION=on` e as perguntas ao contador (ver `NEXT_STEPS.md`). R-09: dados legais da Empresa | [`NEXT_STEPS.md`](../00-comece-aqui/NEXT_STEPS.md) e [`PRODUCTION_ROLLOUT_PLAN.md`](../07-lancamento/PRODUCTION_ROLLOUT_PLAN.md) |
| R-83 – R-86 | **corrigidos no código** (#33): prontidão com `FISCAL`, `BACKUP_RESTORE`, `ALERTS` e `RUNTIME`; produção não sobe com segredo fraco, público ou trivial; cobrança direta religada fica BLOQUEADA na prontidão em produção. Resíduo do R-84 (mitigado): o `server.js` força `NODE_ENV=production`, então a tela Status não denuncia um arquivo de ambiente errado | configurar o destino dos alertas e o backup (itens `ALERTS` e `BACKUP_RESTORE` da prontidão) antes de produção |
| R-87, R-88, R-89, R-90, R-99 – R-104 | **implementados** (ver "CONCLUÍDO"); ficam só os resíduos aceitos pelo dono ou de baixa severidade: R-105 (resíduos do R-87), R-106 (do R-104), R-107, R-108, R-109, R-110 | RISK_REGISTER |
| R-111 – R-119 | R-111 (aviso de orçamento para e-mail digitado errado; mitigado, resíduo aceito pelo dono); R-112 – R-115 (baixos do #54); R-116 (login com o Google); R-117, R-118 (e-mails do estorno e avisos que não saem — painel de impacto); R-119 (lembrete que pode chegar depois do pagamento; o texto diz "se você já pagou, não pague de novo") | RISK_REGISTER |
| R-35 | actions do CI por tag, não por SHA | hardening |
| R-36 | traces do E2E contêm cookies/senhas FICTÍCIAS | revisar se o repositório abrir |
| #418 (R-21/B-04) | causa identificada; backport integrado à `main` (PR #16, `c44ec63`); risco do patch em R-41 | rever o patch ao atualizar o Next (R-41) |
| R-10, R-11, R-13 – R-20, R-22, R-24 – R-26, R-28 – R-32, R-34, R-74 – R-80, R-82, R-93 – R-95, R-97 | demais riscos MEDIUM/LOW registrados (o #32 já tratou os itens do acompanhamento do R-82) | ver RISK_REGISTER |

## Fila de PRs abertos (posição de 24/10/2026, noite)
Quem faz os merges é a coordenação, um PR de cada vez. Trava do merge: a autorização vigente do `START_HERE.md` §10 (fonte única; em
resumo: CI verde no SHA exato, revisão independente sem achado BLOQUEANTE ou ALTA aberto, "sim" visual do dono registrado no PR quando
houver mudança visual). **SHA, CI, correções pendentes e "sim" do dono ficam na página de cada PR**; esta tabela só diz o que é cada
um e envelhece em horas (a lista viva é `gh pr list` ou a aba de PRs do GitHub). O diário da coordenação até 16/10 está em
[`HANDOFF_COORDENACAO.md`](coordenacao/HANDOFF_COORDENACAO.md).

**Integrados nesta noite:** #107 (V-58: o `infinity-atualizar` confere o worker e a prontidão; fecha o R-141), #109 (auditoria de docs e
lições V-54 a V-62; o #108 entrou junto), #110 (modelo de PR, README e `SECURITY.md`), #112 (logo dos e-mails fora da senha de porta) e
#114 (SEO técnico: trava `SEARCH_INDEXING`, padrão `off`).

| PR | O que é |
|---|---|
| #111 | V-62: as listas do painel sumiam com AdBlock (`.ad-table` na EasyList); nomes trocados e teste |
| #113 | Painel: barras de rolagem no tom do tema e "Adicionar item" do orçamento sem sobreposição |
| #115 | Planilha de produtos: baixar, prévia, aplicar com código e desfazer (R-144; V-64) |
| #116 | só documentação: Cloudflare no `IMPLANTACAO_SERVIDOR.md`, `SEARCH_INDEXING` no roteiro, caixa do checklist de deploy por tipo, reservas e esta fila |
| (Arq 21 e 25, 01–02/11) `claude/arq21-retirada-expressa` | Retirada expressa por app — partes A (regras, código HMAC, chave desligada, prontidão), B (checkout, pedido, e-mail; migration `20261102090000_pickup_handoffs`) C (painel de entrega), D (vitrine) e E (configuração em Frete). Desligada. Telas aguardam o "sim" do dono; ligar depende do segredo no servidor e da compra-teste |
| (Arq 21, 01/11) `claude/arq21-r188-kit-encomenda` | R-188: carrinho, página e vitrine seguem a regra da peça do checkout para kit sob encomenda (fim do laço carrinho × checkout) + BAIXAS da revisão do #198; sem migration, sem texto novo |
| (Arq 21, 01/11) `claude/arq21-frete-subsidio` | R-190: frete grátis com teto (decisão do dono: a loja paga até R$ 30,00 do frete a partir de R$ 150,00; acima, o cliente paga a diferença), para todas as opções; seção nova "Frete grátis" em /admin/frete; sem migration |
| (Arq 23, 01/11) `claude/arq23-produto-grade` | Página do produto, PR A: disposição ampla (miniaturas em pé \| foto \| coluna de compra no computador; foto \| compra no tablet; título menor; atalhos para as seções abaixo da foto). Só visual, sem dado novo; aguarda o "sim" visual com capturas reais. Seguem PR B (caixa de compra compacta e fixa) e PR C ("Comprar agora", revisão Fable) |
| (Arq 23, 01/11) `claude/arq23-produto-caixa` (empilhado no A) | Página do produto, PR B: caixa de compra em cartão fixo ao rolar (gruda no topo ou pelo fim), mais compacta; linha "a loja paga até R$ X do frete a partir de R$ Y" (R-190, mesma política do checkout); frete por CEP recolhido; espaço vazio para o selo de retirada (#205). Sem regra de preço/estoque nova |
| (Arq 24, 01/11) `claude/arq24-hero-logo` | Topo da home: a arte do painel de LED dá lugar ao ∞ da marca acendendo (canvas, "2c v4" aprovada pelo dono em 01/11); só UI, sem dado, sem dependência; no quadro do antigo painel (440×300) e, no celular, numa faixa baixa e discreta |
| (Arq 28, 06/11) `claude/arq28-comprar-agora-715d17` | Página do produto, PR C: botão "Comprar agora" (põe o pack/quantidade no carrinho com a quantidade EXATA — não soma no clique duplo, R-211 — e leva ao checkout de sempre, que avisa quando o pedido inclui outros itens, R-210); caixa de compra logo abaixo do cabeçalho sempre que o trecho até os botões cabe na tela (senão os botões ficam no pé da tela) e cabeçalho opaco (R-212). Sem migration; checkout, reserva, frete e pedido inalterados. Aguarda "sim" visual, CI e revisão Fable |
| (Arq 34, 08/11) `claude/arq34-cupons-a3f7bf` | **Painel › Cupons** (Catálogo): listar (situação, validade, usos pagos, desconto concedido), criar, editar (código nunca muda; tipo trava depois de usado), pausar/reativar (nunca apaga); permissão própria `coupons.write` (só Administrador; migration `20261108140000_coupons_permission`, só dados); criar/editar/reativar pedem o código do aplicativo; tetos no servidor (`config/coupons.ts`: 1–50%, R$ 1–500 com compra mínima maior). **R-213** corrigido (limite total só conta pedido pago ou segurando estoque); R-214 documentado. Para o dono criar o VOLTEI10 dos cartões. Aguarda "sim" visual, revisão independente (Fable/Opus, dinheiro), CI |
| (Arq 36, 10/11) PR #223 `claude/nifty-hawking-ec86f1` | **Setas de ordem das opções de venda** (aba Venda): a de cima (à venda, com preço) é a que a página do produto abre e a que vai ao Google; ordem única `OFFER_ORDER`; sem migration — `OPCAO_PADRAO_PAINEL.md`. Para o dono pôr o "Kit com 10 unidades" em cima no KIT-RCV-10. **Mergeado** (main `3c2946e2`, 11/11); as ressalvas da r223 estão no #224 |
| (Arq 36, 11/11) `claude/arq36-nome-loja-filtro` | **Nome padrão "Infinity LED" + "receiver card" + filtro de Produtos**: `storeDefaults.name`, `EMAIL_FROM` padrão, alt da imagem de compartilhamento, rodapés dos e-mails e nomes de reserva passam a "Infinity LED"; início, `/c` e o palpite da Manutenção dizem "receiver card(s)"; cartão sem foto da categoria "Receiver Card" ganha o desenho de placa; Painel › Produtos não quebra mais ao filtrar com Situação "Todas" (digest 4073915450) e a paginação mantém os filtros. Sem migration — `NOME_DA_LOJA_E_TERMOS.md`. Dado a cargo do dono: nome em Empresa, `EMAIL_FROM` do servidor, sinônimo "placa receptora" na Busca inteligente. Aguarda revisão, CI e o "sim" visual |
| (Arq 36, 10/11) PR #224 `claude/peso-pacote` (base `main`) | **R-216: peso e medidas do pacote por opção de venda** (aba Venda): frete de peça muito leve vendida em pacote (1.000 pixels = 90 g) usa o pacote, por uma função única (`offerPackage`) no carrinho, checkout, página, retirada, "Testar frete" e feed; aba Medidas recusa peso que arredonda para 0 g com texto claro. Migration aditiva `20261110200000_offer_package` (4 colunas nulas + CHECK "quatro ou nenhum"), rollback ensaiado — `PESO_DO_PACOTE.md`. Inclui as correções da revisão r223 do #223 (M-1: opção nova, importada ou reativada vai para o fim; B-1 a B-6) e da r224 (**R-209**: carrinho misto sem peso não fecha com frete a menos; "1.200" no peso do pacote recusado). Aguarda revisão Opus (dinheiro/frete), CI e "sim" visual |
| (Arq 38, 12/11) `claude/arq38-ajustes-fila-b7dfaf` (base `main` 6ca15ac8) | **Ajustes da fila técnica:** (1) alerta/e-mail de backup diz "o Google Drive das cópias está sem espaço — libere espaço ou amplie o plano" quando o Drive recusa por cota (`DestinationFullError`, `cause: destination_full` na auditoria; outros 403/429 seguem genéricos; o sistema nunca apaga cópia para abrir espaço) — `ALERTAS_SEGURANCA_EMAIL.md` §9 e Guia do backup, Parte 8; (2) aba Venda: "Preço no site" cabe no celular (390 px), computador igual; (3) nota M-2 em `NOME_DA_LOJA_E_TERMOS.md` §6 (cabeçalho do e-mail = nome do banco; rodapé fixo = `storeDefaults.name`). Sem migration, sem risco novo. Aguarda revisão independente, CI e "sim" visual do dono |
| (Arq 39, 12/11) `claude/arq39-email-avaliacao-7c2067` (base `main` ef831698) | **E-mail que pede avaliação a quem comprou (R-218), TUDO DESLIGADO:** estende o convite D-7 (sem duplicar) — também para quem comprou SEM conta (link `/avaliar/<token>` assinado, uso único por pedido+produto, 30 dias, "Compra verificada"), interruptor PRÓPRIO (Painel → Avaliações → "Pedido de avaliação por e-mail"; só pedidos entregues DEPOIS de ligar, com ou sem conta), 7 dias depois da entrega (10 depois do envio, sem data de entrega; retirada conta), nunca para cancelado/estornado/em devolução/não pago, descadastro de 1 clique (só HMAC do e-mail), botão "Avaliar" por produto no e-mail. Migration aditiva `20261112130000_review_invites` (2 tabelas) com rollback. Texto da Política de Privacidade: `coordenacao/politicas/pronto-para-colar/privacidade-convite-avaliacao.txt` (colar ANTES de ligar). **Pós-revisão r230 (Arq 39, 14/11):** o descadastro agora confirma por botão (o GET só mostra a página; POST ou `List-Unsubscribe-Post` grava) e não depende mais do `AUTH_SECRET` (SHA-256 do e-mail). `CONVITE_AVALIACAO_EMAIL.md`. Aguarda CI, revisão independente e "sim" visual do dono (e-mail e tela) |

| (Arq 30, 06/11) `claude/arq30-trabalhos-instalacao` | Trabalhos: tipos de serviço EDITÁVEIS no painel (tabela `portfolio_kinds`, migration `20261106120000_portfolio_kinds` aditiva com FK no lugar do CHECK; rollback ensaiado) — 4 iniciais (Reparo, Preventiva, Instalação, Outro serviço), criar/renomear/ordenar/desativar/excluir sem uso; página pública `/trabalhos` com filtro por tipo; capa do vídeo automática de verdade (vídeo dentro da página, pula quadro preto) + "escolher quadro do vídeo" quando o aparelho não consegue + "Trocar capa" — o dono nunca mais precisa de print. E2E no Google Chrome (o CI passa a instalá-lo). Aguarda "sim" visual, CI e revisão Opus/Fable (tem migration) — `TRABALHOS_E_MANUTENCAO.md` §12 |
| #15 → #17 → #19 → #23 (empilhados) | Infinity AI (consulta só-leitura, arquitetura, propostas; #23 rascunho). **Estacionada por decisão do dono; ninguém mexe nesses PRs** |

Sessões paralelas (Arquiteto, Visual, SEO técnico) abrem PRs novos o tempo todo; confira o GitHub antes de assumir que a tabela está
completa. Migrations: a última da `main` é `20261028220000_privacy_retention`; a faixa `20261023`–`20261027` segue reservada à IA
(`START_HERE.md` §10); migration nova da loja usa data posterior à última da `main` e à de todo PR aberto.

Branches remotas: as dos PRs já integrados podem ser apagadas quando o dono quiser (a auditoria de 24/10 listou 138 já mergeadas; não
foram apagadas).

## Decisões do dono do projeto
Tomadas em 10/10/2026, pelo dono, na sessão do arquiteto no Claude Code (registradas também no `HANDOFF.md` da branch
`claude/arquiteto-handoff`):
- **Pagamento: só Checkout Pro** (#9; também no `CHECKOUT_PRO.md` do PR #9). Até a homologação real provar os
  contratos K1/K6 (`CHECKOUT_PRO.md`, PR #9), a loja não vende online (sem fallback).
- **R-71**: corrigir (PR #21). **Sequência** do arquiteto aprovada (segurança antes da homologação). **IA**: estacionada.
- **Visual do orçamento** (#12/#13): aprovado pelo dono (registro no PR #12). **Visual do #9**: aprovado (~12:50 UTC).
- **R-72 (resíduo)**: fazer "texto só depois do envio" (PR #26); visual aprovado pelo dono (~14:55 UTC, registro no PR #26).
- **10/10, ~19:45 UTC:** #27 **mantido**; **R-52: em produção, recusar subir** sem a política de IP (PR #30); **R-82
  autorizado**. Bateria final e revisão do sistema valem para a `main` atual; **antes do lançamento, refazê-las depois que o
  #29 (UI/UX) e a Infinity AI entrarem.**
- **10/10, ~20:15 UTC:** nova tarefa — **"Entrar com o Google" para CLIENTES** (painel inalterado; Apple depois), depois de
  R-87 e R-88: OIDC com PKCE, `state` e `nonce`; ID token validado no servidor; vínculo pelo `sub` em tabela própria (e-mail
  existente só com `email_verified`); só nome e e-mail; migration `20261028`+; rito completo, provedor falso nos testes,
  item na prontidão, aprovação visual do botão e guia para criar o cliente OAuth.
- **10/10, ~20:05 UTC (revisão do sistema):** R-87 — o pedido feito sem login com o e-mail de uma conta confirmada aparece
  na conta **marcado, sem endereço, observação nem Pagar**, e a conta nunca é alterada; R-88 — **teto de 10 tentativas
  erradas por e-mail e finalidade em 24 h**; R-90 — **por ora, cancelar e refazer**; ordem de correção autorizada com o
  mesmo critério de merge (mudança visual só com aprovação do dono).
- **Merge autônomo com travas**: a autorização vigente do `START_HERE.md` §10.

### Decisões do dono de 11 a 16/10/2026
Cada "sim" visual (A a O) está registrado como comentário no PR correspondente; a lista completa, com as frases, está em
[`lista-aprovacoes.md`](coordenacao/lista-aprovacoes.md). As decisões de negócio:
- **11/10 — pedido sem conta (R-87):** quem compra sem conta cancela, troca e devolve pelo site (é lei). **C1** no aviso de
  orçamento (#55): o painel mostra para qual e-mail vai e a mensagem do WhatsApp leva o e-mail mascarado; o resíduo (R-111) foi aceito.
  **D sim** (R-106(d)): nome antigo pode ficar na conta num caminho raro; telefone e CPF nunca passam.
- **11/10 — etiqueta de envio (E1):** no lançamento a etiqueta é feita à mão (site do Melhor Envio ou dos Correios, registrando
  transportadora e rastreio na Expedição). A integração futura com vários serviços de frete (Jadlog, Melhor Envio, Loggi,
  SEDEX/Correios) fica no backlog pós-lançamento ([`POS_LANCAMENTO.md`](../07-lancamento/POS_LANCAMENTO.md)).
- **11/10 — arrependimento (F=2):** o estorno do arrependimento sai **quando o produto voltar**; a coordenação recomendou o
  contrário e o dono aceitou o risco legal. A pergunta ao Sebrae sobre o momento do estorno segue aberta.
- **12/10 — lembrete de pagamento:** opção "A" — um e-mail ~10 min antes de vencer a reserva de 30 min, só sem cobrança em
  andamento; não há e-mail final de "reserva venceu". "N sim" no texto (15/10). Entrou no #61.
- **15/10 — aprovações e pedidos novos:** "L sim" (painel de impacto, #59), "M, sim" (#60) e "N sim" (texto do lembrete, #61);
  pedidos novos: e-mails com a identidade visual da loja (#68) e aviso de venda por e-mail para o dono (#64).
- **15/10 — segurança é um dos pilares:** o dono aprovou o plano ("pode criar"): 2FA do painel e reautenticação (B1, #69), plano
  de emergência (B3, #72), alertas por e-mail (B2, #70); depois, se der antes de abrir ao público, backup cifrado fora do servidor
  (R-04) e LGPD (R-08). Toda sessão usa as skills de `.agents/skills` e as bases (CLAUDE, AGENTS, START_HERE, RISK_REGISTER).
- **15/10 — nota fiscal: "NF sim, é uma decisão minha".** Lançar com a nota fiscal **emitida à mão**, sob pedido do cliente e
  sempre para comprador CNPJ; a NF-e automática (Etapa 27) vira pós-lançamento; o dono acompanha o limite do MEI. É decisão do
  dono, **sem confirmação do Sebrae**. A trava fiscal da prontidão e o R-39 foram ajustados pelo Arquiteto no PR #67 (integrado).
- **16/10:** "O sim, Pronto" na tela de Status do #67 (com a declaração, o item aparece "Pronto"). **Frete mais fácil: "pode"**
  (#71). **Contatos de Empresa fora dos e-mails de estorno e reembolso** até haver alerta + reautenticação (R-121; feito no #68).
  **Botão "Ver pedido" nos e-mails de pedido** (respeitando o acesso por código): sim, em PR próprio depois dos alertas.

Pendentes (posição de 24/10/2026):
1. **Fila de PRs abertos:** levar cada um ao merge pelas travas (tabela acima). A Infinity AI segue estacionada.
2. **Fase 0 no servidor** (`IMPLANTACAO_SERVIDOR.md` §12): trocar a senha inicial do administrador, monitor externo do `/api/health`,
   dados da Empresa e políticas, Resend com domínio verificado, backup fora do servidor e as decisões A, B e C do fim da instalação.
3. **Fiscal:** o dono declarar a decisão na prontidão com `pnpm ops:fiscal-declare` antes de abrir ao público; a conversa com o
   Sebrae/contador sobre o momento do estorno no arrependimento continua aberta.
4. **LGPD:** publicar a política, ligar `PRIVACY_RETENTION=on` antes da data-limite e levar as perguntas ao contador
   (`NEXT_STEPS.md`, seção LGPD).
5. **Homologação real do Mercado Pago (R-06):** o domínio e o HTTPS já existem, mas a loja está fechada por senha de porta; a
   liberação só do webhook está descrita (comentada) em `IMPLANTACAO_SERVIDOR.md` §10. Detalhes em [`NEXT_STEPS.md`](../00-comece-aqui/NEXT_STEPS.md).
6. **Bateria final e revisão do sistema inteiro** (Fable 5.1) depois que a fila entrar (com a bateria de navegadores com extensões do
   `LAUNCH_READINESS.md`), e o relatório final ao dono.
7. **Dever de casa do dono** (contas de teste, e-mail real, dados da Empresa e dos produtos, credenciais do Google, 2FA nas contas):
   lista em [`NEXT_STEPS.md`](../00-comece-aqui/NEXT_STEPS.md).

## Ambiente de trabalho (o que NÃO está no repositório)
- `.env` / `.env.test` são locais e gitignored; o banco de teste precisa terminar em `_test`.
- Nenhuma credencial real (Mercado Pago, Resend, Melhor Envio, Mercado Livre, S3/R2, IA) foi usada em nenhum teste.
- Produção: servidor em **fase 0** desde 23/10/2026 (fechado por senha de porta, sem indexação, pagamento desligado; `IMPLANTACAO_SERVIDOR.md`). Não há ambiente de homologação publicado.
- CI: o runner próprio do dono é opcional (`CI_RUNNER`, #39; precisa do Docker Desktop aberto — [`CI_LOCAL.md`](../00-comece-aqui/CI_LOCAL.md)). Com o
  computador sobrecarregado o E2E estoura os 60 min do job: enquanto a fila de PRs está cheia, as sessões evitam build de produção
  e E2E locais e rodam só os testes das áreas que mudaram.
- A demonstração local (`RODAR_LOCAL.md`) fica desligada até o dono pedir.
- Por sessão de trabalho: banco Postgres de teste próprio (porta e contêiner dedicados), servidores só em `127.0.0.1`.

## 22/12/2026 — Painel: a página não sobe sozinha depois de salvar (Arq 54, #259)
Pedido do dono: "toda vez que eu adiciono uma foto e etc a pgina sobe automatico para cima , preciso que ela fique onde esta, nao so nesse momento mas nos demais". Causa: a resposta de uma Server Action com `redirect` para a própria tela deixa o documento vazio por um instante e o navegador leva a rolagem a 0. Correção única no `AdminShell` (`keep-scroll.tsx`), com testes de unidade e E2E em 390 e 1366. Sem migration; nada muda no que cada ação grava.

- 22/12, Arq 54, PR #259, ajustes da revisão r259: sucesso como aviso flutuante nas 7 telas que só o mostravam no alto; posição devolvida assim que o conteúdo mais curto para de crescer (sem esperar 3 s) e largada se a pessoa mexer; erro e aviso conferidos na hora de devolver. Testes de unidade (falharam antes) e E2E novo de recusa e remoção em 390 e 1366.

## 22/12/2026 — Painel: menu em 11 linhas com abas e busca (Arq 54 e 55, #260)
Pedido do dono: "da uma olhada tambem no painel do adm se tem muitas opççoes e se pode ser condensado de alguma forma, porque eu ja estou me perdendo no painel". Aprovação do desenho: "sim, aprovo o menu novo e a tela Guias". 34 itens em 8 grupos viraram 11 linhas; as outras telas de cada assunto são abas no alto, e há a busca "Ir para uma tela". Só a organização e os nomes mudaram (`PAINEL_MENU.md`); testes congelam as telas por papel, as permissões e o mapa de rotas de antes.

- 22/12, Arq 55, #260, dois acertos da revisão r259-b do #259: “Desconectar” do Mercado Livre confirma por aviso flutuante (B-3) e o E2E da data recusada passa a exigir a tela no topo (N-3).
- 22/12: o #259 entrou na `main` (`a3412337`); o #260 trouxe a `main` e passou a ter a `main` como base.
- 22/12, 23h08: produção = `603da42a` (#258, #259, #260; sem banco; anterior e rollback `dbb926e2`).
- 22/12, Arq 54: PR A dos guias para o Google (R-224, migration `20261222140000_guides` com os 3 rascunhos, `/guias`); em rascunho, sem merge.
- 23/12, Arq 54: r261 aprovou o #261 com ressalvas (0/0/0/4/5); acertos B-1 a B-4, N-1, N-4 e N-5 antes do merge. O ensaio com banco (verify-db) passou em `118bd2dc`.
- 27/12, Arq 56: R-229, importação de vendas do ML pelo Excel (migration `20261227120000_ml_import_cost_estimated`); PR em rascunho, sem merge; o PR também corrige o R-163 (vale quando for mesclado).
- 27/12, Arq 56: correções da revisão r263 no #263 — ligação por tamanho de pacote, teto no leitor do Excel, aviso de devolvidas, marca "estimado" nas demais telas, volta ensaiada.
- 27/12, Arq 43: R-228, página Manutenção mais curta no celular (ordem nova, blocos recolhidos só no celular, "Antes e depois" com o cartão pequeno), mais B-1/B-2/B-3/N-1/N-3/N-5 da r262; em rascunho, sem migration, sem merge.
- 27/12, Arq 56: #263 na `main` (`bf66f389`). R-227, entrega A: aba "Arquivados (N)" em Produtos com "Voltar para a lista" (sem migration, PR em rascunho); excluir produto só em análise.
- 27/12, Arq 56: #265 — r265 (abas de Arquivados nas cores do painel; a mensagem segue quando a página muda) e o CI `52087948515` (link-style); `main` `faf59139` trazida.
- 27/12, Arq 56: PR B da R-224 (tela "Guias" do painel) em rascunho, partindo de `bf66f389` e com a `main` `faf59139` (#264) trazida antes do push; sem migration.
- 27/12: produção `603da42a` → `faf59139` (07h41; 69 migrations, 0 pendentes; 3 guias em rascunho; dump antes feito).
- 27/12, Arq 56: r266 (#266) não aprovou `aa108e62` por 1 média (texto perdido quando a internet cai); corrigidas M-1 e B-1 a B-4, e as linhas de R-225, R-226, R-228 e R-229 (no ar em `faf59139`).
- 27/12, Arq 56: dono aprovou as fotos (Arquivados e Guias); #265 na `main` (`e31de5e9`); r266b do #266 acertada (B-5, B-6, N-6) e a `main` trazida.
- 28/12, Arq 56: #266 na `main` (`e4b91d2d`), falta instalar (no ar segue `faf59139`). R-227 B1, a trava do produto excluído (`live-product.ts`): 40 corridas testadas, sem botão, sem migration; PR em rascunho.
- 28/12, Arq 56: R-230 — carrinho e criação do pedido passam a conferir tudo pela própria transação; rastro da recusa sem conta sai de dentro dela; regra estática nova. PR em rascunho, sem migration.
- 28/12, Arq 56: B1 (PR da trava do produto excluído) ajustado depois da revisão e com a main `46c4e12b`; a regra estática do R-230 passou a ver corpos entregues a ajudantes e funções de import dinâmico.
- 28/12, 18h22: **produção = `46c4e12b`** (#265, #266 e #268 no ar; 69 migrations; volta simples para `faf59139`). Informado pela Coordenação 15.

## R-230b — espera máxima por conexão (Arq 56, 28/12)

PR em rascunho sobre `09d330d7`, sem migration: quem pede conexão desiste em 8 s; `/api/health` responde em até 3 s; o estorno repete só a gravação da resposta do provedor. Detalhe e provas em [`../evidence/r230b/README.md`](../evidence/r230b/README.md).

## R-231 — um envio do carrinho vira um pedido (Arq 56, 29/12)

- A compra passa a travar o carrinho antes de ler os itens (com sessão, o cadastro antes). `carts.last_order_id` (migration `20261228150000_cart_last_order`, coluna nula) deixa o envio repetido ir para o pedido criado, só quando tela, entrega, cupom e dono conferem, o pedido não foi cancelado nem venceu e tem menos de 30 minutos.
- No mesmo PR: kit com peça excluída recusado na compra e na conversão de orçamento; três testes da quantidade de produto excluído (R-227).
- Sem tela nem texto novo. Volta da migration ensaiada em banco de teste.
- Registrados no [`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md), sem correção aqui: R-240 (estorno parcial) e R-241 (e-mails), vindos da revisão do R-230b.

## R-236 e R-238 parte 1 — carrinho (Arq 56, 29/12)

- Adicionar, comprar agora e mudar a quantidade ganham um limite de alterações seguidas (por carrinho e por IP confiável), conferido na server action antes de qualquer transação. Valores em `config/checkout.ts`.
- Mudar a quantidade de um item que já saiu do carrinho passa a explicar o que fazer. Sem migration.

## R-232 — carrinho enviado por link (Arq 56, 29/12)

- Pedido do dono (28/12): montar um carrinho para o cliente e mandar o link. Aprovados em 28 e 29/12: desenho, telas, regras, textos, reservas da imagem e o teto de 100 links.
- Recusado pelo dono: o aviso de "a imagem não pôde ser montada"; no lugar, a imagem nunca falta.
- O backup não muda (decisão da coordenação): a tabela da imagem entra como as outras.
- 29/12, depois da revisão: ordem de atualização igual à da compra (R-245), itens lidos em lote, lista com todos os links que valem, aviso do que ficou de fora do carrinho, teto por linha, imagem sem busca fora e com prazo, `noindex` também no cabeçalho da página, e testes de navegador do caminho inteiro.

## R-242 e R-238 parte 2 — complementos da compra (Arq 56, 30/12)

- Compra sem conta passa a tomar o cadastro do e-mail antes do carrinho, na mesma ordem das demais (R-242).
- Kit sem as peças informadas: o cliente lê o texto aprovado; o painel mostra qual kit à venda está assim (R-238). A recusa não mudou.
- Resumo da compra com 1 pacote sem o total repetido (mesma função da página do carrinho por link); aviso de produto indisponível no cartão da lista de carrinhos.
- Carrinho por link: nome e arquivos da marca vêm de `config/store.ts`; a imagem saiu idêntica (conferida por impressão digital antes e depois).
- Documentos: ordem da volta do R-232; `last_order_id` no modelo de dados.
- Teste intermitente de acesso de emergência: a causa era a data do registro sair alguns milissegundos à frente do relógio usado como fim do período; a janela do teste ganhou folga. O produto não mudou.

- 30/12: foto atualizada com a instalação de `003b6bbe` (#272 a #277), a pedido da coordenação.
- 30/12: foto atualizada com a instalação de `c0ee7f00` (16h17; #279, #280, #286, #284, #285 e o pacote #289; 72 migrations), pelas evidências de `003b6bbe` (01h28) e `c0ee7f00`, a pedido da coordenação.

## R-243 — cliques seguidos no + do carrinho (Arq 56, 30/12)

- Antes: cada clique gravava e desligava os botões; cinco toques viravam três unidades, e o foco do teclado ia para o topo.
- Depois: o número muda na hora, uma gravação no fim; valores antigos viram "Atualizando…"; o checkout espera; sem resposta em 10 s, avisa e relê o carrinho.
- Estoque que caiu em várias linhas: um ajuste só no servidor (conta uma alteração no limite).
- A regra de preço, estoque, limite e pedido não mudou.
- Acertos da revisão (30/12): voltar/avançar relê o carrinho antes de aceitar cliques; prazo por gravação, com teto; linha travada não recarrega a página nem perde a outra; "Remover" com prazo e aviso; busca do topo grava antes de sair; "Você economiza" espera o servidor.

## R-227 B2 — botão Excluir (Arq 56, 30/12)

- Aba "Arquivados": "Excluir", só Administrador, com confirmação (foto, nome, código). Marca `deleted_at`; histórico, fotos e código ficam.
- Recusa com o motivo: pedido, venda do ML, orçamento, avaliação, pergunta, atendimento, reserva, carrinho no prazo, carrinho por link que vale,
  peça de kit, anúncio do ML, estoque maior que zero.
- Migration só de dados (`products.delete`), com rollback. Passo a passo do suporte para desfazer no `PRODUTOS_ARQUIVADOS.md` §3.4, ensaiado em teste.

## Acertos pequenos depois da integração (Arq 56, 30/12)

- Carrinho com a rede falhando (r296): a gravação perdida na saída avisa; avançar sem internet não troca o carrinho pela página de erro; o número antigo fica coberto desde a conferência. A ordem trocada na saída (rara) ficou só registrada no R-243. Depois da r306: o aviso também continua quando a releitura passa de 15 s e a página recarrega.
- Código de barras repetido no painel: criação e edição dizem de qual produto é.

- **30/12/2026 — R-237 P3 (Arq 56):** preço real do envio no pedido (`PRECO_DO_ENVIO_NO_PEDIDO.md`). Só consulta, pelo adaptador do Melhor Envio direto (nunca `quoteShipping`); o adaptador passou a dizer o motivo da falha e o checkout recebe o mesmo de antes. Sem migration. Prévia com transportadora falsa (`scripts/e2e/fake-melhorenvio.cjs`).

## 31/12/2026 — R-237 P3: acertos da r314 (Arq 56)

Frete com parte paga pela loja não conta mais o mesmo dinheiro duas vezes ("já ia pagar" no topo; previsto separado do que passa dele
na linha); caixa acima do limite diz o limite; o foco do teclado fica no botão; preço vazio do Melhor Envio descarta a opção em vez de
virar R$ 0,00; contador de consultas com prefixo próprio. Provas em `docs/evidence/r237-p3/r314-*.log`.

## Frete grátis só na entrega mais barata (Arq 43, 31/12)

- Pedido e desenho aprovados pelo dono em 31/12: no painel (Frete › Frete grátis) nova escolha "Onde a loja ajuda" — "Pela entrega mais barata" (a mesma ajuda, o menor entre o preço da mais barata e o teto, sai de todas as entregas; só a mais barata fica grátis) ou "Em todas as entregas" (o R-190 de sempre). Sem escolha gravada vale "Em todas": instalar não muda nada. Configuração nova `shipping.free_shipping_mode` (sem migration); valor estranho gravado = "mais barata" (a loja paga menos), com log. A conta fica só em `applyFreeShipping`; mesmo código de confirmação e mesmo histórico de "Salvar frete grátis". Documento: `docs/03-funcionalidades/FRETE_GRATIS_MAIS_BARATA.md`. Revisão financeira exigida.

## 30/12/2026: ficha do cliente (R-223, PR B, Arq 56)

Entrou em PR: `/admin/clientes/[id]`, só leitura e só da Administração, aberta pelo nome na lista, com totais, pedidos, produtos, contato, interesse, relacionamento, como chegou, conta e linha do tempo. Sem migration. Achado: o formulário de orçamento liga o pedido à conta só pelo e-mail digitado, então a ficha marca isso.

## 31/12/2026 — R-232: imagem do link no desenho B (Arq 56)

O dono não gostou da prévia no WhatsApp (30/12): o celular corta o quadrado do meio e reduz a cerca de 110 px. Escolhido o desenho B. Só
fotos no quadrado do meio (1 a 4, ou três e "+N"), borda branca aparada, reservas que cabem no quadrado, imagem fixa regerada e links
antigos refeitos com endereço novo (versão `v2-`). Sem migration. Testes antes e depois em `docs/evidence/r232-imagem-b/`.

## 31/12/2026 — Acertos pequenos (Arq 56)

Linha de categorias do topo sem a barra cinza do Windows (a roda do mouse passa a andar a linha; o teclado já andava). Aviso do
carrinho guardado na recarga: só o que está na tela, 10 minutos, e nada de peça fora do carrinho (B1 da r308; O1 escrito no R-243). Teste
dos 5 cliques disparados dentro da página. Telefone fixo com ramal deixa de virar link de WhatsApp (O1 da r311). Branch `claude/arq56-acertos-31-12`.

## 31/12/2026 — Acertos pequenos, segunda parte: link sem foto e carrinho sem internet (Arq 56)

Com a main `5ac003c7` dentro. Item 7: link sem nenhuma foto boa usa a imagem fixa da marca; a lista de nomes saiu do código; endereços da
imagem mudam (`v3-`, inclusive o da imagem de link vencido). Item 8: sem internet, o carrinho mostra só a frase de erro, com os botões na
tela; com a loja alcançável e lenta, ou na tela guardada pelo navegador sem aviso, continua coberto. `copiar-dados-envio` abre o pedido pela
busca por número.
