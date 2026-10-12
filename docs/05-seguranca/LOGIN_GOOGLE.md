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
**nome**. A ligação é pelo e-mail comprovado — o mesmo nível de confiança do "esqueci minha senha" (quem recebe e-mails no
endereço entra na conta).

## 3. Regras da conta (pelo e-mail comprovado pelo Google)
| Situação da linha `customers` com o e-mail | O que acontece |
|---|---|
| **Não existe** | Cria a conta já comprovada (`emailVerifiedAt`), **sem senha** (quem quiser senha usa "esqueci minha senha"), com o nome do Google (sem nome no Google: a parte do e-mail antes do `@`). |
| **Conta comprovada** | Só abre a sessão. Nada muda (nome, telefone, documento e senha ficam); só a marca do R-99 de um cadastro alheio recente sai, como no login com senha. |
| **Linha de visitante** (compra sem conta) **ou cadastro não confirmado** (R-99) | Vira conta comprovada, como na confirmação do cadastro: **R-104** — sai o telefone e o documento de quem comprou (`clearInheritedGuestData`, auditoria só com os nomes dos campos); o **nome passa a ser o do Google** (de quem provou o e-mail; sem nome válido no Google, a parte do e-mail antes do `@` — nunca o nome antigo da linha); a marca do R-99 (`pendingSignupHash`) é apagada e as confirmações pendentes deixam de valer; a **senha da linha** (cadastro não confirmado legado, anterior ao R-99) é apagada e as sessões dela revogadas — a senha de um cadastro alheio nunca vira a senha da conta (revisão do PR #58, ALTA-1). Os pedidos feitos sem conta continuam fora da sessão (R-87). Fecha o **R-106 (c)**. |
| **Conta excluída** (`deletedAt`) | Recusa ("Não foi possível entrar com o Google"), sem dizer por quê. |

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
  relê a linha criada e segue a regra de "conta comprovada" (nenhuma conta duplicada).
- **`state` trocado ou cookie forjado** (CSRF de login): sem o cookie assinado deste navegador, nada acontece.
- **E-mail não comprovado no Google** (`email_verified` falso): recusa; nada é criado.
- **Acesso de outra pessoa:** só entra quem controla a conta do Google com o e-mail. Resíduo: quem administra o **domínio**
  do e-mail (Google Workspace de uma empresa) pode criar ou recuperar o endereço e entrar — o mesmo que já consegue pelo
  "esqueci minha senha". Registrado como **R-116** (LOW).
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
