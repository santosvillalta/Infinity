# Guia do dono: ligar o "Entrar com o Google" (criar o cliente no Google Cloud)

> [Índice da documentação](../README.md) › **Lançamento** · como o recurso funciona por dentro: [`LOGIN_GOOGLE.md`](../05-seguranca/LOGIN_GOOGLE.md) · Manual: [capítulo 13](MANUAL_DO_DONO.md#13-ligar-o-entrar-com-o-google-uma-vez)

O botão **"Entrar com o Google"** já existe no site (telas "Minha conta" e "Criar conta"), mas está **desligado**. Quem entra com ele não precisa criar senha: o Google confirma o
e-mail e a loja **usa e guarda só o e-mail e o nome** (a tela do Google pode mostrar à pessoa outros dados do perfil, como a foto; a loja não os usa nem guarda). Comprar sem conta e entrar com e-mail e senha continuam como são. Ligar **não custa nada** (o login com o Google é gratuito).

> **NÃO LIGUE A CHAVE AINDA.** A auditoria de segurança de 23/10/2026 achou um ponto a corrigir **no código** antes de ligar (item "M-1"): o Google garante que o e-mail era da pessoa **quando ela criou a conta Google**.
> Em e-mail de empresa ou de domínio próprio que mudou de dono (um ex-funcionário, um domínio vencido), quem tinha o endereço antes poderia entrar na conta da loja de quem ficou com ele; com `@gmail.com` isso
> não acontece. A correção está num **PR de código à parte** (a coordenação avisa quando entrar). **Só ligue `CUSTOMER_GOOGLE_SIGNIN` (Parte 2) depois dessa correção estar na versão que está no ar.**
> **O que a correção faz:** se o e-mail **não é do Gmail** (`@gmail.com` ou `@googlemail.com`), o "Entrar com o Google" não entra direto — nem para criar a conta: a loja manda um **código de 6 dígitos para o próprio e-mail** e só abre (ou cria) a conta com ele (quem
> perdeu o endereço não recebe o código). Com Gmail, continua entrando direto. Na primeira vez que uma conta antiga entra pelo Google, a loja manda um aviso para o e-mail dela.
> Com a correção, a prontidão também **trava** se a chave estiver ligada e a política publicada não citar o Google.
> A **Parte 1 (Google Cloud) pode ser feita já**. A decisão de aceitar ou não o risco que restar (registrado como R-116) é **sua**.

Este guia é para **você, dono**, que não precisa entender de programação. Você faz a parte do Google (cerca de 30 minutos); **o técnico** que cuida do servidor faz a parte do
servidor (5 minutos). **Nunca mande o ID, a chave secreta ou prints dessa tela por chat, e-mail ou WhatsApp, nem coloque no repositório.**

## Antes de começar (confira os 5 itens)
1. **O site já tem endereço definitivo com cadeado (https).** O endereço que você registrar no Google tem de ser **o mesmo** que o servidor usa como endereço do site
   (`NEXT_PUBLIC_SITE_URL`). Anote o endereço **exatamente** como ele abre no navegador, por exemplo `https://www.loja-exemplo.com.br` (com ou sem `www` conta como endereços diferentes).
2. **A política de privacidade está publicada** (a tela do Google pede o link dela): `https://<seu-site>/institucional/privacidade`. O link dos **termos de uso é opcional** no Google, e a loja ainda não tem como publicar essa
   página (ela fica sempre "em elaboração"): **deixe o campo dos termos em branco** até existir uma página de termos publicada.
3. **O parágrafo do Google já está na política** ([`PRIVACIDADE_TEXTO_PARA_PUBLICAR.md`](PRIVACIDADE_TEXTO_PARA_PUBLICAR.md), seção "Para acrescentar depois"). Ele só entra **quando a chave for ligada**, mas **antes** de ela ligar: publique-o
   **antes** de o técnico reiniciar o app com a chave `on` (o botão fica público assim que ela liga) e troque a data da versão.
4. **Uma conta Google sua** (de preferência a da empresa) **com verificação em duas etapas ligada**. Quem controla essa conta controla o login dos seus clientes.
5. **Um e-mail de suporte** para aparecer na tela do Google (pode ser o e-mail da loja).

## Parte 1 — No Google Cloud (você faz)
Os nomes das telas do Google mudam de vez em quando. Em 23/10/2026 conferi com a documentação do Google só o caminho de criar o cliente (**Google Auth Platform → Clientes → Criar cliente → Aplicativo da Web**);
as telas de marca e de público seguem o padrão do Google. Se alguma estiver com outro nome, procure o mais parecido; na dúvida, **pare** e peça ajuda (não invente).

1. **Entre em** [console.cloud.google.com](https://console.cloud.google.com) com a conta Google do passo 4 e aceite os termos, se pedir.
2. **Crie um projeto:** no topo, clique no seletor de projetos → **Novo projeto** → nome "Loja Infinity" (livre) → **Criar** → selecione o projeto criado.
   Se o Google pedir **cartão de crédito**, **pare**: o login com o Google não é cobrado; peça orientação antes de continuar.
3. **Abra o "Google Auth Platform"** (menu ☰ → *Google Auth Platform*) e clique em **Começar**:
   - **Nome do app:** o nome da loja (é o que o cliente vê); **e-mail de suporte:** o do passo 5;
   - **Público:** **Externo** (clientes de qualquer e-mail);
   - **Contato:** seu e-mail; aceite a política do Google; **Criar**.
4. **Marca** (*Branding*): confira o nome; se quiser, o logotipo; em **domínios autorizados** ponha o domínio da loja (sem `https://` e sem `www`, por exemplo `loja-exemplo.com.br`); em **links** ponha **só a política de privacidade** (item 2 da lista acima) e **deixe o link dos termos em branco**. **Salvar.**
5. **Acesso a dados** (*Data access*, os "escopos"): marque **só os três básicos** — `openid`, `.../auth/userinfo.email` e `.../auth/userinfo.profile`. **Não acrescente nenhum outro:** o site só pede e-mail e nome,
   e escopos a mais fazem o Google exigir verificação demorada. **Salvar.**
6. **Crie o cliente:** **Clientes** → **Criar cliente**:
   - **Tipo de aplicativo:** **Aplicativo da Web**; **Nome:** "Site da loja";
   - **URIs de redirecionamento autorizados** → **Adicionar URI** e cole **exatamente** (é o endereço do site + `/entrar/google/retorno`):

     ```text
     https://<seu-site>/entrar/google/retorno
     ```

     Exemplo: `https://www.loja-exemplo.com.br/entrar/google/retorno`. Tem de ser **igual, letra por letra**: com `https://`, o mesmo `www` (ou sem), **sem barra no final**, sem espaço. Um só endereço.
   - **Origens JavaScript autorizadas:** **deixe vazio** (o site não usa).
   - **Criar.**
7. **Guarde o ID do cliente e a chave secreta.** Aparecem uma vez numa janela; a chave secreta pode **não** ser mostrada de novo. Clique em **Baixar JSON** e guarde o arquivo **fora do computador de trabalho
   compartilhado e fora do projeto** (um cofre de senhas ou pen drive seu). Entregue **ao técnico pessoalmente ou por um cofre de senhas com compartilhamento** (um gerenciador de senhas, com acesso só dos dois), **nunca** no chat do Claude, por e-mail, por WhatsApp nem no repositório.
   Depois de guardar e entregar, **apague o arquivo baixado da pasta Downloads** e esvazie a lixeira.
   Se a chave vazar: em **Clientes**, abra o cliente e crie uma **nova chave secreta**, depois **apague a antiga**; o técnico troca no servidor.
8. **Publique o app** (*Público* → **Publicar o app** → **Em produção**). Enquanto estiver **"Em teste"**, só entram as pessoas que você cadastrar como **usuários de teste** (até 100) e o Google mostra avisos
   de "app não verificado". Com **só e-mail e nome**, a publicação costuma ser simples; **se o Google pedir verificação da marca** (por causa do logotipo ou do domínio), siga as instruções dele e **espere a
   aprovação antes de ligar a chave** no servidor.

## Parte 2 — No servidor (o técnico faz)
**Antes de tudo: confirme que a correção de segurança do e-mail que não é Gmail (aviso no topo) já está na versão que está no ar.** Sem isso, não ligue.

**1º passo (o dono):** publique o **parágrafo do Google na política de privacidade** (Painel → Páginas do site → Políticas; o texto está em
[`PRIVACIDADE_TEXTO_PARA_PUBLICAR.md`](PRIVACIDADE_TEXTO_PARA_PUBLICAR.md), "Para acrescentar depois") e troque a data da versão. **Só depois** o técnico faz o que vem abaixo e reinicia o app com
`on`: o botão fica público assim que a chave liga, e a política tem de já dizer que o Google recebe o e-mail e o nome.

No arquivo de configuração do servidor (`.env.production`, o mesmo onde ficam as outras chaves), **só lá**:

| Nome | Valor |
|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` | o **ID do cliente** (termina em `.apps.googleusercontent.com`) |
| `GOOGLE_OAUTH_CLIENT_SECRET` | a **chave secreta** do cliente |
| `CUSTOMER_GOOGLE_SIGNIN` | `on` (o site também aceita `true` e `1` como ligado, e qualquer outra coisa desliga: use sempre `on` ou `off`) |

- **Não** defina `GOOGLE_OAUTH_MODE` (ou deixe `real`). O valor `fixture` é de teste: em produção o site o **recusa** e a prontidão avisa.
- Confira que `NEXT_PUBLIC_SITE_URL` é **exatamente** o endereço registrado no Google (item 1 da lista) e que o site abre em https.
- Antes de ligar, o técnico confere o que está em [`LOGIN_GOOGLE.md`](../05-seguranca/LOGIN_GOOGLE.md) §9: quantas contas antigas não comprovadas com senha existem (consulta de leitura), HSTS ativo, nenhum subdomínio de
  terceiros, uma só instância do app (ou estado compartilhado) e a CDN sem cache em `/entrar/google*`.
- **Só com o parágrafo do Google já publicado (1º passo acima), reinicie o app** com
  `infinity-compose up -d --no-build --no-deps app worker backup` (o `--no-deps` evita recriar o banco junto —
  `IMPLANTACAO_SERVIDOR.md` §8). O botão só aparece com a chave `on` **e** o ID **e** a chave secreta preenchidos.

## Parte 3 — Testar (os dois juntos)
1. Abra uma **janela anônima**, vá em `https://<seu-site>/entrar`: o botão **"Entrar com o Google"** aparece.
2. Clique, escolha uma conta Google (com o app "Em teste": uma conta cadastrada como usuário de teste), autorize: você volta ao site **já logado**, e o seu primeiro nome aparece no cabeçalho.
3. Repita com um e-mail que **nunca comprou** e com um que **já comprou sem conta** (a loja liga ao e-mail comprovado; os pedidos feitos sem conta continuam fora da sessão).
4. Ainda "Em produção": teste com uma conta de **outra pessoa de confiança**, não só a sua.
5. **E-mail que não é do Gmail** (por exemplo, o da empresa, numa conta Google criada com ele), **tenha ou não conta na loja**: depois de escolher a conta no Google, a loja mostra
   **"Confirme que este e-mail ainda é seu"** e manda um código para esse e-mail. Digite o código: você entra (ou a conta é criada). Sem o código, ninguém entra. Um Gmail entra direto
   (e recebe, só na primeira vez, o aviso "Sua conta da Infinity foi acessada com o Google").

| O que aparece | O que significa | O que fazer |
|---|---|---|
| Google mostra **"Erro 400: redirect_uri_mismatch"** | o endereço de retorno do Google não é igual ao do site | conferir letra por letra o passo 6 (https, `www`, sem barra no final) e o `NEXT_PUBLIC_SITE_URL` |
| **"Acesso bloqueado"** / "app não verificado" / "o app não concluiu o processo de verificação" | o app está "Em teste" (e a conta não é de teste) ou falta verificar a marca | cadastrar a conta como usuário de teste, ou publicar o app (passo 8) |
| O botão **não aparece** | a chave está `off`, falta o ID ou a chave secreta, ou o app não foi reiniciado | conferir os três valores e reiniciar |
| Aparece **"Confirme que este e-mail ainda é seu"** | o e-mail não é do Gmail (proteção da auditoria de 23/10) | abrir o e-mail, digitar o código (vale 10 minutos, só neste navegador); não chegou → olhar o spam ou entrar com o Google de novo |
| Volta para `/entrar` com **"Não foi possível entrar com o Google"** | o retorno não conferiu (demorou mais de 10 minutos, duas abas, recarregou a página, e-mail não confirmado pelo Google) | tentar de novo; se repetir com a mesma conta, avisar o técnico |

**Nada disso foi testado com o Google de verdade ainda:** o código foi testado só com um Google de mentira (adaptador de teste). **O primeiro teste real acima é a homologação** (veja a lista do que só o Google real mostra em
`LOGIN_GOOGLE.md` §9, MÉDIA-1). Anote a data e o resultado.

## Desligar (se algo parecer errado)
- **Desligar o botão:** o técnico põe `CUSTOMER_GOOGLE_SIGNIN` em `off` e reinicia (`infinity-compose up -d --no-build --no-deps app worker backup`): o botão some e as rotas param. As contas criadas pelo Google continuam valendo (entram com "esqueci minha senha").
- **Suspeita de entrada indevida:** desligar **não** encerra as sessões já abertas (30 dias); siga o "Incidente" de `LOGIN_GOOGLE.md` §6 (o técnico revoga as sessões pela auditoria). Se a chave secreta vazou, crie outra no Google (passo 7).
- Se a política já tiver o parágrafo do Google e você desligar para sempre, pode tirá-lo (troque a data da versão).

## O que não fazer
- Não mande ID, chave secreta ou prints do Google por chat/e-mail/WhatsApp, nem coloque no repositório.
- Não acrescente outros escopos nem outros endereços de retorno "para garantir".
- Não use o modo de teste (`fixture`) em produção e não ligue a chave antes de publicar a política com o parágrafo do Google.
