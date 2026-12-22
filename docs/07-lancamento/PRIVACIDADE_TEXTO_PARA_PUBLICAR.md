# Política de privacidade — texto pronto para publicar

> [Índice da documentação](../README.md) › **Lançamento**

> LGPD parte 1 (PR-L0), decisão D-1 do dono (19/10/2026): **o texto é escrito por nós** (LGPD art. 9º + o que o código faz de verdade) e o dono
> **aprova vendo a página**. Desenho e decisões: [`R-08_LGPD_DIREITOS_DO_TITULAR.md`](../05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md) (§8 e §12).
> Este arquivo **não grava nada na loja**: a política é conteúdo do banco, e quem publica é o dono, pelo painel.

## Antes de publicar: o que o sistema ainda NÃO faz
A política promete **prazos de guarda** (seção 6). Hoje **não existe** a limpeza automática por prazo (PR-L4) nem os comandos de exportar e de
anonimizar dados (`ops:privacy-export`, PR-L1, e `ops:privacy-anonymize`, PR-L2): o desenho do R-08 (§0) pede **exportar e anonimizar antes de abrir a
loja**. Por isso o texto da seção 7 **só promete o que já é verdade**: o pedido é **analisado e respondido em até 15 dias**, dizendo o que foi feito, o
que ficou guardado, por qual motivo e até quando. A promessa de **apagar ou anonimizar**, a de **mandar uma cópia** e a das **anotações internas no
arquivo** estão na seção "Para acrescentar depois" (no fim deste arquivo), cada uma com a condição para entrar. Por isso:
- **Não há forma segura de excluir à mão.** O pedido continua abrindo pelo e-mail da compra, o atendimento é imutável por regra do banco e o cadastro é
  protegido por chave estrangeira (R-08 §2.1 e §4.2). **Não apague nada no banco.** Se chegar um pedido de dados ou de exclusão antes das partes
  seguintes, **registre, responda em até 15 dias** (dizendo o que está em análise) e chame o técnico.
- Os prazos valem como regra da loja **desde a publicação**: o primeiro vence cerca de **6 meses depois** (cadastro de comprador sem conta e sem pedido pago).
  **O PR-L2 e o PR-L4 precisam estar no ar até lá: data-limite = data de publicação + 5 meses** (1 mês de folga), registrada em
  [`NEXT_STEPS.md`](../00-comece-aqui/NEXT_STEPS.md) (seção "LGPD"). Sem isso, a política passa a ser descumprida em silêncio. **Alternativa:** só publicar a
  política quando o PR-L1 e o PR-L2 estiverem no ar.
- Os parágrafos que dependem de coisas ainda não feitas **não estão no texto abaixo**: ficam na seção "Para acrescentar depois".

## Como publicar (passo a passo, no painel)
1. **Antes**, confira em **Dados da empresa** que estão preenchidos: razão social, CNPJ, endereço e **e-mail** (o quadro "Pedidos sobre os seus dados" da página
   usa o e-mail de Empresa; sem ele, a página diz "em configuração"). O **Status da loja** mostra o que falta.
2. **Copie** todo o texto do bloco abaixo (de "POLÍTICA DE PRIVACIDADE" até a última linha) para um **bloco de notas** e resolva ali cada `[PREENCHER: …]`
   (Ctrl+F "PREENCHER" até não achar mais): troque pelo dado real; onde o campo disser para apagar o parágrafo seguinte, apague o campo **e** o parágrafo
   (a menos que a condição já seja verdade).
3. Abra **Políticas** (grupo "Páginas do site") → **Política de privacidade (LGPD)**, **cole** o texto já resolvido e toque em **Salvar e publicar**
   (pede o código do celular, como em toda mudança de política). **O painel recusa salvar enquanto sobrar um `[PREENCHER`**, um `PREENCHER:` em maiúsculas em qualquer lugar ou uma linha que comece com `preencher:`, e, ao
   recusar, **o texto colado não fica na caixa**: por isso o passo 2 vem antes.
4. Toque em **Ver na loja** e confira a página `/institucional/privacidade`: o texto, o quadro **"Pedidos sobre os seus dados"** (com o e-mail da loja e
   o assunto "Privacidade", que o site monta sozinho) e a **escolha de estatística**. Confira também o aviso discreto na 1ª visita (janela anônima).
5. No **Status da loja**, o item **"Políticas publicadas (CDC/LGPD)"** deixa de listar "privacidade" em "faltam"; ele só fica **Pronto** quando **trocas e
   devoluções** e **envio** também estiverem publicadas.
6. **Recomendado:** o advogado dá uma lida antes de publicar (este texto não é parecer jurídico). A aprovação é sua.

## O texto (copie daqui)

```text
POLÍTICA DE PRIVACIDADE

Versão de [PREENCHER: data de publicação, ex.: 20/10/2026]

1. QUEM SOMOS

Esta loja é operada por [PREENCHER: razão social], CNPJ [PREENCHER: CNPJ], com endereço em [PREENCHER: endereço da empresa]. A empresa é a responsável pelos seus dados nesta loja (a "controladora", na linguagem da Lei Geral de Proteção de Dados, a LGPD).

Quem atende os pedidos sobre privacidade é [PREENCHER: nome de quem atende, o dono]. O contato é pelo e-mail que aparece no quadro "Pedidos sobre os seus dados", no fim desta página, com o assunto "Privacidade".

2. QUAIS DADOS COLETAMOS E PARA QUÊ

Compra: seu nome, e-mail, telefone, endereço de entrega, o nome de quem vai receber (se for outra pessoa), as observações que você escrever e, se você informar, CPF ou CNPJ. Usamos para receber o pedido, cobrar, entregar, emitir nota fiscal quando você pedir, avisar você sobre o pedido e atender você depois da compra.

Pagamento: o pagamento acontece na página do Mercado Pago. Nós não vemos nem guardamos o número do seu cartão; guardamos só o meio de pagamento (por exemplo, Pix ou, no cartão, a bandeira e os 4 últimos dígitos), as parcelas e o resultado do pagamento.

Atendimento, cancelamento e devolução: guardamos as conversas, o motivo do pedido, o texto e as fotos que você enviar.

Orçamento e manutenção: seu nome, e-mail, telefone, CPF ou CNPJ e empresa (se você informar), CEP, a mensagem e as fotos que você enviar.

Conta: e-mail, nome, telefone, o CPF ou CNPJ (se você informou numa compra), os endereços que você salvar e a senha (guardada de um jeito que ninguém consegue ler).

Carrinho: os itens e o CEP que você usa para calcular o frete.

Segurança: códigos de acesso enviados ao seu e-mail, o registro das tentativas e dos e-mails que a loja enviou (para quem e quando) e, se houver excesso de pedidos de orçamento, o IP de origem, para proteger a sua conta e o seu pedido contra uso indevido.

3. POR QUE PODEMOS USAR SEUS DADOS

Para cumprir a compra e a entrega (execução do contrato).
Para emitir nota fiscal e guardar os documentos da venda (obrigação legal, fiscal e de defesa do consumidor).
Para segurança, prevenção a fraude e estatística simples da loja (legítimo interesse, sempre com o mínimo de dados).
Para nos defendermos em reclamação ou processo (exercício regular de direitos).
Hoje não enviamos propaganda por e-mail e não vendemos os seus dados.

4. COM QUEM COMPARTILHAMOS

Mercado Pago: recebe o seu e-mail, o valor e a identificação do pedido para gerar a cobrança. Os dados do cartão e do pagamento você digita direto na página do Mercado Pago, que tem a política de privacidade dele.

Transportadora e Melhor Envio: para calcular o frete, o Melhor Envio recebe só o CEP de origem e o de destino e as medidas, o peso e o valor do pacote (para o seguro). Para entregar, quem leva o pacote (os Correios ou outra transportadora) recebe o seu nome, o endereço e, quando necessário, o telefone.

Resend: é o serviço que envia os e-mails da loja (códigos de acesso, avisos do pedido, atendimento). Recebe o seu e-mail e o texto do aviso.

ViaCEP: quando você digita um CEP (ou busca um endereço), o que você digitou vai ao ViaCEP para completar o endereço.

[PREENCHER: se o WhatsApp NÃO estiver preenchido em Dados da empresa (a loja não mostra o botão), apague este campo E o parágrafo seguinte; se estiver, apague só este campo.]
WhatsApp: se você falar com a gente pelo botão de WhatsApp da loja, a conversa acontece no WhatsApp, que é da Meta. O seu número e o que você escrever ficam com ele e conosco, e valem também as regras de privacidade dele. Não mande senha nem dados do cartão nessa conversa.

Hospedagem e cópias de segurança: o banco de dados e os arquivos ficam em [PREENCHER: nome do provedor de hospedagem]. As cópias de segurança vão, criptografadas, para [PREENCHER: nome do provedor do cofre de backup]; ele guarda o arquivo, mas não consegue ler o que há dentro.

[PREENCHER: se a inteligência artificial NÃO estiver ligada na loja, apague este campo E o parágrafo seguinte; se estiver ligada, troque "a Anthropic" pelo provedor que estiver ligado e apague só este campo.]
Inteligência artificial: quando usamos um serviço de inteligência artificial (a Anthropic, nos Estados Unidos) para ajudar a ler os números da loja, não enviamos o seu nome, e-mail, telefone, endereço nem pedido. Os termos de busca que entram nessa análise vão sem ligação com quem buscou, depois de uma limpeza que tenta tirar e-mails, telefones, CPF, CNPJ, links e números longos.

Autoridades: por lei, podemos ter de informar dados ao fisco ou à Justiça.

Fora do Brasil: o Resend fica nos Estados Unidos (e também, se estiverem ligados, o serviço de inteligência artificial e o WhatsApp, quando você o usa). [PREENCHER: se a hospedagem ou o cofre de backup ficarem fora do Brasil, diga o país aqui; senão, apague este campo.] Enviamos para fora só o que é necessário para o serviço funcionar.

5. COOKIES E ESTATÍSTICA

Usamos só cookies próprios. Necessários para a loja funcionar: o seu login (30 dias), o carrinho (30 dias), o acesso ao pedido ou ao orçamento que você abriu (de 24 horas a 90 dias) e a confirmação de e-mail (até 1 hora). De estatística, que você pode recusar: o código de visita (30 minutos) e o que guarda a sua escolha (1 ano). Não usamos cookies de propaganda nem de terceiros.

Estatística: para saber o que melhorar na loja, guardamos as páginas de produto, o carrinho e o checkout que foram vistos, as buscas feitas no site (depois de uma limpeza que tenta tirar e-mails, telefones, CPF e CNPJ), o tipo de aparelho (celular, tablet ou computador) e de onde a visita veio (por exemplo, um buscador). Isso fica ligado a um código aleatório de visita, que some depois de 30 minutos sem uso. Não guardamos o seu nome, o seu e-mail nem o seu IP nessa estatística. Se você fizer um pedido, a estatística dessa visita fica ligada ao pedido. Apagamos esses registros depois de 13 meses.

Você pode recusar a estatística quando quiser: pelo botão "Recusar estatística" do aviso da loja ou pelo quadro no fim desta página. Também respeitamos o sinal de privacidade do seu navegador (Global Privacy Control e Do Not Track). A sua escolha fica salva em um cookie por 1 ano.

Quando uma compra é paga, cancelada, devolvida ou estornada, a loja registra o fato para os relatórios (no caso da venda, os itens e a identificação do pedido). Isso acontece mesmo se você recusou a estatística, porque faz parte da venda e não da sua navegação; se você recusou antes de comprar, esse registro não fica ligado à sua visita.

6. POR QUANTO TEMPO GUARDAMOS

Pedido, pagamento, nota e documentos da venda: até o fim do 5º ano depois do ano da venda (por exemplo, uma venda de 2026 fica guardada até 31/12/2031), porque a lei fiscal e a de defesa do consumidor exigem. Depois disso, apagamos ou deixamos sem os seus dados.

Conversas de atendimento, cancelamentos e devoluções: 2 anos depois de encerrados.

Orçamentos que não viraram pedido (e as fotos): 12 meses depois de vencerem.

Cadastro de quem comprou sem criar conta e não teve pedido pago: 6 meses.

Estatística da navegação: 13 meses.

Registro de acesso: hoje não guardamos o IP de quando você entra na sua conta. Quando passarmos a guardar (o IP e a hora, por 6 meses, sob sigilo, como pede o Marco Civil da Internet, art. 15), avisaremos aqui antes de começar.

Se houver uma reclamação, uma devolução ou um processo em andamento, guardamos pelo tempo necessário para resolver.

7. SEUS DIREITOS E COMO PEDIR

Você pode pedir, de graça: saber se temos dados seus; ver os seus dados e receber uma cópia; corrigir dados errados; pedir que dados desnecessários sejam anonimizados, bloqueados ou apagados; levar os seus dados para outro serviço; saber com quem compartilhamos; e retirar um consentimento que tenha dado (hoje não pedimos consentimento para nada).

Como pedir: escreva para o e-mail do quadro "Pedidos sobre os seus dados", no fim desta página, com o assunto "Privacidade". Por segurança, respondemos só para o e-mail cadastrado e podemos mandar um código para confirmar que é você. Nunca pedimos a sua senha, foto de documento ou pagamento nesse contato.

O que fazemos com o pedido: analisamos e respondemos em até 15 dias, dizendo o que foi feito, o que ficou guardado, por qual motivo e até quando. O que a lei manda guardar (pedido, nota e pagamento) continua guardado até o prazo da seção 6.

Se você achar que não atendemos bem o seu pedido, pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD), em gov.br/anpd.

8. SEGURANÇA

As senhas são guardadas de um jeito que ninguém consegue ler. A loja usa conexão protegida (HTTPS). A nossa equipe entra no painel com verificação em duas etapas e só acessa o que o seu papel permite. As cópias de segurança guardadas fora do servidor são criptografadas. O que a equipe muda no painel fica registrado. Se houver um incidente de segurança que possa causar risco ou dano relevante, avisamos você e a ANPD no prazo da lei.

9. MUDANÇAS NESTA POLÍTICA

Podemos atualizar esta política. A data da versão está no começo; mudanças importantes serão avisadas aqui na loja.
```

## Para acrescentar depois (não entram no texto acima)
Cada parágrafo abaixo descreve algo que **ainda não existe**. Só entra na política (seção indicada) **depois** da condição, e o dono troca a data da versão.

| Quando | Onde entra | Parágrafo |
|---|---|---|
| A prontidão mostrar **`BACKUP_RETENTION_MAX` pronto** ("Backups guardados no máximo 12 meses"; D-11, G-18 — a trava existe desde o PR-L4: [`R-08_L4_GUARDA_E_REGISTRO.md`](../05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md) §4) | seção 6 | "Cópias de segurança: no máximo 12 meses." |
| A chave **`CUSTOMER_GOOGLE_SIGNIN` estiver ligada** (com o ID e a chave secreta do Google; passo a passo em [`GUIA_ENTRAR_COM_O_GOOGLE.md`](GUIA_ENTRAR_COM_O_GOOGLE.md)) — **só quando a chave for ligada**, e publicado **antes** de o app ser reiniciado com ela ligada (o botão fica público assim que ela liga) | seção 4, depois do ViaCEP (ou do WhatsApp, se houver); e, na seção 5, a frase do cookie | "Login com o Google: se você entrar com o Google, ele confirma o seu e-mail e nos envia esse e-mail e o seu nome (a tela do Google pode mostrar que ele também tem outros dados do seu perfil, como a foto e o idioma). Nós usamos e guardamos só o e-mail e o nome: não guardamos senha nem código de acesso do Google, e criamos a sua conta da loja só com esse e-mail e esse nome. O Google é responsável pelo que faz com os seus dados, conforme a política de privacidade dele, e fica fora do Brasil (Estados Unidos)." Na seção 5, acrescentar à lista dos cookies necessários "e o login com o Google (10 minutos)" e, na frase "Fora do Brasil", "o login com o Google" entre os serviços que ficam fora. Trocar a data da versão. |
| **Antes** de o técnico ligar `CUSTOMER_LOGIN_IP_LOG=on` (D-12; o código existe desde o PR-L4 e fica DESLIGADO até lá — a prontidão `CUSTOMER_LOGIN_IP` lembra): publique este parágrafo, troque a data da versão e **só depois** ligue a chave. Troca a frase "hoje não guardamos…" | seção 6 | "Registro de acesso: guardamos o IP e a hora em que você entra na sua conta por 6 meses, sob sigilo, como manda o Marco Civil da Internet (art. 15). Depois, apagamos." |
| O comando `ops:privacy-anonymize` existir e estiver provado (PR-L2; D-4) | seção 7, **no lugar** da frase "O que fazemos com o pedido" (a parte sobre o que a lei manda guardar continua) | "Exclusão: quando você pede para excluir, apagamos ou anonimizamos o que não precisamos mais guardar e respondemos dizendo o que foi apagado, o que ficou guardado, por qual motivo e até quando. O que a lei manda guardar (pedido, nota e pagamento) continua guardado até o prazo da seção 6." |
| O comando `ops:privacy-export` existir e estiver provado (PR-L1; D-15) — **e** a equipe ler o arquivo antes de enviar (as anotações internas podem ter dado de outra pessoa ou de fraude) | seção 7, depois de "Como pedir" | "Se você pedir uma cópia, mandamos um arquivo com os seus dados, num formato que dá para abrir e levar para outro serviço. Ele inclui as anotações internas que a nossa equipe fez sobre o seu pedido ou atendimento." |
| O **botão e o comando de exclusão** existirem (PR-L2 e PR-L3; D-4 e D-13) — depois da linha "Exclusão" acima | seção 7, depois de "Exclusão" | "Depois da exclusão, o que a lei manda guardar fica guardado só para a nossa equipe e, vencido o prazo, é anonimizado. Antes de excluir, esperamos 7 dias, e você pode desistir nesse prazo. Se houver pedido pago ainda não entregue (ou entregue há menos de 7 dias), pagamento ou estorno em andamento, pedimos para esperar terminar. Quem comprou sem conta também pode pedir." |

**Ponto para o dono decidir:** quanto tempo guardar os **registros de segurança** (auditoria do painel, e-mails enviados, tentativas e IP do pedido de orçamento). O desenho do R-08 (§2.1, G-16) mostra que hoje não têm prazo; a política só diz que existem.

## De onde vem cada frase (para quem revisa)
Cada afirmação foi conferida no código da `main` (`de49e2d`) e, depois, por uma revisão independente. Quem for revisar confere a linha da tabela, não o texto inteiro.

| Frase do texto | Onde está no código |
|---|---|
| Compra: nome, e-mail, telefone, endereço, quem recebe, observações, CPF/CNPJ **opcional** | `checkout.service.ts` (`document` opcional, linhas 41–48; `customerSnapshot`); `orders.shippingAddress` |
| Pagamento: o cartão é digitado no Mercado Pago; só o meio de pagamento (no cartão, a bandeira e os 4 últimos dígitos), as parcelas e o resultado ficam | `Payment.cardBrand`/`cardLast4` (copiados da consulta ao Mercado Pago em `payments.service.ts`; o cliente os vê como "cartão final NNNN" em `payment-box.tsx`); Checkout Pro (`mercadopago-checkout-pro.ts`: a preferência leva só **um item com o total do pedido**, a referência e o **e-mail** do comprador); `checkout-charges.service.ts` (grava o meio de pagamento e as parcelas). A cobrança direta (cartão com nome e CPF/CNPJ do pagador, `mercadopago-gateway.ts`) está **desligada** (`payments.service.ts`): se for ligada um dia, a política precisa mudar |
| Atendimento, orçamento, pós-venda e fotos | `support_messages`, `quotes`, `quote_attachments`, `after_sales_requests` (R-08 §2.1) |
| Senha ilegível | `customers.passwordHash` (Argon2id; nunca a senha) |
| Carrinho: itens e CEP | `carts.shippingZip` |
| Segurança: códigos, tentativas, e-mails enviados, IP no limite de orçamentos | `customer_access_codes`; `audit_logs` (`email.sent.*`, `quote.request.rate_limited`, que guarda o IP) |
| Melhor Envio: CEPs, medidas, peso e valor | `melhorenvio-provider.ts` (inclui `insurance_value`); o sistema não compra etiqueta (R-08 §2.4) |
| Resend envia os e-mails | `resend-sender.ts`, `notifications.service.ts` (R-08 §2.4: EUA) |
| ViaCEP | `viacep-provider.ts` (R-08 §2.4) |
| WhatsApp (da Meta): o botão da loja abre uma conversa lá; só existe com o número preenchido em Dados da empresa | `settings/store-contact.ts` (`whatsappUrl`, `https://wa.me/…`; `null` sem número), `whatsapp-fab.tsx`; o Manual manda pedir nota por lá |
| Seção 7 só promete "analisar e responder em até 15 dias" (não apagar nem mandar cópia) | não existem `ops:privacy-export` (PR-L1) nem `ops:privacy-anonymize` (PR-L2); as promessas ficam em "Para acrescentar depois" |
| IA: nenhum dado de cliente; busca saneada | `context-builder.ts`; `sanitize.ts` (`sanitizeQueryForAnalytics`: link, e-mail, CPF/CNPJ, telefone, número longo); só existe com `AI_PROVIDER` ligado (`provider.ts`) |
| Cookies e prazos (login 30 d, carrinho 30 d, pedido 90 d, orçamento 24 h, confirmação 60 min; o de 10 min do Google só entra com a chave ligada) | `config/customer-account.ts`; `cart.session.ts` |
| Estatística: páginas, busca saneada, aparelho, origem, sessão de 30 min, sem nome/e-mail/IP, ligada ao pedido quando há pedido, 13 meses, GPC/DNT | `analytics/collect.ts` (`order_placed` grava sessão e pedido; `purgeOldEvents` 13 meses; `deviceOf`, `sourceOf`); `session.ts` (30 min); `search-events.ts` |
| "Recusar estatística" e o cookie de 1 ano | `analytics/stats-choice.ts`, `estatistica/actions.ts` (este PR) |
| Fato da compra/cancelamento/devolução/estorno registrado mesmo recusando | `recordPurchase` e os eventos do servidor sem contexto de navegador (`cancellation.service.ts`, `refunds.service.ts`, `returns.service.ts`, `tracking.service.ts`) |
| Prazos 5 anos / 2 anos / 12 meses / 6 meses | decisões D-3 e D-6 (R-08 §8); a limpeza automática é o job `privacy-retention` do PR-L4 (`privacy-retention.service.ts`; cada prazo com 7 dias de folga — [`R-08_L4_GUARDA_E_REGISTRO.md`](../05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md) §2). Pedido e nota: o job anonimiza a foto do cliente, o endereço e as notas e apaga os documentos; "cancelamentos e devoluções": o texto e as fotos do cliente saem em 2 anos, a devolução e o estorno ficam com o pedido (5 anos) |
| Equipe: 2 etapas, papéis, auditoria; cópias fora do servidor criptografadas | R-02 (2FA), `config/roles.ts`, `audit_logs`, R-04 (backup; o `ops:backup` local gera um dump em claro: por isso "fora do servidor") |
