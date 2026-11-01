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
3. **Search Console já verificado** para `infinityled.com.br` (guia no `SEO_PLANO.md` §7-A). Isso economiza o passo 3 abaixo.
4. Tenha à mão as 3 decisões marcadas **[a confirmar]** na tabela do passo 5 (frete abaixo de R$ 150) e no passo 7 (marca dos produtos sem marca).

## Passo 1 — Criar a conta
1. Abra `merchants.google.com` e entre com a conta da empresa. Clique em **Começar** (ou **Criar conta**).
2. **Nome da empresa:** `Infinity Technology`. **País:** Brasil. **Fuso horário:** Brasília.
3. **Endereço da empresa:** o Google pede um endereço comercial para verificar a empresa. Use o **endereço do CNPJ**. Se a tela perguntar se pode mostrar o endereço ao público, **escolha não mostrar** (a rua é a sua casa). Se não houver essa opção, **pare e me mande a captura** antes de salvar.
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
| a partir de R$ 150,00 | **R$ 0,00 (grátis)** — decidido pelo dono |
| abaixo de R$ 150,00 | **[a confirmar]**: valor fixo (qual?) ou tabela por região |

> O Google exige um valor fixo ou tabela; ele **não calcula pelo CEP** como o carrinho da loja. Se o valor do Google ficar diferente do frete que o carrinho cobra, o cliente vê um valor no Google e outro no site. Por isso:
> use um valor **igual ou um pouco acima** do que o carrinho costuma cobrar abaixo de R$ 150 e me mostre a tabela antes de salvar.

## Passo 6 — Devolução (7 dias)
*Configurações → Frete e devoluções → Devoluções → Adicionar política de devolução*:
- **País:** Brasil. **Prazo para devolver:** **7 dias** (direito de arrependimento, Código de Defesa do Consumidor, art. 49).
- **Custo da devolução:** a lei coloca o custo da devolução por arrependimento na **loja**; marque como devolução **sem custo para o cliente**, a não ser que o dono tenha outra regra por escrito.
- **Link da política:** `https://infinityled.com.br/institucional/trocas`.
- Salve.

## Passo 7 — Enviar o arquivo de produtos
1. *Produtos → Feeds* (ou **Fontes de dados**) → **Adicionar fonte de dados** → **Adicionar produtos de um arquivo** (às vezes "Arquivo de produtos").
2. **Nome da fonte:** `Site Infinity`. **País de venda:** Brasil. **Idioma:** Português. **Destinos:** *Listagens sem custo* (e *Shopping*, se aparecer).
3. Forma de enviar: **Busca programada** (o Google busca sozinho todo dia).
4. **URL do arquivo:** `https://infinityled.com.br/feeds/google-merchant.xml`
5. **Frequência:** diária, de madrugada (por exemplo 3h), fuso **Brasília**. **Credenciais:** nenhuma (o arquivo é público).
6. Salve e clique em **Buscar agora** (*Fetch now*). Espere alguns minutos e abra o resultado: deve mostrar **quantos produtos foram lidos** e se houve erro.

> **[a confirmar] marca dos 4 produtos sem marca:** o Google exige marca. Hoje o arquivo **não** envia marca para esses 4 (`brandFallback = none`). Quando você autorizar usar o nome da loja como marca, eu troco **uma linha** (`config/seo-feed.ts`) e o Google passa a ver "Infinity Technology". Sem marca, o Google pode reprovar esses 4.

## Passo 8 — Ler o diagnóstico e corrigir
*Produtos → Diagnóstico* (ou *Todos os produtos* → filtro "Com problemas"). O que aparece e o que fazer:

| Aviso do Google | O que significa | Quem resolve |
|---|---|---|
| Falta o valor "marca" | produto sem marca | **você** autoriza o nome da loja como marca (passo 7); eu mudo a linha |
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
- **Produtos em pacotes** (100, 500, 1.000 unidades) aparecem **com o pacote no nome** (ex.: "Pixel LED P3.9 — 100 unidades"). O pacote que aparece é o que está como **padrão** no painel: deixe como padrão o que você quer vender.

## Como pausar tudo
*Produtos → Todos os produtos* → selecionar → **Pausar**; ou *Crescimento → Gerenciar programas → Listagens sem custo* → desativar. A loja continua funcionando normalmente.

## O que me mandar quando terminar
Capturas (sem dados pessoais) de: (1) o resultado do **Buscar agora** (quantos produtos foram lidos); (2) o **Diagnóstico**; (3) a tela de **Frete** e a de **Devolução** salvas. E as respostas **[a confirmar]**: frete abaixo de R$ 150, prazo de manuseio e entrega, e a marca dos 4 produtos sem marca.
