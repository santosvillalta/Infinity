# Documentação da Infinity Technology

> Índice único. Cada documento tem **uma** função; quando dois falam do mesmo assunto, vale o que está marcado como
> **fonte de verdade** abaixo. Regras permanentes para o Claude: [`../CLAUDE.md`](../CLAUDE.md). Regras de negócio e decisões:
> [`../PROJECT_CONTEXT.md`](../PROJECT_CONTEXT.md).

## Por onde começar
1. [`00-comece-aqui/START_HERE.md`](00-comece-aqui/START_HERE.md) — o que é o sistema, stack, comandos, workflow Git.
2. [`00-comece-aqui/CURRENT_STATE.md`](00-comece-aqui/CURRENT_STATE.md) — **foto de hoje** (o que está no ar, o que está aberto, decisões vigentes). O diário de antes de 08/12 está em [`08-historico/DIARIO_CURRENT_STATE.md`](08-historico/DIARIO_CURRENT_STATE.md).
3. [`00-comece-aqui/NEXT_STEPS.md`](00-comece-aqui/NEXT_STEPS.md) — ordem aprovada do que vem a seguir.
4. [`00-comece-aqui/RODAR_LOCAL.md`](00-comece-aqui/RODAR_LOCAL.md) — rodar a loja no seu computador (Docker) e testar o pagamento.

## Mapa por categoria

| Categoria | Documento | Para quê | Tipo |
|---|---|---|---|
| **Comece aqui** | [`START_HERE.md`](00-comece-aqui/START_HERE.md) | entrada para pessoa ou Claude sem o histórico das conversas | vivo |
| | [`CURRENT_STATE.md`](00-comece-aqui/CURRENT_STATE.md) | **foto de hoje**: produção, o que a loja tem, o que está aberto, decisões do dono vigentes, como trabalhar (curta; PR novo a substitui, o histórico vai para o diário) | vivo — **fonte de verdade do estado** |
| | [`NEXT_STEPS.md`](00-comece-aqui/NEXT_STEPS.md) | ordem aprovada das próximas etapas (inclui NF-e) | vivo — **fonte de verdade da ordem** |
| | [`RODAR_LOCAL.md`](00-comece-aqui/RODAR_LOCAL.md) | demonstração local em Docker, contas de teste, roteiro de teste do pagamento | vivo |
| | [`CI_LOCAL.md`](00-comece-aqui/CI_LOCAL.md) | testes automáticos (CI) no runner do PC do dono: instalar, voltar para o GitHub, riscos | vivo |
| **Negócio e dados** | [`00-RECONCILIACAO.md`](01-negocio-e-dados/00-RECONCILIACAO.md) | reconciliação inicial das planilhas e do catálogo | histórico |
| | [`01-ANALISE-DADOS.md`](01-negocio-e-dados/01-ANALISE-DADOS.md) | análise das planilhas e do Mercado Livre, catálogo canônico, caso de teste financeiro | referência |
| | [`05-DADOS-PENDENTES.md`](01-negocio-e-dados/05-DADOS-PENDENTES.md) | tudo o que o dono ainda precisa fornecer (preços, estoque, fotos, empresa) | vivo — **fonte de verdade das pendências de dados** |
| | [`06-PRINCIPIOS-UX.md`](01-negocio-e-dados/06-PRINCIPIOS-UX.md) | "simples por fora, robusto por dentro" | referência |
| **Arquitetura** | [`02-ARQUITETURA.md`](02-arquitetura/02-ARQUITETURA.md) | stack, camadas, integrações, segurança, infraestrutura | referência |
| | [`03-MODELO-DADOS.md`](02-arquitetura/03-MODELO-DADOS.md) | modelo relacional | referência (o schema do Prisma vence) |
| | [`CORE_PLATFORM_MAP.md`](02-arquitetura/CORE_PLATFORM_MAP.md) | módulos e acoplamentos | referência |
| | [`banco.md`](02-arquitetura/banco.md) | banco, migrations, drift conhecido | vivo |
| | [`seed.md`](02-arquitetura/seed.md) | o que o seed cria | referência |
| **Funcionalidades** | [`admin-produtos.md`](03-funcionalidades/admin-produtos.md) · [`admin-precos.md`](03-funcionalidades/admin-precos.md) · [`admin-estoque.md`](03-funcionalidades/admin-estoque.md) · [`auth-admin.md`](03-funcionalidades/auth-admin.md) | painel: catálogo, preços, estoque, acesso | referência |
| | [`carrinho.md`](03-funcionalidades/carrinho.md) · [`loja-publica.md`](03-funcionalidades/loja-publica.md) | loja: carrinho e páginas públicas | referência |
| | [`LINK_PARCEIRO.md`](03-funcionalidades/LINK_PARCEIRO.md) | link de parceiro com desconto automático (Arq 51, R-221): cookie assinado → cupom do parceiro no motor R11, marca de origem no pedido, Painel › Parceiros, aviso de venda, cenários de falha e rollback da migration | vivo |
| | [`GUIA_LINK_PARCEIRO.md`](03-funcionalidades/GUIA_LINK_PARCEIRO.md) | guia do dono: criar um parceiro, mandar o link, pausar e acompanhar as vendas | vivo |
| | [`CUPOM_NO_CHECKOUT.md`](03-funcionalidades/CUPOM_NO_CHECKOUT.md) | cupom também na tela de finalizar (Arq 49): mesma caixa e mesmas actions do carrinho, revisão refeita no servidor, cenários de falha e rollback | vivo |
| | [`ORCAMENTO_MANUTENCAO_UX.md`](03-funcionalidades/ORCAMENTO_MANUTENCAO_UX.md) | pedido de orçamento e manutenção | referência |
| | [`V-62_BLOQUEADOR_DE_ANUNCIOS.md`](03-funcionalidades/V-62_BLOQUEADOR_DE_ANUNCIOS.md) | listas do painel sumindo com AdBlock (classe `.ad-table` na EasyList): nomes trocados, varredura das telas e teste-guarda | referência |
| | [`MEDICAO_ANUNCIOS_GOOGLE.md`](03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md) · [`GUIA_ANUNCIOS_GOOGLE.md`](03-funcionalidades/GUIA_ANUNCIOS_GOOGLE.md) | medição das vendas dos anúncios do Google (R-220): faixa de cookies, Consent Mode v2, evento de compra uma vez por pedido, CSP, impacto e rollback; guia do dono | referência |
| | [`PAINEL_CORRECOES_PRODUTO.md`](03-funcionalidades/PAINEL_CORRECOES_PRODUTO.md) | correções do painel de produtos pela auditoria dos anúncios (Arq 41): garantia/prazo vazios voltam ao padrão, renomear opção de venda, `mpn` NovaStar no feed; SKU continua imutável (proposta) | referência |
| | [`COMPRA_EM_QUANTIDADE.md`](03-funcionalidades/COMPRA_EM_QUANTIDADE.md) | aviso "Vai comprar em quantidade? Fale com a gente e negocie" (Arq 44): balão do WhatsApp, cartão do produto e do carrinho, faixa do rodapé; sem promessa de desconto/preço; só interface, falhas e rollback | referência |
| | [`FOTOS_LEVES.md`](03-funcionalidades/FOTOS_LEVES.md) | fotos de produto leves (WebP, srcset) por `/fotos/v1/<largura>/...`: segurança da rota, Cache-Control, falhas, runbook do Arq 35 e rollback | referência |
| | [`FOTO_NO_COMPARTILHAMENTO.md`](03-funcionalidades/FOTO_NO_COMPARTILHAMENTO.md) | foto do produto na prévia do WhatsApp/Facebook/Telegram: JPEG 1200×630 ≤ 300 KB por `/fotos/v1/og/...`, impacto, falhas, rollback e passo a passo do Arq 35 | referência |
| | [`UX_FRETE_CHECKOUT_CONTA.md`](03-funcionalidades/UX_FRETE_CHECKOUT_CONTA.md) | frete que rola até as opções ou até o 1º campo com problema, checkout que abre no topo e conta que não estoura a largura no iPhone (Arq 45): causas, impacto, falhas e rollback | referência |
| | [`CAIXA_FIXA_PRODUTO.md`](03-funcionalidades/CAIXA_FIXA_PRODUTO.md) | caixa de compra fixa da página do produto: o topo nunca fica cortado (título em 2 linhas; sem espaço, a caixa rola e aparece a versão compacta com os 2 botões) | referência |
| | [`HOME_CELULAR_VITRINE.md`](03-funcionalidades/HOME_CELULAR_VITRINE.md) | página inicial no celular com a vitrine no topo (Arq 42): fichas de categoria, 12 produtos com botão, Retirada depois; só interface, rollback | referência |
| | [`ANIMACAO_TOPO_HOME.md`](03-funcionalidades/ANIMACAO_TOPO_HOME.md) | animação do topo da home, "três cores se encaixam" (R-239): o que aparece, proteções, testes e rollback | referência |
| | [`R-236_LIMITE_CARRINHO.md`](03-funcionalidades/R-236_LIMITE_CARRINHO.md) | limite de alterações seguidas no carrinho (R-236) e texto do item que saiu (R-238): o que muda, o que a tela grava, impacto e volta | referência |
| | [`R-232_CARRINHO_POR_LINK.md`](03-funcionalidades/R-232_CARRINHO_POR_LINK.md) | carrinho montado pela loja e enviado por link (R-232): telas, regras, imagem de prévia, dados, impacto e volta | referência |
| | [`TRANSPARENCIA_MERCHANT.md`](03-funcionalidades/TRANSPARENCIA_MERCHANT.md) | transparência após a reprovação do Merchant (Arq 41): telefone por extenso/`tel:`, produto sem compatibilidade sem seção "não cadastrada", logo com o nome da loja | referência |
| | [`FOTO_AMPLIAR_PRODUTO.md`](03-funcionalidades/FOTO_AMPLIAR_PRODUTO.md) | foto do produto ampliada em tela cheia (Arq 41): clique/toque, setas, deslizar, zoom, fecha por X/Esc/fora/Voltar; falhas consideradas e rollback | referência |
| | [`TEXTO_PROVISORIO_PUBLICACAO.md`](03-funcionalidades/TEXTO_PROVISORIO_PUBLICACAO.md) | texto provisório ([CONFIRMAR_…]) bloqueia a publicação: regra, produto legado, impacto e rollback | referência |
| | [`SEO.md`](03-funcionalidades/SEO.md) · [`SEO_PLANO.md`](03-funcionalidades/SEO_PLANO.md) | SEO técnico (trava `SEARCH_INDEXING`, sitemap, robots, JSON-LD) e o diagnóstico/plano para aparecer no Google (Merchant Center, Search Console, Perfil da Empresa, títulos, dados da empresa) | vivo |
| | [`R-73E_FRETE_ANTES_DO_ENVIO.md`](03-funcionalidades/R-73E_FRETE_ANTES_DO_ENVIO.md) | R-73(e): orçamento só é enviado com o frete definido | vivo |
| | [`R-102_ORCAMENTO_VALORES_APOS_ACEITE.md`](03-funcionalidades/R-102_ORCAMENTO_VALORES_APOS_ACEITE.md) | R-102: o pedido do orçamento sai com os valores que o cliente aprovou | vivo |
| | [`B-10_AVISO_ORCAMENTO_PRONTO.md`](03-funcionalidades/B-10_AVISO_ORCAMENTO_PRONTO.md) | B-10: e-mail automático de "orçamento pronto/atualizado" e botão "Avisar pelo WhatsApp" no painel | vivo |
| | [`GUIA_MERCHANT_CENTER.md`](03-funcionalidades/GUIA_MERCHANT_CENTER.md) | guia do dono, clique a clique: criar a conta do Merchant Center, verificar o site, frete, devolução, enviar o arquivo e ler o diagnóstico | vivo |
| | [`GOOGLE_MERCHANT_FEED.md`](03-funcionalidades/GOOGLE_MERCHANT_FEED.md) | feed de produtos do Google Merchant Center (`/feeds/google-merchant.xml`): preço e disponibilidade iguais aos da página, o que fica de fora, falhas e rollback | vivo |
| | [`PESO_DO_PACOTE.md`](03-funcionalidades/PESO_DO_PACOTE.md) | peso e medidas do pacote por opção de venda (R-216): o frete de peça muito leve vendida em pacote usa o pacote; impacto, falhas e rollback ensaiado | vivo |
| | [`PESO_UM_LUGAR.md`](03-funcionalidades/PESO_UM_LUGAR.md) | peso do frete editado num lugar só, em gramas, com aviso de mudança de 10× ou mais (R-235); impacto, falhas e rollback | vivo |
| | [`NOME_DA_LOJA_E_TERMOS.md`](03-funcionalidades/NOME_DA_LOJA_E_TERMOS.md) | nome padrão "Infinity LED", "receiver card" nos textos fixos e o filtro de Produtos que quebrava com "Todas"; o que é dado (Empresa, `EMAIL_FROM`, sinônimo da busca) e rollback | vivo |
| | [`MARCA_FONTE_UNICA.md`](03-funcionalidades/MARCA_FONTE_UNICA.md) | o nome da marca lido de um lugar só (`storeBrand` + `brand-text.ts`), a catraca que só desce, os textos do painel e a lista de prefixos internos que NÃO se trocam (backup, cookies) | vivo |
| | [`OPCAO_PADRAO_PAINEL.md`](03-funcionalidades/OPCAO_PADRAO_PAINEL.md) | setas de ordem das opções de venda (aba Venda): a de cima é a que a página abre e a que vai ao Google; impacto, falhas e rollback | vivo |
| | [`UIUX_L6_CONTA_NO_CELULAR.md`](03-funcionalidades/UIUX_L6_CONTA_NO_CELULAR.md) | lote L6 da auditoria de design: abas da conta rolam até a ativa, excluir conta em vermelho, botão desativado com cara de desativado: impacto, falhas e rollback | referência |
| | [`UIUX_L2_TEMA_ESCURO.md`](03-funcionalidades/UIUX_L2_TEMA_ESCURO.md) | lote L2 da auditoria de design: no escuro, controles nativos da loja no tom do tema e texto de apoio do painel legível (≥ 4,5:1): impacto, falhas e rollback | referência |
| | [`UIUX_PREVIEW_INTEGRATION.md`](03-funcionalidades/UIUX_PREVIEW_INTEGRATION.md) | revisão de interface (loja e painel): o que mudou, impacto, cenários de falha e rollback | referência |
| | [`FOTOS_PEDIDOS_PAINEL.md`](03-funcionalidades/FOTOS_PEDIDOS_PAINEL.md) | fotos dos produtos nos pedidos do painel, 404 do painel: impacto, falhas e rollback | referência |
| | [`COPIAR_DADOS_ENVIO.md`](03-funcionalidades/COPIAR_DADOS_ENVIO.md) | quadro "Dados para a etiqueta do Melhor Envio" no pedido (R-237 P1): copiar nome, endereço, itens e pacote no navegador, sem enviar nada; dado pessoal, falhas e rollback | vivo |
| | [`PRECO_DO_ENVIO_NO_PEDIDO.md`](03-funcionalidades/PRECO_DO_ENVIO_NO_PEDIDO.md) | quadro "Preço do envio no Melhor Envio" no pedido (R-237 P3): só consulta, o que sai da loja, falhas e volta | vivo |
| | [`UIUX_L4_NUMEROS_E_PLURAIS.md`](03-funcionalidades/UIUX_L4_NUMEROS_E_PLURAIS.md) | lote L4 da auditoria de design: plural certo, porcentagem com vírgula e milhar com ponto nas telas (formatador único): impacto, falhas e rollback | referência |
| | [`UIUX_RECOMENDACOES.md`](03-funcionalidades/UIUX_RECOMENDACOES.md) | recomendações da revisão de interface (lista de produtos, conta, Visão geral, packs, datas): impacto, falhas e rollback | referência |
| | [`UIUX_FOTOS_CONTA_PROXIMA_ACAO.md`](03-funcionalidades/UIUX_FOTOS_CONTA_PROXIMA_ACAO.md) | fotos dos produtos em "Meus pedidos" e próxima ação no topo do pedido do painel | referência |
| | [`UIUX_L7_AVISOS_DE_IMPACTO.md`](03-funcionalidades/UIUX_L7_AVISOS_DE_IMPACTO.md) | lote L7 da auditoria de design: aviso de impacto vira uma linha que abre nas ações não financeiras e reversíveis (dinheiro e irreversível continuam abertos): impacto, falhas e rollback | referência |
| | [`NOTA_FISCAL_SOB_PEDIDO.md`](03-funcionalidades/NOTA_FISCAL_SOB_PEDIDO.md) | aviso "nota fiscal sob pedido" na loja (MEI; sem nota automática) | referência |
| | [`UIUX_ATALHOS_DATA_PEDIDOS.md`](03-funcionalidades/UIUX_ATALHOS_DATA_PEDIDOS.md) | atalhos de período na lista de pedidos do painel (e paginação que mantém o período): impacto, falhas e rollback | referência |
| | [`UIUX_L3_PAINEL_QUEBRADO.md`](03-funcionalidades/UIUX_L3_PAINEL_QUEBRADO.md) | lote L3 da auditoria de design: Custos, Importação, Integrações e histórico do pedido sem cara de quebrado (só apresentação): impacto, falhas e rollback | referência |
| | [`UIUX_MENU_E_LINKS.md`](03-funcionalidades/UIUX_MENU_E_LINKS.md) | menu do painel em 8 grupos (mesmas rotas e permissões) e estilo único de link, com foco visível e contraste AA calculado: impacto, falhas e rollback | referência |
| | [`GUIAS.md`](03-funcionalidades/GUIAS.md) | guias para o Google editáveis no painel: plano aprovado, textos propostos, impacto e volta do PR A (base e páginas; o painel vem no PR B) | em andamento |
| | [`PAINEL_MENU.md`](03-funcionalidades/PAINEL_MENU.md) | menu do painel em 11 linhas com abas no alto e busca "Ir para uma tela": onde cada tela ficou, o que não mudou (endereços e permissões), testes e rollback | vivo |
| | [`PAINEL_ROLAGEM.md`](03-funcionalidades/PAINEL_ROLAGEM.md) | painel: por que a página subia sozinha depois de salvar, a correção única (`KeepScroll`), cenários de falha e rollback | vivo |
| | [`MERCADO_LIVRE_INTEGRACAO.md`](03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md) | planejamento da integração com o Mercado Livre em 3 etapas (ver anúncios e vendas; estoque único; preço e anúncios): OAuth, notificações, idempotência, conciliação, impacto, rollback, riscos R-158–R-174, guia do app e decisões do dono | planejamento |
| | [`IMPORTAR_PRODUTOS_PLANILHA.md`](03-funcionalidades/IMPORTAR_PRODUTOS_PLANILHA.md) | planilha de produtos (baixar, prévia, aplicar com código, desfazer): colunas, regras de segurança, impacto, rollback; R-144 | vivo |
| | [`PAINEL_IMPACTO_ACOES.md`](03-funcionalidades/PAINEL_IMPACTO_ACOES.md) | painel de impacto em toda ação sensível do painel: fonte única, registro de todas as actions, textos A1–A5, R-117/R-118 | vivo |
| | [`UIUX_L1_BOTOES_FLUTUANTES.md`](03-funcionalidades/UIUX_L1_BOTOES_FLUTUANTES.md) | lote L1 da auditoria de design: no celular, WhatsApp, faixa de estatística e barra de compra sem se cobrir (WhatsApp fora do carrinho e do checkout): impacto, falhas e rollback | referência |
| | [`UIUX_ERRO_FORMULARIO_A_VISTA.md`](03-funcionalidades/UIUX_ERRO_FORMULARIO_A_VISTA.md) | erro ao enviar fica à vista do botão (manutenção e orçamento; bug da demo): impacto, falhas e rollback | referência |
| | [`EMAILS_IDENTIDADE_VISUAL.md`](03-funcionalidades/EMAILS_IDENTIDADE_VISUAL.md) | identidade da Infinity em TODOS os e-mails (layout único, celular, modo escuro, texto igual): segurança, falhas e rollback | vivo |
| | [`UIUX_L5_INSTITUCIONAIS_E_ERROS.md`](03-funcionalidades/UIUX_L5_INSTITUCIONAIS_E_ERROS.md) | lote L5 da auditoria de design: institucionais, 404 geral e "link vencido" no molde da loja (nenhum texto legal muda): impacto, falhas e rollback | referência |
| | [`PAGINA_DE_ERRO.md`](03-funcionalidades/PAGINA_DE_ERRO.md) | R-234 parte A: telas de erro amigáveis (loja, painel, último recurso), sem banco e sem texto técnico; texto próprio nas páginas de compra ("não pague de novo")|
| | [`RASCUNHO_LOCAL.md`](03-funcionalidades/RASCUNHO_LOCAL.md) | R-234 parte B: texto longo do painel (produto, políticas, parceiros, guias) guardado neste navegador por 12 horas; nunca dado de cliente nem senha |
| | [`FALAR_COM_O_CLIENTE.md`](03-funcionalidades/FALAR_COM_O_CLIENTE.md) | "Falar com o cliente": conversa iniciada pela loja a partir do orçamento e do pedido (aviso sem o texto, limite de e-mails, freios contra golpe, rollback fail-closed), R-120 | vivo |
| | [`RETIRADA_EXPRESSA_PLANO.md`](03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md) | Retirada expressa por aplicativo (Uber/99/motoboy) em SP: PLANO (nada implementado) — fluxo do cliente, código de retirada, painel, regras legais, chat da Etapa 2, PRs e riscos sem número | plano |
| | [`AVISO_DE_VENDA.md`](03-funcionalidades/AVISO_DE_VENDA.md) | aviso de venda por e-mail para a loja (e de novo pedido de orçamento/manutenção): quando sai, o que diz, falhas e rollback | vivo |
| | [`PACOTE_FINANCEIRO.md`](03-funcionalidades/PACOTE_FINANCEIRO.md) | frete cobrado na receita, cupom e estorno parcial descontados, lucro estimado (R-129 a R-132): como o painel conta, impacto e rollback | vivo |
| | [`R-135_KIT_RESERVA_PECAS.md`](03-funcionalidades/R-135_KIT_RESERVA_PECAS.md) | R-135: orçamento com kit de estoque pelos componentes converte em pedido e reserva as peças; trava das peças | vivo |
| | [`R-188_KIT_ENCOMENDA_PECAS.md`](03-funcionalidades/R-188_KIT_ENCOMENDA_PECAS.md) | R-188: kit pelas peças sob encomenda — carrinho, página e vitrine seguem a regra da peça do checkout (sem laço); BAIXAS da revisão do #198 | vivo |
| | [`R-190_FRETE_GRATIS_ATE_TETO.md`](03-funcionalidades/R-190_FRETE_GRATIS_ATE_TETO.md) | R-190: frete grátis com teto — a partir do valor, a loja paga até R$ 30,00 do frete cotado (Melhor Envio e tabela); teto editável no painel | vivo |
| | [`FRETE_GRATIS_MAIS_BARATA.md`](03-funcionalidades/FRETE_GRATIS_MAIS_BARATA.md) | Frete grátis só na entrega mais barata (extensão do R-190): escolha no painel "Onde a loja ajuda"; impacto, falhas e volta | vivo |
| | [`LISTA_CLIENTES_RAPIDA.md`](03-funcionalidades/LISTA_CLIENTES_RAPIDA.md) | Painel › Clientes rápida com muitos pedidos (R-223 PR C): o que pesava (a view de vendas lida 5 vezes), opções, a escolhida (página primeiro, uma leitura, números do topo guardados por pouco tempo), a cidade sem conta corrigida e a volta |
| | [`ARQ29_LOJA_MAIS_RAPIDA_LOTE.md`](03-funcionalidades/ARQ29_LOJA_MAIS_RAPIDA_LOTE.md) | Arq. 29: prévia de promoção e tela Custos com preço, custo e margem em LOTE (117→22 e 141→19 consultas, valores idênticos), estoque da devolução em lote, loja renovada após planilha e importação, histórico do Estoque sem nome interno, teste r72 estável; o que já estava feito e o que ficou de fora |
| | [`R-210_COMPRAR_AGORA.md`](03-funcionalidades/R-210_COMPRAR_AGORA.md) | R-210/R-211/R-212: botão "Comprar agora" (põe no carrinho com a quantidade exata e leva ao checkout, com aviso quando há outros itens), caixa de compra abaixo do cabeçalho e cabeçalho opaco: decisão, falhas e rollback | vivo |
| | [`UIUX_FINANCEIRO_CUSTOS.md`](03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md) | Financeiro e Custos no visual do painel (sem regra de dinheiro nova; soma do frete cobrado; leitura de Custos em serviço): impacto, falhas e rollback | referência |
| | [`UIUX_FRETE_MAIS_FACIL.md`](03-funcionalidades/UIUX_FRETE_MAIS_FACIL.md) | página de Frete na ordem em que as coisas acontecem (origem, Melhor Envio, tabela própria, teste), com exemplos e textos simples; nenhuma regra de frete muda: impacto, falhas e rollback | referência |
| | [`MANUTENCAO_CELULAR.md`](03-funcionalidades/MANUTENCAO_CELULAR.md) | R-228: `/manutencao` mais curta no celular (ordem nova, blocos recolhidos só no celular, "Antes e depois"), impacto, falhas e volta |
| | [`TRABALHOS_E_MANUTENCAO.md`](03-funcionalidades/TRABALHOS_E_MANUTENCAO.md) | tela "Trabalhos" (portfólio com fotos e vídeos de antes e depois) e `/manutencao` nova: modelo de dados, upload seguro, telas, rollback e decisões do dono | vivo |
| | [`VIDEO_NO_PRODUTO.md`](03-funcionalidades/VIDEO_NO_PRODUTO.md) | vídeo na galeria da página do produto (tabela `product_videos`, painel, rotas, limites, prova de que feed/JSON-LD/preço não mudam, rollback) |
| | [`GUIA_VIDEO_AO_ROLAR.md`](03-funcionalidades/GUIA_VIDEO_AO_ROLAR.md) | como preparar o vídeo (540 px, ~1 Mbps, sem som, 6 a 15 s) para a página Projetos; regras do `ScrollVideo` |
| **Pagamentos** | [`CHECKOUT_PRO.md`](04-pagamentos/CHECKOUT_PRO.md) | o único meio de pagamento: Checkout Pro (página do Mercado Pago), decisões e contratos K1–K8 | vivo — **fonte de verdade do pagamento** |
| | [`HOMOLOGACAO_R06.md`](04-pagamentos/HOMOLOGACAO_R06.md) | roteiro da homologação real com o Mercado Pago | vivo |
| | [`HOMOLOGACAO_LOCAL_RESULTADOS.md`](04-pagamentos/HOMOLOGACAO_LOCAL_RESULTADOS.md) | resultados da homologação local de 02/10 | histórico |
| | [`R-90_PEDIDO_SEM_SAIDA.md`](04-pagamentos/R-90_PEDIDO_SEM_SAIDA.md) | R-90: texto do painel para link vencido ou criação não confirmada ("cancelar e refazer") | vivo |
| | [`CP06_PREFERENCIA_400.md`](04-pagamentos/CP06_PREFERENCIA_400.md) | CP-06: a preferência do Checkout Pro recusada com HTTP 400 na compra-teste real (25/10/2026): exclusões de volta a só boleto, motivo do erro do MP gravado limpo na auditoria, o que acontece com o pedido `unknown` | vivo |
| | [`K1_K6_COMPROVADOS.md`](04-pagamentos/K1_K6_COMPROVADOS.md) | K1 e K6 comprovados com o Mercado Pago real (25/10/2026): buscas por referência consistentes; produção = `live_mode` true / `is_test` false | vivo |
| | [`CP07_SALDO_E_DEBITO.md`](04-pagamentos/CP07_SALDO_E_DEBITO.md) | CP-07: saldo do Mercado Pago e cartão de débito pagam o pedido (decisão do dono, 26/10/2026); pré-pago e Linha de Crédito seguem retidos; `held_method` já gravado é persistente | vivo |
| | [`R-89_SEM_SEGUNDA_COBRANCA.md`](04-pagamentos/R-89_SEM_SEGUNDA_COBRANCA.md) | R-89: com cobrança em andamento, a página do pedido não entrega o link do Mercado Pago ("se já pagou, não pague de novo") | vivo |
| | [`R-101_TEXTOS_PAINEL.md`](04-pagamentos/R-101_TEXTOS_PAINEL.md) | R-101: textos do painel — retida sem "registro manual", exceção do pedido cancelado com o caminho da devolução, linha neutra da sessão fora de "aguardando" | vivo |
| | [`LEMBRETE_PAGAMENTO.md`](04-pagamentos/LEMBRETE_PAGAMENTO.md) | lembrete de pagamento por e-mail, um só, ~10 min antes de a reserva vencer, só sem cobrança em andamento (R-119) | vivo |
| **Segurança** | [`SECURITY_BASELINE.md`](05-seguranca/SECURITY_BASELINE.md) · [`SECURITY_HARDENING_PLAN.md`](05-seguranca/SECURITY_HARDENING_PLAN.md) · [`THREAT_MODEL_ADMIN.md`](05-seguranca/THREAT_MODEL_ADMIN.md) | base, plano de endurecimento e modelo de ameaças | referência |
| | [`REVERSIBILITY_POLICY.md`](05-seguranca/REVERSIBILITY_POLICY.md) | ações irreversíveis do painel | vivo |
| | [`R-71_ACESSO_PEDIDO.md`](05-seguranca/R-71_ACESSO_PEDIDO.md) · [`SEC-01_ORCAMENTO_PUBLICO.md`](05-seguranca/SEC-01_ORCAMENTO_PUBLICO.md) · [`SEC-01B_ORCAMENTOS_POR_EMAIL.md`](05-seguranca/SEC-01B_ORCAMENTOS_POR_EMAIL.md) | correções de acesso público (pedido e orçamento) | referência |
| | [`R-33_R-57_IP_CONFIAVEL.md`](05-seguranca/R-33_R-57_IP_CONFIAVEL.md) | limites por IP só pela origem confiável (loja e login do painel) | referência |
| | [`R-87_PEDIDO_SEM_CONTA.md`](05-seguranca/R-87_PEDIDO_SEM_CONTA.md) | pedido feito sem entrar na conta: a conta nunca muda; cancelamento, troca e devolução pelo site sem conta (lei) | vivo |
| | [`R-104_CONTA_NAO_HERDA_DADOS.md`](05-seguranca/R-104_CONTA_NAO_HERDA_DADOS.md) | R-104: a conta nova não herda nome, telefone e CPF de quem comprou sem conta com o mesmo e-mail | vivo |
| | [`ALERTA_DINHEIRO_QUAL_PEDIDO.md`](05-seguranca/ALERTA_DINHEIRO_QUAL_PEDIDO.md) | M-2 da revisão do #86: o e-mail "atenção no dinheiro" diz QUAL pedido (número) e o botão abre o pedido, não o Centro de atenção; de onde vem o pedido, falhas e rollback. |
| | [`ALERTAS_SEGURANCA_EMAIL.md`](05-seguranca/ALERTAS_SEGURANCA_EMAIL.md) | R-23: alertas por e-mail ao dono (login errado, aparelho novo, estorno, dinheiro, papéis, dados da Empresa): detecção por varredura da auditoria, agrupada, mascarada | vivo |
| | [`R-103_DESISTENCIA_A_CAMINHO.md`](03-funcionalidades/R-103_DESISTENCIA_A_CAMINHO.md) | R-103: desistir pelo site com o pedido a caminho (vira devolução "pedida antes da entrega") | vivo |
| | [`R-52_PRODUCAO_SEM_POLITICA_IP.md`](05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md) | produção não sobe sem a política de IP (`CLIENT_IP_SOURCE`) | referência |
| | [`R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md`](05-seguranca/R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md) | texto de quem pediu o orçamento só depois do envio | referência |
| | [`R-88_TETO_TENTATIVAS_CODIGO.md`](05-seguranca/R-88_TETO_TENTATIVAS_CODIGO.md) | teto de tentativas erradas de código por e-mail e finalidade (24 h) | referência |
| | [`R-88_BOTAO_LIBERAR_CODIGOS.md`](05-seguranca/R-88_BOTAO_LIBERAR_CODIGOS.md) | botão "Liberar códigos deste e-mail" no painel (Atendimento): permissão, auditoria, cenários e rollback | referência |
| | [`R-99_CADASTRO_LOGIN_SEM_ORACULO.md`](05-seguranca/R-99_CADASTRO_LOGIN_SEM_ORACULO.md) | R-99: cadastro + login não revelam se um e-mail tem conta ou compra | vivo |
| | [`R-02_2FA_PAINEL.md`](05-seguranca/R-02_2FA_PAINEL.md) | verificação em duas etapas no painel (senha + código do celular), códigos de recuperação, sessão com prazo, aviso de aparelho novo e reautenticação nas ações críticas; R-125 (sessão antiga revivia) | vivo |
| | [`LOGIN_GOOGLE.md`](05-seguranca/LOGIN_GOOGLE.md) | "Entrar com o Google" na conta do cliente, atrás de uma chave desligada: fluxo, regras da conta (R-104/R-106 c), falhas, rollback; Apple planejada | vivo |
| | [`R-08_LGPD_DIREITOS_DO_TITULAR.md`](05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md) | LGPD (R-08): direitos do titular, guarda e exclusão por anonimização; PR-L1 (exportar), PR-L2 (anonimizar), PR-L3 (tela "Seus dados e privacidade"), revisões e riscos que ficam (R-138, R-140) | vivo |
| | [`R-08_L4_GUARDA_E_REGISTRO.md`](05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md) | LGPD PR-L4: prazos de guarda, limpeza automática (nasce em ensaio), registro dos pedidos de privacidade e teto de 12 meses do backup; R-139 | vivo |
| **Riscos e bugs** | [`RISK_REGISTER.md`](06-riscos-e-bugs/RISK_REGISTER.md) | riscos R-xx, severidade, evidência e próxima ação; resumo gerado por `pnpm risk:summary` | vivo — **fonte de verdade dos riscos** |
| | [`RESERVAS.md`](06-riscos-e-bugs/RESERVAS.md) | regra de numeração, blocos e reservas de R-xx/B-xx (próximo livre) | vivo — **só a coordenação edita** |
| | [`R-222_FORMULARIOS_REACT19.md`](06-riscos-e-bugs/R-222_FORMULARIOS_REACT19.md) | formulário que voltava ao valor inicial depois da resposta do servidor (React 19): defeito, tabela de todos os formulários, impacto, rollback | vivo |
| | [`BUG_TRIAGE.md`](06-riscos-e-bugs/BUG_TRIAGE.md) | bugs B-xx | vivo |
| | [`REVISAO_GERAL_2026-10-31.md`](06-riscos-e-bugs/REVISAO_GERAL_2026-10-31.md) | revisão geral independente de dinheiro, estoque e site inteiro (main `59a31be4`): achados R-176 – R-187 com cenário, prova e correção sugerida; o que foi conferido e está OK | registro (correções em andamento) |
| | [`BAIXOS_DINHEIRO_ACESSO.md`](06-riscos-e-bugs/BAIXOS_DINHEIRO_ACESSO.md) | PR dos baixos (parte 1): R-91, R-92, R-96, R-98 — cancelar × abrir Checkout Pro, notificação sem efeito, "Sair" e permissões, ordem de subida | vivo |
| | [`BAIXOS_TEXTOS_TESTES.md`](06-riscos-e-bugs/BAIXOS_TEXTOS_TESTES.md) | PR dos baixos (parte 2a): B7 (orçamento aberto no painel não grava fora da trava), textos e testes das revisões dos PRs #33, #36, #37, #47 | vivo |
| | [`BAIXOS_PARTE_3.md`](06-riscos-e-bugs/BAIXOS_PARTE_3.md) | baixos, parte 3: sobras das revisões de #43, #48, #49 e #54 e da revisão do #57 (rodada 1) e de #51, #52 e #53 (rodada 2) | vivo até o merge |
| | [`R-04_LINHAS_PARA_O_REGISTRO.md`](06-riscos-e-bugs/R-04_LINHAS_PARA_O_REGISTRO.md) | origem das linhas R-136 e R-137 (backup fora do PC) do `RISK_REGISTER.md`; o registro vence | histórico |
| **Lançamento** | [`LAUNCH_READINESS.md`](07-lancamento/LAUNCH_READINESS.md) | veredito e gates de lançamento (G-*) | vivo — **fonte de verdade da prontidão** |
| | [`PRODUCTION_ROLLOUT_PLAN.md`](07-lancamento/PRODUCTION_ROLLOUT_PLAN.md) | fases do lançamento | vivo |
| | [`R-141_PRISMA_MOTOR_IMAGEM.md`](07-lancamento/R-141_PRISMA_MOTOR_IMAGEM.md) | R-141: o Prisma sem motor na imagem `tools` (worker, backup, seed e prontidão parados em produção); correção no `Dockerfile` (openssl antes do `prisma generate`) e o smoke real das imagens (`scripts/ci/docker-image-smoke.sh`) | referência |
| | [`IMPLANTACAO_SERVIDOR.md`](07-lancamento/IMPLANTACAO_SERVIDOR.md) | instalação no VPS de produção (fase 0, fechada e sem indexação): endurecimento, Docker, deploy key só leitura, Cloudflare "Full (strict)" + nginx (IP real, senha de porta, noindex), `.env.production`, 1º administrador, comandos do dono com entrada escondida, atualização e rollback | vivo |
| | [`GUIA_BACKUP_GOOGLE_DRIVE.md`](07-lancamento/GUIA_BACKUP_GOOGLE_DRIVE.md) | **guia do dono**, clique a clique, para ligar o backup no Google Drive (R-04 §13): app OAuth `drive.file` publicado, `ops:backup-keygen` no pendrive, `ops:backup-gdrive-auth` (cria a pasta), as 6 chaves com `infinity-segredo`, `BACKUP_KEEP_MONTHLY='11'` e a declaração à mão, prova de restauração (`ops:backup-restore` + `ops:backup-proof`) e o que fazer se algo der errado | vivo |
| | [`GUIA_MELHOR_ENVIO.md`](07-lancamento/GUIA_MELHOR_ENVIO.md) | **guia do dono** para ligar a cotação de frete do Melhor Envio: token só com o escopo de cotar frete, `infinity-segredo ME_CLIENT_SECRET` e `ME_SANDBOX` → false, conferência e o que fazer se o token vazar | vivo |
| | [`GUIA_MERCADO_PAGO_PRODUCAO.md`](07-lancamento/GUIA_MERCADO_PAGO_PRODUCAO.md) | **guia do dono** para ligar o Mercado Pago de verdade (R-06): credenciais de produção e webhook no painel do MP, regra do Cloudflare, chaves com `infinity-segredo`, `infinity-pagamento homologacao/desligar`, compra-teste real de baixo valor com a loja fechada, estorno pelo painel do MP, o que anotar e o plano de volta | vivo |
| | [`R-83_R-86_BLOQUEIOS_PRODUCAO.md`](07-lancamento/R-83_R-86_BLOQUEIOS_PRODUCAO.md) | bloqueios de produção: prontidão (fiscal, backup, alertas, runtime), segredos na subida, `homologation` só no servidor de homologação | referência |
| | [`R-04_BACKUP_FORA_DO_PC.md`](07-lancamento/R-04_BACKUP_FORA_DO_PC.md) | R-04: backup cifrado fora do servidor (banco + arquivos), retenção, proteção do destino, restauração provada e o que falta ao dono | vivo |
| | [`NF_EMITIDA_A_MAO.md`](07-lancamento/NF_EMITIDA_A_MAO.md) | nota fiscal emitida à mão no lançamento (decisão do dono, 15/10/2026): trava `FISCAL` com declaração, R-39 e o gatilho que a faz voltar a travar | vivo |
| | [`ALERTA_NF_A_MAO_EMAIL.md`](05-seguranca/ALERTA_NF_A_MAO_EMAIL.md) | S-3 do #88: e-mail de alerta ao dono a cada declaração ou revogação da nota fiscal à mão (`ops:fiscal-declare`); depois do registro e fora dele, falha auditada. |
| | [`PLANO_DE_EMERGENCIA.md`](07-lancamento/PLANO_DE_EMERGENCIA.md) | o que fazer se alguém invadir a loja: derrubar todas as sessões, trocar senhas, girar segredos do Mercado Pago e do app (efeitos do R-77), revisar a auditoria, avisar clientes/ANPD | vivo |
| | [`MANUAL_DO_DONO.md`](07-lancamento/MANUAL_DO_DONO.md) | **manual do dono** (rascunho, atualizado em 18/10/2026): como fazer cada tarefa no painel, em linguagem simples — enviar pedido com etiqueta à mão, cancelar e estornar, devolução e arrependimento, orçamentos, atendimento e "Falar com o cliente", nota fiscal, segurança (verificação em duas etapas, alertas por e-mail, emergência), backup, faturamento e lucro, aviso de venda por e-mail | vivo |
| | [`PRIVACIDADE_TEXTO_PARA_PUBLICAR.md`](07-lancamento/PRIVACIDADE_TEXTO_PARA_PUBLICAR.md) | texto pronto da **política de privacidade** (LGPD parte 1, D-1 do dono) e o passo a passo de onde o dono publica (Painel → Políticas); parágrafos que dependem de código futuro ficam fora do texto | vivo |
| | [`GUIA_ENTRAR_COM_O_GOOGLE.md`](07-lancamento/GUIA_ENTRAR_COM_O_GOOGLE.md) | guia do dono, em linguagem simples: criar o cliente OAuth no Google Cloud (endereço exato de retorno), onde pôr o ID e a chave secreta (só no servidor), ligar `CUSTOMER_GOOGLE_SIGNIN`, testar e desligar; o parágrafo da política só entra com a chave ligada. |
| | [`POS_LANCAMENTO.md`](07-lancamento/POS_LANCAMENTO.md) | backlog pós-lançamento (decisões do dono para depois do lançamento): NF-e automática (Etapa 27); integração de etiqueta e rastreio com serviços de frete | vivo |
| | [`04-PLANO-IMPLEMENTACAO.md`](07-lancamento/04-PLANO-IMPLEMENTACAO.md) | plano original de 22 etapas | histórico |
| **Histórico das etapas** | [`DIARIO_CURRENT_STATE.md`](08-historico/DIARIO_CURRENT_STATE.md) · [`DIARIO_PROJECT_CONTEXT.md`](08-historico/DIARIO_PROJECT_CONTEXT.md) | **diários** até 07/12/2026: o `CURRENT_STATE` (cada PR, "CONCLUÍDO", fila de PRs de outubro, decisões de 10 a 16/10) e o `PROJECT_CONTEXT` (o que existe por etapa, §11b–§11w, e o histórico), movidos para cá **sem perder nenhuma linha** na faxina de 08/12/2026. PR novo atualiza a foto e acrescenta o histórico aqui | histórico (consulta) |
| | [`HANDOFF_24B3.md`](08-historico/HANDOFF_24B3.md) · [`HANDOFF_25.md`](08-historico/HANDOFF_25.md) · [`HANDOFF_26.md`](08-historico/HANDOFF_26.md) · [`HANDOFF_26A.md`](08-historico/HANDOFF_26A.md) · [`HANDOFF_26C.md`](08-historico/HANDOFF_26C.md) | o que cada etapa entregou, como foi provado e o que ficou pendente | histórico (consulta) |
| | [`HANDOFF_COORDENACAO.md`](08-historico/coordenacao/HANDOFF_COORDENACAO.md) · [`lista-aprovacoes.md`](08-historico/coordenacao/lista-aprovacoes.md) · [`HANDOFF_UIUX.md`](08-historico/coordenacao/HANDOFF_UIUX.md) · [`HANDOFF_UIUX_2.md`](08-historico/coordenacao/HANDOFF_UIUX_2.md) · [`HANDOFF_UIUX_EMAILS_ACHADOS.md`](08-historico/coordenacao/HANDOFF_UIUX_EMAILS_ACHADOS.md) · [`HANDOFF_ARQUITETO_2.md`](08-historico/coordenacao/HANDOFF_ARQUITETO_2.md) · [`impacto-acoes.md`](08-historico/coordenacao/impacto-acoes.md) | **Coordenação, 11 a 16/10/2026** (sanitizado: sem ids de sessão, links de artefatos nem caminhos locais): diário da coordenação, "sim" do dono, handoffs da UI/UX e do Arquiteto e o levantamento do painel de impacto | histórico (consulta) |
| **Operacional** | [`rollback/`](rollback/) | scripts de reversão de migration (usados por testes; não mover) | vivo |
| | [`evidence/`](evidence/) | evidências versionadas (logs sanitizados, antes/depois) | registro |

## Padrão dos documentos
- **Lugar:** cada documento fica na pasta da sua categoria. Documento novo entra na categoria certa e ganha uma linha nesta tabela.
- **Topo:** título (`# …`) e, logo abaixo, a linha de navegação `> [Índice da documentação](../README.md) › **Categoria**`.
- **Tipo:** *vivo* (atualizado a cada etapa), *referência* (muda quando a arquitetura muda), *histórico* (não se reescreve: só se
  acrescenta nota de atualização).
- **Foto × diário:** `PROJECT_CONTEXT.md` (raiz) e `CURRENT_STATE.md` são **fotos de hoje**, curtas: PR novo as **atualiza (substitui)**; o histórico vai para os diários em `08-historico/`. Nunca acrescentar "o que este PR fez" na foto.
- **Fonte de verdade:** um assunto tem um dono. Os outros documentos apontam para ele, não repetem.
- **Idioma:** português do Brasil; código, caminhos e identificadores podem ficar em inglês.
- **Links:** sempre relativos. `python3 scripts/dev/check-doc-links.py` confere todos (Markdown e menções `docs/…`); links quebrados = 0.
- **Mapa do código (graphify):** o mapa válido da `main` fica em `%USERPROFILE%\Downloads\infinity\graphify-main\graphify-out`; confira o "Built from commit" do `GRAPH_REPORT.md` antes de confiar (ver `CLAUDE.md`).

## Movimentos da reorganização (10/10/2026)
Os documentos saíram do topo de `docs/` para a pasta da categoria. Links e menções `docs/…` no repositório foram
atualizados, **exceto** nas migrations já aplicadas (`prisma/migrations/`) e em `docs/evidence/`, que são registro histórico
e não se reescrevem: lá, use esta tabela. `docs/rollback/` e `docs/evidence/` não mudaram de lugar. Única exceção, anterior à
reorganização (commit `3fd68c0`): em 5 logs de `docs/evidence/` (`a5-unknown-no-release/`, `checkout-pro-review/`,
`quote-review/`), caminhos locais da máquina de quem rodou (`/home/user/…`) viraram `<repo>`; nenhum outro conteúdo mudou.

Referências curtas antigas do tipo `docs/0N §x` (abreviações de `05-DADOS-PENDENTES.md`, `03-MODELO-DADOS.md` etc.) foram trocadas pelo caminho completo; o verificador recusa essa forma, que hoje se confunde com as pastas `0N-*`.

| Antes (no topo de `docs/`) | Agora |
|---|---|
| `00-RECONCILIACAO.md` | `docs/01-negocio-e-dados/00-RECONCILIACAO.md` |
| `01-ANALISE-DADOS.md` | `docs/01-negocio-e-dados/01-ANALISE-DADOS.md` |
| `02-ARQUITETURA.md` | `docs/02-arquitetura/02-ARQUITETURA.md` |
| `03-MODELO-DADOS.md` | `docs/02-arquitetura/03-MODELO-DADOS.md` |
| `04-PLANO-IMPLEMENTACAO.md` | `docs/07-lancamento/04-PLANO-IMPLEMENTACAO.md` |
| `05-DADOS-PENDENTES.md` | `docs/01-negocio-e-dados/05-DADOS-PENDENTES.md` |
| `06-PRINCIPIOS-UX.md` | `docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md` |
| `BUG_TRIAGE.md` | `docs/06-riscos-e-bugs/BUG_TRIAGE.md` |
| `CHECKOUT_PRO.md` | `docs/04-pagamentos/CHECKOUT_PRO.md` |
| `CORE_PLATFORM_MAP.md` | `docs/02-arquitetura/CORE_PLATFORM_MAP.md` |
| `CURRENT_STATE.md` | `docs/00-comece-aqui/CURRENT_STATE.md` |
| `HANDOFF_24B3.md` | `docs/08-historico/HANDOFF_24B3.md` |
| `HANDOFF_25.md` | `docs/08-historico/HANDOFF_25.md` |
| `HANDOFF_26.md` | `docs/08-historico/HANDOFF_26.md` |
| `HANDOFF_26A.md` | `docs/08-historico/HANDOFF_26A.md` |
| `HANDOFF_26C.md` | `docs/08-historico/HANDOFF_26C.md` |
| `HOMOLOGACAO_LOCAL_RESULTADOS.md` | `docs/04-pagamentos/HOMOLOGACAO_LOCAL_RESULTADOS.md` |
| `HOMOLOGACAO_R06.md` | `docs/04-pagamentos/HOMOLOGACAO_R06.md` |
| `LAUNCH_READINESS.md` | `docs/07-lancamento/LAUNCH_READINESS.md` |
| `NEXT_STEPS.md` | `docs/00-comece-aqui/NEXT_STEPS.md` |
| `ORCAMENTO_MANUTENCAO_UX.md` | `docs/03-funcionalidades/ORCAMENTO_MANUTENCAO_UX.md` |
| `PRODUCTION_ROLLOUT_PLAN.md` | `docs/07-lancamento/PRODUCTION_ROLLOUT_PLAN.md` |
| `R-33_R-57_IP_CONFIAVEL.md` | `docs/05-seguranca/R-33_R-57_IP_CONFIAVEL.md` |
| `R-71_ACESSO_PEDIDO.md` | `docs/05-seguranca/R-71_ACESSO_PEDIDO.md` |
| `R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md` | `docs/05-seguranca/R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md` |
| `REVERSIBILITY_POLICY.md` | `docs/05-seguranca/REVERSIBILITY_POLICY.md` |
| `RISK_REGISTER.md` | `docs/06-riscos-e-bugs/RISK_REGISTER.md` |
| `RODAR_LOCAL.md` | `docs/00-comece-aqui/RODAR_LOCAL.md` |
| `SEC-01B_ORCAMENTOS_POR_EMAIL.md` | `docs/05-seguranca/SEC-01B_ORCAMENTOS_POR_EMAIL.md` |
| `SEC-01_ORCAMENTO_PUBLICO.md` | `docs/05-seguranca/SEC-01_ORCAMENTO_PUBLICO.md` |
| `SECURITY_BASELINE.md` | `docs/05-seguranca/SECURITY_BASELINE.md` |
| `SECURITY_HARDENING_PLAN.md` | `docs/05-seguranca/SECURITY_HARDENING_PLAN.md` |
| `START_HERE.md` | `docs/00-comece-aqui/START_HERE.md` |
| `THREAT_MODEL_ADMIN.md` | `docs/05-seguranca/THREAT_MODEL_ADMIN.md` |
| `admin-estoque.md` | `docs/03-funcionalidades/admin-estoque.md` |
| `admin-precos.md` | `docs/03-funcionalidades/admin-precos.md` |
| `admin-produtos.md` | `docs/03-funcionalidades/admin-produtos.md` |
| `auth-admin.md` | `docs/03-funcionalidades/auth-admin.md` |
| `banco.md` | `docs/02-arquitetura/banco.md` |
| `carrinho.md` | `docs/03-funcionalidades/carrinho.md` |
| `loja-publica.md` | `docs/03-funcionalidades/loja-publica.md` |
| `seed.md` | `docs/02-arquitetura/seed.md` |
