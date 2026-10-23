# "Entrar com o Google" (conta do cliente) — atrás de uma chave DESLIGADA

> [Índice da documentação](../README.md) › **Segurança**

> Fila da coordenação (11/10/2026), item "Entrar com o Google", depois do R-104 (#46) na `main`. Escrito **antes** do código
> (regra do `CLAUDE.md`: acesso, autenticação e dados pessoais). Fecha a parte (c) do **R-106**. O botão só aparece com o
> "sim" do dono (capturas). A Apple fica só planejada (fim deste documento).

## 1. O que é
Na tela "Minha conta" (`/entrar`) e em "Criar conta" (`/criar-conta`), um botão **"Entrar com o Google"**. A pessoa escolhe a
conta do Google, volta para a loja já com a sessão aberta. Comprar sem conta continua permitido, e o login com e-mail e senha
continua igual.

**Chave:** `CUSTOMER_GOOGLE_SIGNIN` (`off` por padrão). Com a chave desligada, ou sem as credenciais
(`GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET`), o botão não aparece e as duas rotas respondem 404. As credenciais
vêm do dono e ficam **só no `.env`** do servidor (nunca no repositório nem no chat). Desligar a chave é o rollback.

## 2. Como funciona (OpenID Connect, fluxo "authorization code" com PKCE)
A sessão do cliente é própria (cookie `infinity_conta`, tabela `customer_sessions`), separada do Auth.js do painel. Por isso
o fluxo é próprio, atrás de uma porta (`ports/identity-provider.ts`) com o adaptador do Google em
`src/integrations/identity/google/` e um adaptador de teste (`GOOGLE_OAUTH_MODE=fixture`: devolve uma identidade fictícia
`@exemplo.com`, recusado em produção e acusado pela prontidão, como os outros adaptadores de teste).

1. **Início** (`GET /entrar/google?voltar=…`): o servidor gera `state`, `nonce` e o verificador do PKCE (aleatórios, 32
   bytes) e grava num cookie httpOnly **assinado** (HMAC com o segredo do servidor), `SameSite=Lax`, de 10 minutos, junto
   com o destino (`voltar`, já filtrado por `safeBack`). Redireciona para o Google com `client_id`, `redirect_uri`
   (`<site>/entrar/google/retorno`), `response_type=code`, `scope=openid email profile`, `state`, `nonce`,
   `code_challenge` (S256) e `prompt=select_account`.
2. **Volta** (`GET /entrar/google/retorno?code&state`): confere o cookie (assinatura e prazo) e o `state` (comparação de
   tempo constante); apaga o cookie (uso único); troca o `code` por tokens no Google, **direto do servidor** (com o segredo e
   o verificador do PKCE); lê o `id_token` recebido por essa chamada direta e confere: `iss` do Google, `aud` = nosso
   `client_id`, prazo (`exp`), `nonce` igual ao do cookie e **`email_verified` verdadeiro**. Pela especificação do OpenID
   Connect (3.1.3.7), um `id_token` recebido direto do endpoint de token, por TLS, dispensa a checagem da assinatura; nenhum
   token vindo do navegador é aceito.
3. **Conta** (regras da seção 3), sessão nova (token novo, como no login com senha) e redirecionamento ao destino.

Nada do Google é guardado: nem tokens, nem o identificador da conta do Google. A loja usa só o **e-mail comprovado** e o
**nome**. A ligação é pelo e-mail comprovado. **Desde a auditoria de 23/10/2026 (M-1, §10, e a revisão do #101):** o Google só entra
direto quando o e-mail é `@gmail.com`/`@googlemail.com` (o Google é dono do endereço); com qualquer outro domínio — tenha ou não
conta na loja — a loja manda um código **agora** ao próprio e-mail, como o "esqueci minha senha" (quem recebe e-mails no endereço hoje entra na conta). A frase
antiga ("o mesmo nível de confiança do esqueci minha senha") não valia para e-mail de empresa que mudou de dono.

## 3. Regras da conta (pelo e-mail comprovado pelo Google)
| Situação da linha `customers` com o e-mail | O que acontece |
|---|---|
| **Não existe** | Cria a conta já comprovada (`emailVerifiedAt`), **sem senha** (quem quiser senha usa "esqueci minha senha"), com o nome do Google (sem nome no Google: a parte do e-mail antes do `@`). |
| **Conta comprovada** | Só abre a sessão. Nada muda (nome, telefone, documento e senha ficam); só a marca do R-99 de um cadastro alheio recente sai, como no login com senha. |
| **Linha de visitante** (compra sem conta) **ou cadastro não confirmado** (R-99) | Vira conta comprovada, como na confirmação do cadastro: **R-104** — sai o telefone e o documento de quem comprou (`clearInheritedGuestData`, auditoria só com os nomes dos campos); o **nome passa a ser o do Google** (de quem provou o e-mail; sem nome válido no Google, a parte do e-mail antes do `@` — nunca o nome antigo da linha); a marca do R-99 (`pendingSignupHash`) é apagada e as confirmações pendentes deixam de valer; a **senha da linha** (cadastro não confirmado legado, anterior ao R-99) é apagada e as sessões dela revogadas — a senha de um cadastro alheio nunca vira a senha da conta (revisão do PR #58, ALTA-1). Os pedidos feitos sem conta continuam fora da sessão (R-87). Fecha o **R-106 (c)**. |
| **Conta excluída** (`deletedAt`) | Recusa ("Não foi possível entrar com o Google"), sem dizer por quê. **Só pega linha legada** com `deletedAt` e o e-mail real: desde o PR-L2 (#99), o titular anonimizado tem o e-mail `removido-…@anonimizado.invalid`, então o Google com o e-mail antigo cai em **"Não existe"** e cria uma conta **nova, vazia** (B-1 da auditoria de 23/10; teste em `tests/db/google-m1-domain.test.ts`). |
| **Qualquer e-mail que não é Gmail** (com ou sem linha) | **M-1 (§10) e revisão do #101:** antes de tudo, nenhuma sessão, nada é criado e nada muda; um código vai para o e-mail e a tela `/entrar/google/codigo` o pede (só neste navegador). Com o código certo, valem as regras das linhas de cima (inclusive "não existe": a conta nasce só aí). |

Auditoria: `customer.login_google` (sempre); `customer.email_verified` com `via: "google"` e `customer.guest_data_cleared`
com `via: "google"` (quando a linha vira conta). Nunca o token, nunca o identificador do Google.

## 4. Impacto
- **Telas:** botão novo em `/entrar` e `/criar-conta` (só com a chave ligada) e uma mensagem de erro neutra quando o
  Google recusa ou a volta não confere. Capturas para o "sim" do dono.
- **Banco:** **sem migration** (nenhuma coluna nova).
- **Serviço:** `customer-oauth.service.ts` (novo), reutilizando `createSession`, `clearInheritedGuestData` e
  `markVerified` de `customer-auth.service.ts` (uma regra só).
- **Política de privacidade:** com a chave ligada, o texto da política (painel → Configurações) precisa citar o login com o
  Google (só e-mail e nome). Decisão do dono, antes de ligar.

## 5. Cenários de falha (regra do dono)
- **Google fora ou lento** na troca do `code`: tempo-limite na chamada; a pessoa volta para `/entrar` com a mensagem neutra e
  pode tentar de novo ou entrar com senha. Nada é gravado.
- **A pessoa cancela no Google** (`error=access_denied`): volta para `/entrar` com a mensagem neutra; o cookie é apagado.
- **Clique duplo / duas abas:** cada início grava um cookie novo; só a última volta confere o `state` (a outra recebe a
  mensagem neutra). O `code` do Google é de uso único.
- **Resposta perdida / repetição da volta** (recarregar a página de retorno, link de retorno repetido): o cookie já foi
  apagado → mensagem neutra; nenhuma sessão nova.
- **Concorrência** (duas voltas ao mesmo tempo para o mesmo e-mail novo): o e-mail é único no banco; a criação perdedora
  relê a linha criada e segue a regra de "conta comprovada" (nenhuma conta duplicada) — desde o M-1 (§10), fora do Gmail, a regra de
  linha existente pede o código.
- **`state` trocado ou cookie forjado** (CSRF de login): sem o cookie assinado deste navegador, nada acontece.
- **E-mail não comprovado no Google** (`email_verified` falso): recusa; nada é criado.
- **Acesso de outra pessoa:** só entra quem controla a conta do Google com o e-mail. Resíduo: quem administra o **domínio**
  do e-mail (Google Workspace de uma empresa) pode criar ou recuperar o endereço e entrar — o mesmo que já consegue pelo
  "esqueci minha senha". Registrado como **R-116** (LOW). **Corrigido em 23/10 (M-1, §10):** quem tinha o endereço ANTES (ex-funcionário,
  domínio vencido) não entra mais numa conta existente sem receber o código no e-mail **hoje**.
- **Chave desligada no meio do fluxo:** a volta responde 404; nenhuma sessão.

## 6. Rollback
- **Rollback simples:** desligar `CUSTOMER_GOOGLE_SIGNIN` (o botão some e as rotas param). Reverter o PR remove o código.
  Contas criadas pelo Google continuam válidas: entram com "esqueci minha senha" (código por e-mail).
- **Incidente** (suspeita de entrada indevida pelo Google — revisão do PR #58, MÉDIA-2): desligar a chave **não** encerra as
  sessões já abertas (30 dias). Passos:
  1. desligar `CUSTOMER_GOOGLE_SIGNIN` (para novas entradas);
  2. listar as contas que entraram pelo Google no período, pela auditoria: `audit_logs.action = 'customer.login_google'`
     (e `customer.email_verified` com `via = 'google'` para as linhas que viraram conta por esse caminho);
  3. revogar as sessões dessas contas (`customer_sessions.revoked_at = now()` para os `customer_id` da lista, numa operação
     auditada) — a pessoa entra de novo pelo e-mail e senha ou pelo "esqueci minha senha";
  4. as linhas convertidas continuam como estão (o e-mail foi comprovado pelo Google); se houver suspeita sobre uma conta
     específica, tratar como o "esqueci minha senha" (redefinição revoga sessões).
  - O registro de quem entrou é a auditoria (`customer.login_google`, com `created`); nada do Google é guardado.

## 7. Testes (antes da implementação)
- **Puros** (`src/modules/customers/__tests__/google-oauth.test.ts`): URL de autorização (parâmetros, PKCE S256,
  `prompt=select_account`); cookie assinado (ida e volta, adulterado, vencido); conferência do `id_token` (`iss`, `aud`,
  `exp`, `nonce`, `email_verified`).
- **Banco** (`tests/db/google-sign-in.test.ts`, provedor de teste): e-mail novo → conta comprovada sem senha, com sessão;
  conta comprovada → sessão, nada muda; visitante → telefone e documento saem (R-106 c), nome do Google; cadastro não
  confirmado → marca do R-99 apagada e a confirmação pendente não vale mais; `email_verified` falso → recusa; `state`
  errado → recusa (o `nonce` errado é coberto no teste puro e no do adaptador); volta repetida → recusa; conta excluída → recusa; chave desligada → recusa; Google fora →
  recusa sem gravar nada; duas voltas concorrentes do e-mail novo → uma conta.
- **Telas** (estático): o botão só com a chave ligada e configurada.

## 8. Apple (só planejamento)
"Entrar com a Apple" segue o mesmo desenho (OpenID Connect, porta de identidade, chave própria desligada). Diferenças a
resolver quando o dono pedir: a Apple exige conta paga de desenvolvedor; o segredo do cliente é um JWT assinado com a chave
da Apple (gerado no servidor, renovado a cada 6 meses); a volta é um **POST** (`response_mode=form_post`), então o cookie do
`state` precisa de `SameSite=None; Secure`; o nome só vem no primeiro login; e o e-mail pode ser o de retransmissão
("Ocultar meu e-mail", `@privaterelay.appleid.com`), que exige cadastrar o domínio de envio da loja na Apple para os e-mails
chegarem.

## 9. Revisão independente (PR #58, SHA `b3dad53`): CORREÇÃO OBRIGATÓRIA — correções (escrito antes do código)
- **ALTA-1 — pré-sequestro por cadastro não confirmado LEGADO.** O R-99 manteve, de propósito, as contas não confirmadas
  **com senha** criadas antes dele. No ramo "linha não comprovada" o login com o Google comprovava a linha e **mantinha essa
  senha**: quem criou o cadastro (talvez outra pessoa) entraria com ela na conta agora comprovada. Os outros caminhos que
  comprovam o e-mail (confirmação e redefinição) sempre trocam a senha.
  - **Regra:** ao comprovar uma linha pelo Google, a senha da linha é **apagada** (`passwordHash` e `passwordChangedAt` nulos)
    e **todas as sessões** da linha são revogadas, como na redefinição. Quem tinha uma senha legada e é o dono do e-mail usa
    "esqueci minha senha" para criar uma nova. Conta já comprovada: nada muda (a senha é de quem comprovou o e-mail antes).
  - **Teste antes:** linha legada não comprovada com senha P e uma sessão → Google → `passwordHash` nulo, sessão revogada,
    login com P recusado.
  - **Antes de ligar em produção (só leitura):** `SELECT count(*) FROM customers WHERE email_verified_at IS NULL AND
    password_hash IS NOT NULL` mostra quantas linhas legadas existem (com esta correção, elas são tratadas).
- **MÉDIA-1 — adaptador real sem teste.** Teste unitário do `GoogleIdentityProvider` com `fetch` simulado (respostas gravadas
  no formato do Google): sucesso; `id_token` com emissor, destinatário, prazo, nonce ou `email_verified` errados; 5xx → provedor
  fora; 4xx → `invalid_grant`; JSON inválido; resposta sem `id_token`; falha de rede ou tempo-limite (abort); o corpo enviado
  (código, verificador, `redirect_uri`, `client_id`, segredo, `grant_type`) e `redirect: "error"`. **O resto é dependência de
  homologação** (registrado): só o Google real mostra `redirect_uri_mismatch`, tela de consentimento em "Testing", conta
  Workspace, conta Google com e-mail não-Gmail não verificado (deve recusar), cancelamento e volta repetida.
- **MÉDIA-2 — rollback de incidente:** §6 acima.
- **BAIXAs:**
  - BAIXA-1: conta comprovada — o Google também apaga a marca do R-99 de um cadastro alheio recente (como o login com senha);
  - BAIXA-2: `setIdentityProviderForTests` recusa em produção;
  - BAIXA-3: teste de que, em produção, o adaptador de teste não deixa o botão aparecer; nunca expor ambiente de demonstração ou
    E2E com a chave ligada;
  - BAIXA-4: a chave aceita `on`/`ON`/`true`/`1` (liga) e qualquer outro valor desliga, sem derrubar o site; `GOOGLE_OAUTH_MODE`
    vazio ou desconhecido = `real`;
  - BAIXA-5: os e-mails de pedido tratam como "tem conta" o cliente com e-mail comprovado (antes: com senha) — o cliente que só
    entra pelo Google acompanha pela conta (teste no aviso de pós-venda, que traz a linha "Acompanhe em …"). Para os demais,
    nada muda na prática: sem e-mail comprovado o login com senha não abre sessão, então o pedido já é "sem conta" e já recebe
    o link de "Meus pedidos" (consulta com código, que sempre funciona); só um pedido feito com sessão antiga por um cadastro
    ainda não comprovado passaria a receber esse link em vez do da conta — do lado seguro;
  - BAIXA-6, 7 e 8 (cookie sem prefixo `__Secure-`, uso único em memória por processo, `aud` em lista sem `azp`, sem `iat`,
    `hd` ignorado): limitações escritas aqui; antes de ligar: HSTS ativo, nenhum subdomínio de terceiros, instância única (ou
    estado compartilhado), CDN sem cache para `/entrar/google*`;
  - BAIXA-9: números da evidência (120/122, não 142/144), nome do arquivo de teste e o `PROJECT_CONTEXT.md`;
  - BAIXA-10: testes dos vetores do `safeBack` e "conta excluída não abre sessão";
  - BAIXA-11: R-116 com domínio expirado/reatribuído e troca de e-mail na conta Google, e "aceite do dono pendente";
  - BAIXA-12 (sugestão de tela): fica para o dono; não muda nesta rodada.
- **Impacto:** só o ramo "linha não comprovada" do login com o Google muda (senha apagada, sessões revogadas); o resto é teste,
  configuração (parse da chave), um texto de e-mail (BAIXA-5: só a escolha do link de acompanhamento) e documentos. Sem
  migration, sem tela nova. **Rollback:** reverter os commits.
- **Cenários:** clique duplo/concorrência (a linha é lida com trava; sem mudança); acesso de outra pessoa (é o que a ALTA-1
  fecha); provedor fora (sem mudança).

## 10. Auditoria de 23/10/2026 (comentário 6358468592 no #100): M-1 e baixas — desenho ANTES do código

**O problema (M-1).** O Google diz que o e-mail é da pessoa (`email_verified`), mas para um endereço que **não é do Gmail** isso
quer dizer "comprovado quando a conta Google nasceu", não "ela ainda controla o endereço hoje". Ex-funcionário com conta Google criada
com o e-mail da empresa, ou domínio vencido e registrado de novo: a pessoa antiga "prova" o e-mail ao Google e, até aqui, **entrava
direto** na conta da loja de quem ficou com o endereço (CPF, endereços, pedidos). O "esqueci minha senha" é diferente: exige receber
o e-mail **agora**. O `hd` (domínio do Workspace) não resolve: um domínio vencido e recriado como Workspace também o traz.

**A regra nova** (desenhada sem migration; o teste achou a necessidade de uma, de uma linha — ver "Achado no teste" abaixo):

| Linha `customers` com o e-mail | `@gmail.com` / `@googlemail.com` (o Google é dono do endereço) | Qualquer outro domínio |
|---|---|---|
| não existe | cria a conta (como antes) | **pede o código** e só cria a conta com ele (revisão do #101, §10.1) |
| conta comprovada, visitante ou cadastro não confirmado | entra direto (regras do §3, como antes) | **não entra**: um código de 6 dígitos vai **para o próprio e-mail**, preso a ESTE navegador (cookie httpOnly com token aleatório, como a confirmação do cadastro); a tela `/entrar/google/codigo` pede o código; só com ele valem as regras do §3 |
| excluída (`deletedAt`, legado) | recusa neutra (como antes) | recusa neutra (como antes) |

- **O código** usa a finalidade `login` (já aceita pelo `CHECK` do banco desde a 1ª versão da conta, e com e-mail próprio: "entrar na sua
  conta Infinity"), com todas as regras do R-88: 10 minutos, 5 tentativas, só o último vale, uso único, teto de erradas por e-mail e de
  códigos emitidos por endereço (conta junto dos códigos de conta). Sem o cookie deste navegador o código não vale (um código vazado não
  abre nada em outro aparelho): o SHA-256 do comprovante entra no **HMAC do código** (como o pedido entra no código de consulta), porque o
  `CHECK` do banco reserva a coluna `binding_hash` à confirmação do cadastro. Em outro navegador, o código certo conta como tentativa errada.
  A senha nunca entra nesse caminho.
- **Achado no teste (antes do push):** a tabela do teto de erradas (`access_code_failures`) tem a **sua** lista fechada de finalidades, sem
  `login`. A tentativa errada falhava no `INSERT` e **desfazia a transação inteira — inclusive o +1 de tentativas do código**: força bruta sem
  limite (o erro virava "provider" na tela). Correção: migration `20261028210000_google_login_code` (só amplia o `CHECK` de
  `access_code_failures`; `customer_access_codes` já aceitava `login`), rollback em `docs/rollback/20261028210000_google_login_code.down.sql`,
  **ensaiado** num banco `_test` (`docs/evidence/google-m1/rollback.log`). O teste da força bruta exige `invalid` (não `provider`) e confere
  `attempts = 5` e o código consumido.
- **Ordem com o PR-L3:** o L3 também amplia essas listas (finalidades novas). Esta migration (`…210000`) tem de entrar **antes** da do L3
  (`…210500`), que já repete `login` nas listas dela.
- **Primeira entrada pelo Google numa conta que já existia** (Gmail direto ou com o código): sai um e-mail "Sua conta da Infinity foi
  acessada com o Google" para o endereço da conta, com o caminho do "não fui eu" (redefinir a senha, que derruba as sessões, e falar com o atendimento).
  "Primeira" = nenhuma auditoria `customer.login_google` anterior desse cadastro.
- **Anonimizado (PR-L2) → Google com o e-mail antigo:** o e-mail real já não existe em nenhuma linha (o cadastro tem
  `removido-…@anonimizado.invalid`), então cai em "não existe": **conta nova, vazia** (B-1). `LOGIN_GOOGLE.md` §3 dizia "conta
  excluída → recusa": isso só vale para linha legada com `deletedAt` e o e-mail real.

**Baixas do mesmo comentário (no mesmo PR):**
- **B-1:** §3 corrigido (acima) e teste "anonimizar → Google com o e-mail real → id novo, `created: true`, nada antigo visível, limite do
  cupom contando os usos antigos".
- **B-4 (prontidão):** item novo `GOOGLE_SIGNIN_POLICY` — com a chave **ligada**, **bloqueia** se a política publicada
  (`policies.privacy_html`) não cita o Google ou se o site não é `https`. Desligada, não conta.
- **B-5:** erro de banco no login pelo Google (`40P01`, segundo `P2002`, banco fora) vira a mesma recusa neutra ("provider"), nunca 500;
  o servidor registra só o nome do erro.
- **B-6:** nome com caractere invisível ou de direção (`U+202E`, `U+200B`, categorias Unicode `Cc` e `Cf`) é recusado no nome do cadastro,
  no "Meus dados" e no nome vindo do Google (que cai na parte do e-mail antes do `@`).
- **Guia** (`GUIA_ENTRAR_COM_O_GOOGLE.md`): o aviso "NÃO LIGUE AINDA" passa a dizer o que a correção faz e que ainda depende do merge; a
  Parte 3 ganha o teste do e-mail que não é Gmail (pede o código). **R-116** reescrito (a premissa "mesmo nível do esqueci minha senha"
  era falsa; com a regra nova, volta a ser verdade para quem não é Gmail). **O aceite do risco que fica é do dono** — este PR não o registra.

**Cenários de falha (cada um com teste):**
- **Acesso de outra pessoa:** Google de `@exemplo.com` com linha existente → nenhuma sessão, nada muda na linha (nome, telefone,
  documento, senha), nenhuma auditoria `customer.login_google`; com um código errado, idem; com o código certo **em outro navegador**
  (cookie de outro token), idem.
- **Gmail com linha existente:** entra direto (como antes) e recebe o e-mail de primeira entrada uma vez só.
- **Clique duplo / duas abas / duas voltas:** cada volta emite um código novo e o anterior deixa de valer (só o último vale); o cookie é do
  último; o código só abre uma sessão (uso único).
- **Resposta perdida / recarregar** a tela do código: o código já consumido não abre outra sessão.
- **Atraso:** código vencido (10 min) → "Código inválido ou expirado"; pedir de novo = entrar com o Google de novo.
- **Força bruta:** 5 tentativas por código e o teto de 10 erradas por e-mail em 24 h (R-88) — no teto, nem o certo vale.
- **Concorrência com a anonimização ou com o checkout:** a linha é relida com `FOR UPDATE` na hora de entrar; se ficou `deletedAt`, recusa.
  Anonimizada entre a volta e o código: o PR-L2 apaga os códigos do e-mail, então o código pendente **morre** ("inválido"); entrar com o
  Google de novo cai em "não existe" e cria uma conta nova, vazia (teste).
- **Duas voltas ao mesmo tempo para um e-mail novo:** uma cria a conta; a outra (perdeu a corrida pelo e-mail único) relê e segue a regra
  de linha existente — fora do Gmail, pede o código (do lado seguro: a linha pode ter nascido de uma compra sem conta no mesmo instante).
- **Banco fora no meio:** recusa neutra, nenhuma sessão (B-5).
- **Chave desligada no meio:** a tela do código e a confirmação respondem 404 / recusam.
- **Linha nova criada entre a volta e o código** (visitante por compra sem conta no mesmo minuto): o código prova o e-mail; a linha vira conta
  pelas regras do §3 (R-104: telefone e documento de quem comprou saem).

**O que continua (franqueza, vai para o R-116):**
- ~~**Oráculo pequeno**~~ e ~~**pré-cadastro**~~: fechados pela revisão do #101 (§10.1) — fora do Gmail, toda entrada pede o código, com ou sem
  cadastro.
- **Travar o caminho "Google + código" por 24 h:** quem controla a conta Google de um e-mail que não é Gmail pode errar o código 10 vezes e
  travar esse caminho (R-88) para o dono atual do endereço; o "esqueci minha senha" e o login com senha continuam. Com o comprovante assinado,
  quem NÃO tem a conta Google já não consegue isso (baixa 5 da revisão).
- **Gmail comprometido** entra direto; o aviso por e-mail sai só na primeira entrada.
- **Gmail:** o Google é dono do endereço; um Gmail apagado e recriado não volta para outra pessoa (regra do Google, lida na documentação).
- **Sem o `sub`:** a correção durável (guardar o identificador da conta Google, com migration) continua possível depois.

**Impacto:** `customer-auth.service.ts` (`signInWithVerifiedEmail` ganha o ramo "pede código" e a confirmação com código; nome sem invisíveis),
`customer-oauth.service.ts` (o retorno passa o comprovante ao navegador; erro de banco vira recusa), `google-oauth.ts` (`isGoogleOwnedEmail`),
a rota de retorno (cookie do comprovante e destino `/entrar/google/codigo`), tela nova `/entrar/google/codigo` (formulário de código, como
o de "Confirmar e-mail"), `notifications.service.ts` (e-mail "entrou com o Google" e o texto do código `login`), `customer-account.service.ts`
(nome sem invisíveis), `text.ts`, `readiness.ts`, `access-codes-admin.service.ts` (a finalidade nova no "Liberar códigos" do painel),
migration `20261028210000_google_login_code` (só o `CHECK`), documentos. Telas e e-mails novos → capturas em `coordenacao\capturas\google-m1`.

**Rollback:** reverter o PR volta ao comportamento de antes (entra direto com qualquer domínio) — por isso a chave **não deve ser ligada**
sem esta correção; com a chave desligada (o padrão), reverter não muda nada para cliente nenhum. Códigos `login` emitidos ficam no banco
até vencer (10 min) e não abrem nada sem a tela. Nenhum dado é migrado. A migration é aditiva: o código anterior não grava `login` e
convive com ela; o `.down.sql` só é preciso para tirá-la do banco (depois de reverter o código).

### 10.1 Revisão do #101 (6361035142, head `f141181`): APROVADO COM RISCO RESIDUAL — ajustes antes do "sim" do dono

Escrito antes do código desta rodada; testes antes em `docs/evidence/google-m1/before-revisao1.log`.

| # | Achado | Correção |
|---|---|---|
| 1 (B-7) | Sem linha e fora do Gmail, a conta era criada direto: quem tinha o endereço antes ficava com uma conta (sessão de 30 dias, nome e endereço plantados) que o dono real só derrubava pelo "esqueci minha senha"; e a resposta dizia se o e-mail tinha cadastro | **Decisão da coordenação (lado seguro):** fora do Gmail, **toda** entrada pelo Google pede o código, inclusive a que cria a conta. Nada é criado antes do código; com ele, a conta nasce como antes. Fecha também o oráculo |
| 2 | E-mail "acessada com o Google" prometia "das próximas vezes é só clicar" (falso fora do Gmail) e o "não foi você" só mandava trocar a senha da loja | "das próximas vezes, entre com o Google; se o seu e-mail não for do Gmail, mandamos um código a cada entrada"; "se não foi você: troque a senha da sua conta Google e a do seu e-mail (quem entra neles consegue entrar na loja), crie uma senha nova na Infinity e fale com o atendimento" |
| 3 | Tela do código: "Você entrou" antes de entrar; "neste aparelho" (é o navegador); oferecia "e-mail e senha" a quem pode não ter senha | "Você escolheu entrar com o Google usando…"; "só funciona neste navegador"; "Prefere não usar o Google? Se você já tem conta na Infinity, crie uma senha em Esqueci minha senha; se ainda não tem, crie sua conta com e-mail e senha" — verdadeiro para quem tem e para quem não tem conta (revisão 6362591151), sem revelar se a conta existe ou tem senha |
| 4 | `signInWithVerifiedEmail` exportado com a opção `codeProven` | A opção virou interna (`verifiedSignIn`); só `signInWithGoogleCode` a usa, depois de consumir o código. Teste: chamar de fora com a opção ainda pede o código |
| 5 | O cookie do comprovante não era assinado: forjá-lo não abria nada, mas cada tentativa contava no teto — qualquer pessoa, sem Google, travava por 24 h o caminho "Google + código" de qualquer e-mail | Comprovante **assinado** (HMAC com o segredo do servidor, rótulo próprio, prazo dentro): forjado, adulterado ou vencido → nenhum código é conferido e **nenhuma tentativa é gravada** (teste) |
| 7 | Nome com bidi ainda passava no checkout e no pedido de orçamento | `checkoutInputSchema` e `quoteRequestSchema` recusam `Cc`/`Cf` (teste de unidade) |
| 8 | §10 citava o assunto "Sua conta passou a entrar com o Google" | Alinhado ao do código ("Sua conta da Infinity foi acessada com o Google") |
| ideia (a) | Engenharia social: quem tem o comprovante pede o código ao dono do e-mail | O e-mail do código diz: "Se alguém pedir este código a você (por mensagem, e-mail ou ao telefone), essa pessoa está tentando entrar na SUA conta: nunca o repasse" |

**Ficam (registrados no R-116, sem aceite do dono):** baixa 6 (a tentativa errada e o `+1` na mesma transação — a migration é a defesa;
o app só sobe depois do `migrate`), baixa 9 (testes de `locked`/`capped`, rota e cookie em execução — cobertos no E2E manual das capturas),
baixa 10 (a prontidão confere só a palavra "Google" na política), nome antigo já gravado com `Cf` precisa ser redigitado em "Meus dados",
e ZWJ/ZWNJ legítimos (emoji, alguns alfabetos) passam a ser recusados em nomes.
