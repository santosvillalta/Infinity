# 05 — Dados pendentes

> [Índice da documentação](../README.md) › **Negócio e dados**

> Registro único do que ainda precisa ser fornecido pelo Eduardo. Nada aqui foi inventado; cada linha diz o placeholder usado, o que está bloqueado e o provisório (quando é seguro continuar). Atualizado a cada etapa.

Classes: `DEV` necessária para desenvolver · `ATIVAÇÃO` para ativar produto · `CHECKOUT` para comprar · `PRODUÇÃO` para publicar · `FUTURA` opcional. **Nenhuma pendência é classe DEV.**

## A. Bloqueia funcionalidade em produção (mas não a implementação)

| # | Classe | Informação | Placeholder / onde | Por que precisa | Provisório |
|---|---|---|---|---|---|
| A1 | CHECKOUT | CEP de origem dos envios | `settings.store.origin_zip = "[CONFIGURAR_CEP_ORIGEM]"` | cotação de frete | Cotação usa o placeholder e o painel exibe alerta; testes usam CEP fictício apenas em sandbox |
| A2 | ATIVAÇÃO | Peso e dimensões (por unidade base) dos 14 produtos + dimensões das embalagens e regra de empacotamento | `products.weight_grams/…_mm = NULL`; `config/shipping.ts: packaging = [CONFIGURAR_EMBALAGENS]` | frete; produto não pode ser ativado para venda direta sem isso | Produtos ficam `draft`; venda por orçamento continua possível |
| A3 | CHECKOUT | Credenciais Mercado Pago (Public Key, Access Token — teste e produção; secret de webhook) | `.env: MP_PUBLIC_KEY, MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET` | pagamento | Sandbox com credenciais de teste geradas na conta de desenvolvedor |
| A4 | CHECKOUT | Credenciais Melhor Envio (client id/secret, conta) | `.env: ME_CLIENT_ID, ME_CLIENT_SECRET` | cotação real | Sandbox do Melhor Envio; tabela interna como fallback |
| A5 | PRODUÇÃO | Número do WhatsApp comercial | `settings.store.whatsapp_number = "[CONFIGURAR_WHATSAPP]"` | botão flutuante, orçamento | Botão renderiza desabilitado com aviso no painel |
| A6 | PRODUÇÃO | Domínio | `.env: NEXT_PUBLIC_SITE_URL` | SEO, cookies, e-mail, webhooks | `http://localhost:3000` / URL de preview |
| A7 | PRODUÇÃO | E-mail remetente e provedor confirmado | `.env: EMAIL_FROM, RESEND_API_KEY` | e-mails transacionais | Adapter `console` em dev (loga o e-mail) |
| A8 | ATIVAÇÃO | Estoque físico real por produto | `inventory_movements` vazio | disponibilidade | Zero; estoque visível no ML **não** é importado como real |

## B. Dados do catálogo

| # | Classe | Informação | Placeholder | Provisório |
|---|---|---|---|---|
| B1 | ATIVAÇÃO | Títulos completos dos anúncios cortados: "500 Un Pixel/Lâmpada P5…", "500 Un Pixel/Lâmpada P3…", "Kit PCB P3.9 para Manutenção + …" | `listing.title_incomplete = true`; `products.name = "[TITULO_INCOMPLETO] …"` | Produtos `draft`; virá da exportação/API do ML |
| B2 | ATIVAÇÃO | "DH" é Dahua ou Novastar (títulos dizem "Novastar DH7508 / Nova Star DH7512") | `brand = [CONFIRMAR_MARCA_DH]` | SKU sem marca (`RCV-DH7508`) |
| B3 | ATIVAÇÃO | "Pixel P3.9 Indoor 1.000 unidades" é produto distinto do outdoor? | `[CONFIRMAR_PIXEL_INDOOR_DISTINTO]` | Dois produtos separados |
| B4 | ATIVAÇÃO | "500 Un Pixel/Lâmpada P3…" é P3.9 outdoor? | `[CONFIRMAR_PIXEL_500]` | Oferta 500 criada em `PIX-P39-OUT` marcada `unconfirmed` |
| B5 | ATIVAÇÃO | Composição do Kit Manutenção P3.9 | `[CONFIRMAR_BOM_KIT_MANUT_P39]` | Bundle sem `bundle_items`; custo/estoque NULL |
| B6 | ATIVAÇÃO | Composição do "Kit PCB P3.9 para Manutenção + …" | `[CONFIRMAR_BOM_KIT_PCB_P39]` | idem |
| B7 | ATIVAÇÃO | Qual placa compõe o Kit 10 Receiving Cards (DH7508? DH7512?) | `[CONFIRMAR_COMPOSICAO_KIT_RCV10]` | idem |
| B8 | ATIVAÇÃO | Part number / especificação do "CI/IC Circuito Integrado" | `[CONFIRMAR_PART_NUMBER_CI]` | SKU `CI-PENDENTE` |
| B9 | FUTURA | Custos dos **7 produtos simples** sem custo (P2.9 PCB, pixels P2.9/P5/P3.9 indoor, DH7512, MRV412, CI); os 3 bundles derivam custo da BOM (total 10 sem custo — ver R1) | `product_costs` ausente | Vendem; margem NULL + alerta "sem custo" |
| B10 | ATIVAÇÃO | Confirmação dos SKUs canônicos propostos (`01-ANALISE-DADOS.md` §3) | — | Usados como proposta; aliases garantem retrocompatibilidade |
| B11 | FUTURA | Anúncio "P2.9 PCB" com SKU `P3.9`: corrigir no ML? | `listing.sku_mismatch = true` | Sinalizado no painel |
| B12 | ATIVAÇÃO | Fotos originais, descrições completas, especificações técnicas | `product_images` vazio; `description_html = "[CONFIGURAR_DESCRICAO]"` | `draft` |
| B13 | ATIVAÇÃO | Preço de venda **no site** (pode diferir do ML, que embute ~16 % de tarifa) | `channel_prices(site)` = preço ML atual como ponto de partida, marcado `needs_review` | Painel exibe margem estimada para ajuste |
| B14 | ATIVAÇÃO | Categoria/subcategoria de cada produto | proposta no seed | Revisar no painel |
| B15 | ATIVAÇÃO | Confirmar que `8806096037775` (kit 100) e "Kit 1.000 Un-pixel P3.9 Outdoor" são o **mesmo** produto (`PIX-P39-OUT`) em packs diferentes — define se há 4 ou 5 produtos com custo (R1) | `product_aliases.status = pending_confirmation` | Tratados como um produto; contagem sem custo = 10 |

## C. Empresa, políticas e fiscal

| # | Classe | Informação | Placeholder | Provisório |
|---|---|---|---|---|
| C1 | PRODUÇÃO | Razão social, CNPJ, endereço completo | `settings.store.*` = `[CONFIGURAR_EMPRESA]` | Rodapé mostra só "Infinity Technology" |
| C2 | PRODUÇÃO | Logo e identidade visual | `[CONFIGURAR_LOGO]` | Wordmark tipográfico provisório |
| C3 | PRODUÇÃO | Textos de garantia, troca/devolução, envio, privacidade, termos | `settings.policies.* = [CONFIGURAR_POLITICA_*]` | Rascunhos baseados no CDC (7 dias arrependimento; 90 dias garantia legal) **marcados como rascunho para revisão jurídica** |
| C4 | CHECKOUT | Prazo de despacho padrão | `settings.shipping.default_lead_time_days = [CONFIGURAR_PRAZO_DESPACHO]` | 2 dias úteis, marcado provisório |
| C5 | FUTURA | Regime tributário atual e alíquota; previsão de sair do MEI | `settings.finance.tax_regime = "MEI"`, `tax_rate = 0` (da planilha) | Como na planilha; alterável no painel |
| C6 | FUTURA | Retirada em loja: endereço e horário | `settings.store.pickup_address = [CONFIGURAR_RETIRADA]` | `PickupProvider` desabilitado até preencher |
| C7 | FUTURA | Dados para NF-e (Fase 3) | — | fora do MVP |
| C8 | FUTURA | Data real de início de vigência dos 4 custos da planilha | `product_costs.valid_from = 2026-08-30` (primeira venda) com nota | Vigência mínima evidenciada (R13) |
| D-9 | FUTURA | Estratégia de preço unitário: precedência estrita (padrão) ou menor preço vence | `config/pricing.ts: strategy` | `strict_precedence` (R11) |
| B16 | ATIVAÇÃO | **Preço de venda do site por oferta** — nunca copiado do ML | `channel_prices(site)` vazio | Produto não ativa sem preço; ML visível só como referência (R12) |

## D. Contas de terceiros a criar/autorizar

| # | Conta | Uso |
|---|---|---|
| D1 | Aplicação no painel de desenvolvedor do Mercado Pago (webhook URL + secret) | Etapa 14 |
| D2 | Conta e app OAuth no Melhor Envio (sandbox e produção) | Etapa 13 |
| D3 | Aplicação Mercado Livre (client id/secret) | Etapa 20 |
| D4 | Cloudflare R2 (ou outro S3) | Etapa 7 |
| D5 | Resend (ou outro provedor) + DNS do domínio | Etapa 15 |
| D6 | Hospedagem + Postgres | Etapa 22 |
| D7 | GA4 / Search Console / Meta Pixel (opcionais) | Etapa 19 |

## E. Materiais que não chegaram nesta rodada

- Os **prints em imagem** da loja ML (só a tabela transcrita foi recebida) e o `01-analise-planilhas.pdf` citado no briefing (era a v1 gerada aqui; foi substituída por `01-ANALISE-DADOS.md`). Se os prints forem enviados, os campos B1–B8 podem ser parcialmente resolvidos.
