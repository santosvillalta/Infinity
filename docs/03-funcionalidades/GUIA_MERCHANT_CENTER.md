# Guia do dono: Google Merchant Center, clique a clique

> Para o **dono da loja**. Objetivo: os produtos da Infinity aparecerem **de graça** no Google (aba *Shopping*, *Imagens* e blocos de produto), principalmente para quem busca
> pelo código da peça (MRV412, DH7512-S…). O arquivo de produtos da loja já existe no código (`/feeds/google-merchant.xml`, desenho em
> [`GOOGLE_MERCHANT_FEED.md`](GOOGLE_MERCHANT_FEED.md)). Aqui está o que **só você** pode fazer.
>
> **Regras de segurança:** nunca mande **senha, código de verificação, número de cartão ou chave** no chat. Se precisar mostrar uma tela, tire **captura** e esconda e-mails, telefones e endereços. Os nomes dos
> menus do Google mudam de lugar de vez em quando: se algo estiver diferente deste guia, mande uma captura e eu ajusto o passo.

## Antes de começar (confira os 4 itens)
1. **O arquivo está no ar.** Abra no navegador `https://infinityled.com.br/feeds/google-merchant.xml`. Deve aparecer um texto longo (XML) com os produtos. Confira 2 ou 3 preços ali com os da loja: **têm que ser iguais** (o arquivo repete o preço da página). Se aparecer "Feed indisponível" ou uma lista vazia, **pare** e avise.
2. **Use a conta Google da empresa** (a mesma do Search Console), de preferência uma só da loja.
3. **Search Console verificado** para `infinityled.com.br` (isso economiza o passo 3 abaixo). Se ainda não estiver: abra `search.google.com/search-console` com a conta da empresa → *Adicionar propriedade* → **Domínio** → `infinityled.com.br` → copie o texto `google-site-verification=…` → no Cloudflare: *DNS → Registros → Adicionar registro* → tipo **TXT**, nome `@`, conteúdo = o texto copiado → salvar → voltar e clicar **Verificar**. Depois, em *Sitemaps*, envie `sitemap.xml`.
4. **Confira o frete e a devolução da loja ANTES.** O Google vai repetir o que você disser; o cliente precisa encontrar o mesmo no site. Situação em 01/11/2026: a página de trocas já diz **7 dias corridos do recebimento, com postagem paga pela loja e valor integral devolvido, inclusive o frete**; a página de envio diz que o frete é **cotado por CEP pelo Melhor Envio** e **não** fala em frete grátis.
   - Painel → **Frete** (`/admin/frete`) → campo *Frete grátis a partir de (R$)*. Se estiver **vazio**, a loja **não** dá frete grátis, e você **não** pode anunciar "frete grátis" no Google. Desde o R-190 (01/11), o frete grátis fica na seção *Frete grátis* da mesma tela e vale para todas as opções (Melhor Envio e tabela), **com teto**: a partir do valor, a loja paga até o campo *A loja paga até (R$)* (hoje R$ 30,00); frete acima disso o cliente paga a diferença. **Atenção:** o Google mostraria "grátis" e o carrinho cobraria a diferença sempre que o frete passar do teto — então **não anuncie frete grátis sem limite** no Google (use só a tabela/valor do passo 5), a não ser que o dono decida pagar o frete inteiro.
   - Abra `https://infinityled.com.br/institucional/trocas` e leia: deve dizer **7 dias** e como a devolução funciona. O que você disser no Google tem que ser igual a essa página.
5. Tenha à mão as decisões marcadas **[a confirmar]**: frete abaixo de R$ 150, prazos de manuseio e entrega (passo 5).

## Passo 1 — Criar a conta
1. Abra `merchants.google.com` e entre com a conta da empresa. Clique em **Começar** (ou **Criar conta**).
2. **Nome da empresa:** `Infinity Technology`. **País:** Brasil. **Fuso horário:** Brasília.
3. **Endereço da empresa:** o Google pede um endereço comercial para verificar a empresa. Use o **endereço do CNPJ**. O dono aceitou (01/11/2026) que o endereço da empresa seja público ("pode ser o endereço da minha casa mesmo"); se a tela perguntar se pode mostrá-lo ao público, a escolha é sua — se preferir esconder, o Google aceita "negócio com área de atendimento". Se não houver essa opção, **pare e me mande a captura** antes de salvar.
4. Leia e aceite os **Termos de Serviço** (a aceitação é sua; eu não aceito por você).

## Passo 2 — Contato de atendimento
*Configurações → Informações da empresa → Atendimento ao cliente*: e-mail e telefone/WhatsApp **oficiais da loja** (os mesmos do site). O Google pode mostrá-los.

## Passo 3 — Confirmar que o site é seu
1. *Configurações → Informações da empresa → Site* (ou o aviso "Verifique e reivindique seu site"): digite `https://infinityled.com.br`.
2. Escolha **Search Console** (a mais simples, se o site já está verificado lá com a mesma conta) → **Reivindicar site**. Se pedir outro método, escolha **Etiqueta HTML ou registro DNS** e me mande o texto pedido (o texto, nunca a senha).
3. Quando aparecer **"Site reivindicado"**, está pronto.

## Passo 4 — Ligar as listagens gratuitas
*Crescimento → Gerenciar programas* (ou *Programas*) → **Listagens sem custo** (também chamada de "Listagens gratuitas") → **Começar** / **Ativar**. Leia os termos antes de aceitar.

## Passo 5 — Frete (dinheiro: confirme cada número)
*Configurações → Frete e devoluções → Frete → Adicionar serviço de frete*:
- **País:** Brasil. **Moeda:** BRL (R$). **Nome do serviço:** por exemplo "Entrega padrão".
- **Prazo de manuseio** (da compra até despachar): o prazo real da loja, em dias úteis — **[a confirmar]** com o que a loja cumpre.
- **Prazo de entrega** (transporte): em dias úteis, o que a loja informa na página de envio.
- **Tarifa por valor do pedido:**

| Valor do pedido | Frete |
|---|---|
| a partir de R$ 150,00 | **NÃO ANUNCIE "frete grátis" por enquanto.** Decisão do dono (01/11/2026): a loja paga **até R$ 30,00** do frete nos pedidos a partir do mínimo e o cliente paga a diferença (R-190, PR #208/#209). Antes do R-190 o frete grátis só existia na tabela própria, e o Melhor Envio vinha primeiro — por isso o teste do dono em 01/11 não mostrou grátis. **Só anuncie depois que o R-190 estiver no servidor e testado no carrinho**; e o texto tem de dizer "frete subsidiado em até R$ 30,00", não "grátis" sem limite. |
| abaixo de R$ 150,00 | **Varia por região** (resposta do dono, 01/11/2026) → use a **tabela por região** abaixo. Valores: **[a confirmar]** |

> **Frete acima de R$ 150 — decidido (01/11/2026), ainda NÃO implementado:** o dono escolheu aplicar o benefício também sobre a cotação do Melhor Envio: a loja paga **até R$ 30,00** de frete nos pedidos acima do mínimo e o cliente paga a diferença. Isso mexe em checkout e dinheiro, então é um PR próprio de outro Arquiteto (com revisão financeira). Em qualquer caso, o Google tem que mostrar o que o carrinho cobra.

**Tabela por região (preencha no Google *Frete → Tarifa por região/estado*):** o carrinho cota pelo CEP no Melhor Envio; para o Google, use o valor que o carrinho cobra, para um pedido típico (uma peça de uns 200 g), em cada região. Faça assim: no site, ponha um produto no carrinho, digite um CEP de cada região abaixo e anote o frete da opção **mais barata** que o carrinho mostrar.

| Região | CEP de teste (exemplo) | Frete que o carrinho mostrou (R$) |
|---|---|---|
| São Paulo capital | 01310-100 | **[a confirmar]** |
| Interior e litoral de SP | 13010-001 | **[a confirmar]** |
| Sudeste (RJ, MG, ES) | 20040-020 | **[a confirmar]** |
| Sul (PR, SC, RS) | 80010-000 | **[a confirmar]** |
| Centro-Oeste | 70040-010 | **[a confirmar]** |
| Nordeste | 40020-000 | **[a confirmar]** |
| Norte | 69005-010 | **[a confirmar]** |

Mande a tabela preenchida (ou a captura do carrinho) e eu confiro antes de você salvar no Google.

> O Google exige um valor fixo ou uma tabela; ele **não calcula pelo CEP** como o carrinho da loja. Se o valor do Google ficar diferente do frete que o carrinho cobra, o cliente vê um valor no Google e outro no site (**limitação conhecida**). Para diminuir a diferença, prefira uma **tabela por região** (o Google aceita) a um valor único, use valores **iguais** aos da opção mais barata do carrinho (nunca abaixo, para o cliente não pagar mais do que o Google mostrou), e **me mostre a tabela antes de salvar**.

## Passo 6 — Devolução (7 dias)
*Configurações → Frete e devoluções → Devoluções → Adicionar política de devolução*:
- **País:** Brasil. **Prazo para devolver:** **7 dias** (direito de arrependimento, Código de Defesa do Consumidor, art. 49).
- **Custo da devolução e quando o dinheiro volta:** devolução **sem custo para o cliente** (a loja paga a postagem), e o valor integral — inclusive o frete pago na compra — é devolvido **depois que o produto volta à loja e é conferido** (resposta do dono, 01/11/2026; a página `/institucional/trocas`, versão de 27/10/2026, diz "quando o produto voltar à loja, devolvemos o valor integral" e não menciona a conferência). Se o Google perguntar *quando* o reembolso é feito, escolha "depois de a loja receber o produto". **Sugestão (texto da página é seu, no painel Políticas):** acrescentar "e conferirmos que ele voltou em ordem" para a página dizer o mesmo que você pratica; para o arrependimento de 7 dias a lei é rígida — se quiser condicionar o estorno à conferência, confirme a redação com um contador ou advogado. Se o texto da página mudar, **a página vence**: ajuste aqui para ficar igual. Defeito/dano seguem a garantia (sem o prazo de 7 dias).
- **Link da política:** `https://infinityled.com.br/institucional/trocas`.
- Salve.

## Passo 7 — Enviar o arquivo de produtos
1. *Produtos → Feeds* (ou **Fontes de dados**) → **Adicionar fonte de dados** → **Adicionar produtos de um arquivo** (às vezes "Arquivo de produtos").
2. **Nome da fonte:** `Site Infinity`. **País de venda:** Brasil. **Idioma:** Português. **Destinos:** *Listagens sem custo* (e *Shopping*, se aparecer).
3. Forma de enviar: **Busca programada** (o Google busca sozinho todo dia).
4. **URL do arquivo:** `https://infinityled.com.br/feeds/google-merchant.xml`
5. **Frequência:** diária, de madrugada (por exemplo 3h), fuso **Brasília**. **Credenciais:** nenhuma (o arquivo é público).
6. Salve e clique em **Buscar agora** (*Fetch now*). Espere alguns minutos e abra o resultado: deve mostrar **quantos produtos foram lidos** e se houve erro.

> **Marca dos produtos sem marca:** decidido pelo dono em 01/11/2026 — o arquivo envia o **nome da loja** (`store.name`, hoje "Infinity Technology") como marca desses produtos (`brandFallback = store` em `config/seo-feed.ts`). O cadastro da loja não muda.

## Passo 8 — Ler o diagnóstico e corrigir
*Produtos → Diagnóstico* (ou *Todos os produtos* → filtro "Com problemas"). O que aparece e o que fazer:

| Aviso do Google | O que significa | Quem resolve |
|---|---|---|
| Falta o valor "marca" | produto sem marca | já resolvido: os produtos sem marca saem com o nome da loja como marca (decisão do dono, 01/11/2026). Se ainda reclamar, mande a captura |
| "GTIN ausente" | sem código de barras | já enviamos "sem GTIN" (`identifier_exists = no`); se ainda reclamar, me mande a captura |
| "Valor divergente (rastreamento da página): preço" | o preço do Google é diferente do da página | **me avise na hora** (captura); pode ser promoção que acabou: clique em *Buscar agora* |
| "Imagem pequena" ou "sem imagem" | foto ruim | **você** sobe foto maior (mínimo 800 px de largura) pelo painel |
| "Falta política de frete/devolução" | passos 5 ou 6 incompletos | **você** |
| Produto "Reprovado" por política | a página ou o arquivo descumpre alguma regra | mande a captura do motivo |

**Prazo:** a primeira análise do Google leva de 3 a 5 dias úteis. Enquanto estiver "Em análise", nada aparece — é normal.

## Passo 9 — Depois que estiver no ar
- **Mudou preço ou promoção?** O arquivo reflete em até 1 minuto, mas o Google lê 1 vez por dia: para acelerar, *Produtos → Feeds → Site Infinity → Buscar agora*.
- **Produto sem estoque** continua listado como "sem estoque". **Produto despublicado** sai do arquivo.
- **Produto novo:** entra sozinho no arquivo se estiver publicado, tiver **preço, foto e quantidade mínima 1**. Produtos só sob orçamento, sob encomenda ou vendidos só em quantidade mínima maior que 1 **ficam de fora de propósito** (o Google não tem como mostrar o preço certo).
- **Produtos em pacotes** (100, 500, 1.000 unidades) aparecem **com o pacote no nome** (ex.: "Pixel LED P3.9 — 100 unidades"). O pacote que aparece é o **primeiro da lista** (à venda e com preço): em *Produto → aba Venda*, use as **setas ↑ ↓** da coluna Ordem para pôr em cima o que você quer vender primeiro; ele ganha o selo "Aparece primeiro" (`OPCAO_PADRAO_PAINEL.md`).

## Como pausar tudo
*Produtos → Todos os produtos* → selecionar → **Pausar**; ou *Crescimento → Gerenciar programas → Listagens sem custo* → desativar. A loja continua funcionando normalmente.

## O que me mandar quando terminar
Capturas (sem dados pessoais) de: (1) o resultado do **Buscar agora** (quantos produtos foram lidos); (2) o **Diagnóstico**; (3) a tela de **Frete** e a de **Devolução** salvas. E o que falta **[a confirmar]**: (1) a tabela de frete por região do passo 5 (preenchida com o que o carrinho mostra); (2) prazo de manuseio e de entrega — a página de envio diz que a loja posta **em até 1 dia útil** depois da aprovação do pagamento, e o transporte é o do Melhor Envio mostrado no checkout; (3) **só depois que o subsídio de frete de até R$ 30,00 estiver no servidor e testado no carrinho**, avise para atualizarmos a linha de "a partir de R$ 150,00" (até lá, **não anunciar frete grátis**). (A devolução e a marca já estão decididas.)
