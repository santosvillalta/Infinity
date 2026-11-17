# Guia do dono — medir as vendas dos anúncios do Google

> [Índice da documentação](../README.md) › Funcionalidades · Técnico por trás: [`MEDICAO_ANUNCIOS_GOOGLE.md`](MEDICAO_ANUNCIOS_GOOGLE.md) (R-220)
> Para quem não é técnico. Tudo isto fica **desligado** até você colar o código no painel. Os nomes dos menus do Google mudam de vez em quando:
> se algo não estiver igual, procure pelo mesmo nome na busca do Google Ads ou me peça uma captura.

## Antes de começar (nesta ordem)
1. **Cole a frase na Política de privacidade** — arquivo `privacidade-cookies-anuncios.txt` (pasta `coordenacao\politicas\pronto-para-colar`). Painel › Políticas › Privacidade. **Sem isso, não ligue.**
2. Ter uma conta no **Google Ads** (ads.google.com) e a conta do **Merchant Center** (a loja já tem, produtos aprovados).

## Parte A — Ligar o Merchant Center ao Google Ads (uma vez)
Isto deixa o Google Ads usar os seus produtos nos anúncios do Shopping.
1. No **Merchant Center** (merchants.google.com) abra **Configurações (ícone de engrenagem) › Contas vinculadas** (ou "Programas e serviços › Google Ads").
2. Em **Google Ads** clique em **Vincular** e informe o **ID do cliente** da sua conta do Google Ads (10 números, no canto de cima do Google Ads, assim: 123-456-7890).
3. No **Google Ads**, abra **Ferramentas › Contas vinculadas › Merchant Center** e **Aprove** o pedido.
4. Pronto quando o Google Ads mostrar "Vinculado".

## Parte B — Criar a "conversão de compra" e pegar o código e o rótulo
1. No Google Ads: **Metas › Conversões › Resumo › + Nova ação de conversão**.
2. Escolha **Site** e digite o endereço **https://infinityled.com.br** › **Verificar**. (Se pedir para "Adicionar uma tag", escolha **Configurar manualmente**: a loja já cuida disso.)
3. **Adicionar uma ação de conversão manualmente**. Preencha: Meta/categoria **Compra**; Nome **Compra no site**; Valor **Usar valores diferentes para cada conversão** (a loja manda o valor de cada venda); Contagem **Uma** (uma venda por clique); Janela de conversão deixe o padrão (30 dias). **Conversão avançada: deixe DESLIGADA** (a loja não envia dados pessoais).
4. Clique **Criar e continuar** e **Concluído**. Na tela da instalação, escolha **Usar o Google Tag (gtag.js)** e **Instalar a tag você mesmo**.
5. Vai aparecer um pedaço de código com a linha parecida com `gtag('config', 'AW-123456789');` e outra `'send_to': 'AW-123456789/AbCdEfGh123'`.
   - **Código de conversão** = `AW-123456789` (começa com AW-).
   - **Rótulo** = o que vem **depois da barra**: `AbCdEfGh123`.
6. **Copie só esses dois** (sem aspas). Não cole o código inteiro.

## Parte C — Colar no painel da loja
1. Painel › **Integrações** › seção **Anúncios do Google (medir as vendas)**.
2. Cole o **Código de conversão** (AW-…) e o **Rótulo**. Digite o **código de 6 dígitos do aplicativo do celular** (ligar ou trocar o código sempre pede) e clique **Salvar (ligar ou trocar)**. O painel confere o formato; se estiver errado, diz o que ajustar.
3. A seção passa a dizer **"Ligada"**. A partir daí a loja mostra a **faixa de cookies** (Aceitar / Recusar).
4. **Não pule a Parte D** (conferir o Google Ads) antes de anunciar.

## Parte D — Conferir que o Google Ads NÃO lê dados pessoais (importante)
Algumas opções ficam **dentro do Google Ads**, não do site, e podem fazer o Google ler e-mail e telefone das páginas **mesmo que a loja não os envie**. Deixe todas **DESLIGADAS**:
1. Google Ads › **Metas › Conversões › Configurações** (ou "Configurações" da meta): em **Conversões otimizadas** (em inglês, *enhanced conversions*) deixe **desativado** — tanto "para a Web" quanto "para leads". Se tiver um método de configuração "automático" ou "do Google Tag", **não escolha**.
2. Na mesma tela, **não ative** "Coleta de dados fornecidos pelo usuário" (*user-provided data*) e **não aceite** os "Termos de dados de clientes".
3. **Não crie listas de remarketing / públicos** nesta etapa: a loja só autoriza o Google a **medir vendas**, não a personalizar anúncios por quem visitou (esses sinais ficam negados).
4. Se um dia quiser ligar qualquer uma dessas, **avise antes**: a política de privacidade e a faixa de cookies precisam mudar primeiro (é lei, não opção).
5. Se não achar o menu (o Google muda os nomes), mande uma captura da tela de Conversões e eu confiro.
6. **Conferir o clique do anúncio no Tag Assistant** (tagassistant.google.com, grátis): abra a loja clicando num anúncio de teste (ou por um endereço com `?gclid=teste123` no fim), aceite a faixa de cookies e veja se a etiqueta **AW-…** dispara e se, nos cookies do navegador, aparece o `_gcl_aw` com o código do clique. A loja manda ao Google o endereço **sem o que vem depois do "?"**; o Google lê o código do clique do endereço real da página, mas essa conferência precisa ser feita **uma vez antes de gastar com anúncio**. Se o `_gcl_aw` não aparecer, me avise antes de anunciar.

## Como testar sem gastar nada
1. Abra a loja numa **janela anônima**: a faixa de cookies aparece. Clique **Aceitar**.
2. Faça uma compra de teste (ou use uma venda real sua). Na página do pedido o Google recebe a venda **uma vez** (recarregar não conta de novo).
3. No Google Ads, **Metas › Conversões**: a ação "Compra no site" pode demorar **até 24 horas** para sair de "Sem atividade recente" para "Registrando". Isso é normal.
4. Se a venda de teste não aparecer em 1 dia, me avise: eu confiro o código e o rótulo (não precisa me mandar senha de nada).

## Para desligar (a qualquer hora, sem ninguém publicar nada)
Painel › Integrações › Anúncios do Google: clique em **Desligar a medição** (não pede o código do celular). A faixa de cookies e o Google somem na hora.

## O que a medição NÃO faz (para você saber o que esperar)
- Só mede quem **clicou no anúncio e aceitou** a faixa de cookies **na mesma visita**. Quem recusar ou ignorar a faixa não aparece nos números (é o jeito legal de fazer, pela LGPD). Os números vão **subestimar** as vendas dos anúncios; use como direção, não como contabilidade.
- Não manda nome, e-mail, telefone, CPF nem endereço. Só valor dos produtos (sem frete), reais e um código embaralhado do pedido. O Google só é carregado nas páginas de **vitrine, produto, categoria, busca, carrinho e do pedido** (nunca no checkout, na conta ou em links de e-mail), e a página é informada **sem o que vem depois do "?"** e sem o número do pedido.
- O que vale só se você mantiver a **Parte D** (opções do Google Ads desligadas).
- Se uma venda for estornada depois, ela **continua contada** no Google (ajuste fica para depois do lançamento).
- Gastar com anúncio é decisão sua, dentro do Google Ads; esta etapa só liga a medição. Comece com orçamento pequeno e olhe os resultados depois de uma ou duas semanas.
