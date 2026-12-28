# R-02 — verificação em duas etapas no painel (2FA), sessão com prazo e reautenticação

> [Índice da documentação](../README.md) › **Segurança**

> Pedido do dono (15/10/2026): "segurança tanto interna como externa deve ser um dos focos da loja" e "não deve ser possível,
> caso uma pessoa pegue o painel do admin, que essa pessoa tenha acesso à conta do Mercado Pago". Item **B1** da fila da
> coordenação. Branch `claude/admin-2fa`, base `main` `2f7b49b`. Documento escrito **antes** do código (rito completo: acesso
> e dados pessoais). Riscos: R-02 (este), R-125 (achado ao desenhar — §3).

## 1. Em uma frase (para o dono)
Entrar no painel passa a pedir **senha + um código de 6 dígitos do celular** (aplicativo autenticador, como o Google
Authenticator). Ações que mexem em dinheiro ou em acesso pedem o código **de novo**. Login em aparelho novo fica registrado e vira **e-mail ao
dono** pelos alertas da loja.
A sessão do painel **expira** sozinha (30 minutos parada ou 8 horas no total).

**Mercado Pago:** a chave de acesso (`MP_ACCESS_TOKEN`) fica só no ambiente do servidor — não existe campo, tela, registro de
log, coluna no banco nem backup com ela (conferido por leitura em 15/10). Quem entra no painel **não vê nem troca** a conta do
Mercado Pago. Este item fecha o outro lado: fica muito mais difícil alguém entrar no painel com uma senha roubada.

## 2. O que muda

| Tema | Como fica |
|---|---|
| **Login** | 1º passo: e-mail e senha (com os limites que já existem, R-01). 2º passo: código de 6 dígitos do aplicativo (ou um código de recuperação). A sessão só nasce depois dos dois. |
| **Obrigatório para toda a equipe com ação crítica** | Quem tem qualquer permissão de uma ação crítica (§2.1) — hoje Administrador, Financeiro, Estoque e Atendimento — e está sem 2FA ativo entra só na tela de ativação: **nenhuma permissão** até ativar (como a senha provisória). Regra derivada do catálogo (§11, P-1). |
| **Ativação** | Tela **Segurança → Ativar verificação em duas etapas**: QR code (gerado no próprio servidor — o segredo nunca vai para serviço de fora) e a chave em texto; confirma com um código; mostra **10 códigos de recuperação uma única vez**. |
| **Códigos de recuperação** | 10 códigos `xxxxx-xxxxx`, uso único, guardados só como HMAC com o segredo do servidor (`AUTH_SECRET`; era argon2 até a 3ª revisão, §13). Servem se o celular sumir. "Gerar novos" invalida os antigos (pede reautenticação). Usar um código fica na auditoria (`auth.mfa.recovery_used`) → alerta. |
| **Aparelho novo** | Cookie de aparelho (aleatório, `httpOnly`) + tabela. Login completo num navegador que ainda não era conhecido para aquela conta → auditoria `auth.login.new_device` (pessoa, navegador/sistema, IP confiável ou nulo, método: senha, código ou recuperação) e os **alertas por e-mail ao dono** (sessão de E-mails, R-23 — PR próprio) leem a auditoria e mandam o aviso. Formato combinado com aquela sessão em 15/10/2026. |
| **Sessão com prazo** | Sessão guardada no servidor (`admin_sessions`): vence com **30 min sem uso** ou **8 h** desde o login, o que vier primeiro. "Sair" encerra a sessão no servidor. Troca/redefinição de senha, desativação e redefinição do 2FA **encerram todas as sessões** da pessoa. |
| **Reautenticação** | Ações críticas pedem o código do aplicativo de novo; vale por **5 minutos** naquela sessão (várias ações seguidas não pedem o celular a cada clique). O login com código conta como reautenticação. |
| **Sessões e aparelhos** | Tela **Segurança** lista as sessões abertas da própria conta, com "Encerrar" e "Encerrar todas as outras". |
| **Redefinir o 2FA de outra pessoa** | Administrador, na tela **Usuários**, com reautenticação: apaga o 2FA e os códigos da pessoa, encerra as sessões dela e audita (`auth.mfa.reset` → alerta); ela ativa de novo no próximo login. |
| **Emergência (break-glass)** | Se o único administrador perder o celular **e** os códigos: `pnpm ops:admin-reset-2fa <e-mail> "<quem faz — motivo>"` no servidor (precisa de acesso ao banco), auditado. Entra no plano de emergência (B3). |
| **Prontidão** | Nova trava `ADMIN_MFA`: produção BLOQUEADA enquanto houver alguém da equipe com ação crítica sem 2FA. |

### 2.1 Ações que pedem reautenticação
Marcadas no catálogo único `config/admin-actions.ts` (`stepUp: true`) — o painel de impacto mostra "Pede o código do
aplicativo" e um teste estático exige que toda server action ligada a essas chaves chame `requireStepUp`.

| Pedido do dono | Chaves (`ADMIN_ACTIONS`) | Server actions |
|---|---|---|
| Estorno | `refund.execute`, `refund.return`, `refund.confirm_manual`, `cancellation.refund` | `pedidos/refundAction`, `pos-venda/refundAction`, `pos-venda/confirmManualRefundAction`, `pos-venda/executeCancellationAction` (inteira: o cancelamento sem dinheiro também pede — lado seguro) |
| Preço em massa | `promotion.publish`, `promotion.update_live`, `promotion.resume` (a promoção muda o preço de muitos produtos de uma vez; não existe outro editor em massa) | `promocoes/savePromotionAction` (inteira, inclusive rascunho — lado seguro), `promocoes/resumePromotionAction` |
| Dados da Empresa e WhatsApp | `store.company` (o WhatsApp é campo da Empresa) | `empresa/saveCompanyAction` (o aviso de venda do PR #64, `store.owner_notices`, entra quando o #64 for incorporado) |
| Liberar códigos | `customer.unlock_codes` | `atendimento/codigos/unlockCodesAction` |
| Pacotes da manutenção (24/10; texto que vira compromisso na loja, como a política) | `store.maintenance_plans` | `pacotes/saveMaintenancePlansAction` |
| Cupons (08/11, Arq 34 — `docs/03-funcionalidades/CUPONS_PAINEL.md`; desconto no carrinho = dinheiro). Pausar (`coupon.pause`) é isento: só tira desconto | `coupon.save`, `coupon.resume` | `cupons/createCouponAction`, `cupons/updateCouponAction`, `cupons/resumeCouponAction` |
| Parceiros (20/12, Arq 51, R-221 — `docs/03-funcionalidades/LINK_PARCEIRO.md`; link com desconto automático = dinheiro). Pausar (`partner.pause`) é isento: só tira desconto | `partner.save`, `partner.resume` | `parceiros/createPartnerAction`, `parceiros/updatePartnerAction`, `parceiros/resumePartnerAction` |
| Retirada expressa: gerar código novo (destrava a entrega da peça; a conferência do código em si é isenta: `order.pickup_collect`, com o motivo no catálogo) e configuração (liga/desliga muda o que a loja promete) | `order.pickup_code_reset`, `shipping.pickup_express` | `pedidos/resetPickupCodeAction`, `frete/savePickupExpressAction` |
| Conectar com o Mercado Livre (12/11, Arq 37 — `docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md` §5.6 e §19; autoriza uma conta externa a ser lida pela loja). Desconectar é isento: só apaga a autorização local | `ml.connect` | `integracoes/connectAction` |
| Guias (27/12, Arq 56, R-224 — `docs/03-funcionalidades/GUIAS.md`; texto público assinado pela loja). Salvar rascunho, ordenar, arquivar e tirar do ar são isentos: não põem texto novo na loja | `guide.publish`, `store.guide_texts` | `guias/publishGuideAction`, `guias/saveGuideTextsAction` |
| Usuários e papéis | `access.user_create`, `access.password_reset`, `access.roles`, `access.deactivate`, `access.reactivate`, `access.mfa_reset` (novo) | `usuarios/*` |
| A própria segurança | `access.recovery_regenerate`, `access.mfa_change` (novos) | `seguranca/*` (trocar de celular e gerar novos códigos) |

Não pedem (fora da lista do dono; ficam como estão): preço de uma opção (`price.set`), estoque, pedido, frete, políticas,
integração do Mercado Livre. Ampliar a lista = acrescentar `stepUp: true` na chave + `requireStepUp` na action (o teste guia).

## 3. Achado ao desenhar — R-125 (HIGH): a sessão antiga voltava a valer depois da troca de senha
A regra atual "sessão emitida antes da troca de senha é recusada" compara `passwordChangedAt` com o `iat` do JWT
(`loadSessionUser`). Mas o Auth.js **reemite o JWT a cada requisição** que passa pelo middleware (renova o prazo) e, ao
reemitir, grava um `iat` **novo** (`@auth/core/jwt.js`: `encode` → `setIssuedAt()`; `lib/actions/session.js` reemite sempre;
o middleware do `next-auth` repassa o `set-cookie`). Resultado: depois da troca, a 1ª requisição da sessão antiga é barrada,
mas a resposta já leva um cookie com `iat` posterior à troca — na 2ª requisição a sessão antiga passa. Quem roubou a sessão
continua dentro mesmo depois de o dono trocar a senha.
- **Prova antes da correção:** `tests/e2e/admin-sessao.spec.ts` (sessão A aberta; a mesma pessoa troca a senha na sessão B;
  a sessão A abre `/admin/pedidos` e depois `/admin`) — falha antes (o painel aparece), passa depois.
- **Correção:** sessão no servidor (`admin_sessions`, §4.1). O JWT carrega só o id da sessão (`sid`), que não muda na
  reemissão; troca de senha **revoga** as sessões no banco. O `iat` deixa de ser a barreira.

## 4. Desenho técnico

### 4.1 Sessão no servidor (`admin_sessions`)
- Linha criada no fim do login (todos os fatores conferidos) com um **bilhete** de uso único (32 bytes aleatórios; no banco só
  o SHA-256; vale 2 min). O `authorize` do Auth.js aceita **só** o bilhete: consome numa única instrução
  (`UPDATE … SET activated_at = now(), ticket_hash = NULL WHERE ticket_hash = $1 AND activated_at IS NULL AND
  revoked_at IS NULL AND ticket_expires_at > now() RETURNING …`) e devolve `{ id, sid }`. O endpoint público do Auth.js
  (`/api/auth/callback/credentials`) deixa de aceitar e-mail e senha — sem bilhete, nada.
- O bilhete nunca sai do servidor: é criado e consumido dentro da mesma server action (`signIn("credentials", { ticket })`).
- `resolveAdminSession(id, sid)` (usado por `currentUser()` e pelo middleware — teste estático garante): recusa sessão
  inexistente, de outra pessoa, não ativada, revogada, vencida (8 h) ou parada há mais de 30 min (marca `revoked_at`,
  motivo `idle`/`expired`). Atualiza `last_seen_at` no máximo 1 vez por minuto (UPDATE condicional). Depois relê usuário e
  permissões com o `loadSessionUser` de sempre (fonte única) e acrescenta `sessionId`, `stepUpAt`, `mfaEnabled`,
  `mustEnrollMfa`.
- JWT sem `sid` (emitido antes deste deploy) → recusado: **todo mundo entra de novo depois do deploy** (intencional).
- Revogação: "Sair" (a própria), "Encerrar"/"Encerrar todas as outras" (Segurança), troca de senha, redefinição de senha,
  desativação, redefinição do 2FA e ativação do 2FA (as outras sessões da pessoa, que eram só com senha). O comando
  "derrubar TODAS as sessões do painel" fica para o B3 (plano de emergência), sobre esta mesma tabela.

### 4.2 Login em dois passos
1. `signInAction` (e-mail + senha) → `beginAdminLogin`: confere a senha pelo `loginWithCredentials` de sempre (limites R-01,
   mesma resposta para conta inexistente). Se a pessoa **tem 2FA**: cria um **desafio** (`admin_login_challenges`: token
   aleatório, só o hash no banco, vale 5 min, até 5 tentativas, uso único) num cookie `httpOnly`/`SameSite=Strict`/`path=/admin`
   e manda para `/admin/login/codigo`. Se **não tem 2FA**: segue direto para o bilhete (o administrador cai na ativação).
2. `verifyLoginCodeAction` (código) → `completeAdminLogin`: confere desafio (não vencido, não usado, tentativas < 5) e o código
   (TOTP **ou** código de recuperação, pelo formato); na mesma transação consome o desafio, cria a sessão com `mfa = true` e
   `step_up_at = agora`, registra o aparelho e, se for novo, grava `auth.login.new_device`. Depois o `signIn` com o bilhete.

### 4.3 TOTP (RFC 6238) sem dependência nova
- `node:crypto`: HMAC-SHA1, 6 dígitos, passo de 30 s, **janela ±1 passo** (relógio do celular até ~30 s adiantado/atrasado).
  Segredo de 160 bits (RFC 4226 §4), base32. Testado com os vetores do RFC 6238 (apêndice B).
- **Anti-repetição:** `users.totp_last_step` — o código só vale se o passo for **maior** que o último aceito, gravado num
  UPDATE condicional (`… WHERE totp_last_step IS NULL OR totp_last_step < $passo`). Dois envios do mesmo código (clique duplo,
  duas abas, atacante que viu o código) → só um passa.
- **Segredo cifrado** com `APP_ENCRYPTION_KEY` (AES-256-GCM, `lib/crypto.ts`, o mesmo dos tokens de integração). Trocar a chave
  (R-77) torna o segredo ilegível: a pessoa entra com um **código de recuperação** (HMAC com o `AUTH_SECRET`, não depende da `APP_ENCRYPTION_KEY`; §13) e troca
  de celular confirmando com outro código de recuperação e a senha (§15, §16). Isso vai para o plano de emergência (B3).
- Comparação em tempo constante (`timingSafeEqual`).
- **QR code** gerado no servidor por um codificador próprio (`src/lib/qr.ts`, modo byte, correção M) → SVG. Nada de serviço
  externo de QR (vazaria o segredo). A chave em texto aparece junto (para digitar, se a câmera não ler).

### 4.4 Bloqueio progressivo e alerta
- Erro de código (login, reautenticação ou ativação) conta em `users.mfa_failed_count` (persistente — não some com reinício,
  diferente dos limites em memória). A cada **5 erros seguidos**, bloqueio do 2º fator por 15 min, dobrando a cada novo bloco
  (15 → 30 → 60 min … teto 24 h). Acerto zera.
- Errar o código depois de acertar a senha é sinal de **senha vazada**: ao bloquear, auditoria `auth.mfa.locked` (contagem e fim
  do bloqueio) e os **alertas por e-mail ao dono** (sessão de E-mails, R-23 — PR próprio) leem a auditoria e mandam o aviso ("alguém acertou a senha e errou o código; troque a senha").
- Conta: com 5 tentativas por bloco e o bloco dobrando, chutar 1 entre ~333 mil (3 códigos válidos por janela) fica
  inviável (dezenas de tentativas por dia, no máximo).

### 4.5 Aparelho novo
- Cookie `adm_device` (32 bytes aleatórios, `httpOnly`, `Secure` com HTTPS, `SameSite=Lax`, `path=/admin`, 1 ano) identifica o
  **navegador**; `admin_devices` guarda (pessoa, hash do token). Navegador conhecido de A e novo para B → registro só para B.
- O cookie **não autentica nada** — só decide o registro. Quem copiar o cookie evita o aviso, mas continua precisando de senha +
  código. Limpar os cookies = "aparelho novo" de novo (aviso a mais, nunca a menos).
- **O e-mail não é do B1.** Combinado com a sessão de E-mails (15/10/2026): o B1 grava, na MESMA transação que cria a sessão, a
  auditoria `auth.login.new_device` — actorType `user`, actorId = entityId = a pessoa, entityType `user`, `ip` confiável (ou nulo),
  `userAgent`, `after: { method: "password" | "totp" | "recovery", device: "Chrome no Windows" }` — sem segredo, código, token ou
  hash. Os alertas (job que lê a auditoria, agrupa e manda pela fila de entregas para o e-mail de alertas do dono) fazem o aviso.
  Os outros eventos de segurança que viram alerta: `auth.mfa.locked`, `auth.mfa.recovery_used`, `auth.mfa.reset`,
  `auth.mfa.reset_breakglass`. Assim o login nunca depende de e-mail, e não há dois e-mails para o mesmo fato.
- Enquanto o PR dos alertas não entrar, o fato fica só na auditoria (o dono vê em Segurança → sessões abertas e no registro).

### 4.6 Reautenticação (step-up)
- `requireStepUp(user, formData)` na server action, **antes** do serviço: sessão com `step_up_at` há menos de 5 min → segue;
  senão exige o campo `stepUpCode` (TOTP válido, com anti-repetição e bloqueio) e grava `step_up_at = agora` na sessão.
  Sem 2FA ativo → recusa com "Ative a verificação em duas etapas (Segurança) para fazer esta ação".
- Componente único `<StepUpField>` nos formulários dessas ações: campo obrigatório quando a confirmação venceu ou vence em
  menos de 90 s; senão aparece como "confirmado há pouco — não precisa do código".
- Por que na action e não no serviço: os serviços são chamados por testes e por fluxos internos sem sessão; as únicas portas
  humanas são as server actions do painel (não há rota de API do painel que mude dados — conferido). O teste estático
  (`config/__tests__/admin-step-up.test.ts`) garante a cobertura: toda action ligada a uma chave `stepUp` chama
  `requireStepUp`, e toda tela que usa essas actions tem o `<StepUpField>`.

### 4.7 Ativação obrigatória (toda a equipe com ação crítica)
- `mustEnrollMfa` = alguma permissão de ação crítica (§11, P-1) e sem 2FA ativo → permissões vazias (todo serviço barra, qualquer rota) e o layout
  leva para `/admin/seguranca/ativar`. Invariante de defesa: pessoa **com** 2FA numa sessão aberta **sem** 2º fator →
  sessão recusada.
- Janela de risco do 1º acesso (alguém com a senha ativar antes do dono): a trava `ADMIN_MFA` bloqueia a produção até todos os
  administradores ativarem; o login registra o aparelho novo (alerta ao dono); a ativação é auditada. Recomendação no manual: ativar
  logo depois do deploy.

## 5. Dados (migration `20261028180000_admin_mfa`, só aditiva)
- `users`: `totp_secret` (bytea, cifrado), `totp_enabled_at`, `totp_last_step` (bigint), `totp_pending_secret` (bytea,
  cifrado; ativação em andamento, vale 15 min), `totp_pending_at`, `mfa_failed_count` (int, padrão 0), `mfa_locked_until`.
- `admin_sessions`, `admin_login_challenges`, `admin_devices`, `admin_recovery_codes` (índices únicos nos hashes; FK para
  `users`; CHECKs de coerência: sessão ativada não tem bilhete; código usado tem data).
- Nada apagado nem renomeado. Nenhum dado pessoal novo além do navegador resumido ("Chrome no Windows") e do IP **confiável**
  (ou nulo) da sessão, para a lista de sessões e o aviso — mesma política de IP da auditoria (R-33/R-82).

## 6. Cenários de falha

| Cenário | O que acontece |
|---|---|
| Senha vazada | Com 2FA ativo, sem o código não entra; errar o código do **aplicativo** bloqueia e fica registrado; errar o código de **recuperação** não bloqueia (R3-2: quem tem só a senha não tranca o dono) — fica na auditoria e cada desafio aceita só 5 palpites. O aviso por e-mail vem com os alertas da loja (#70: `auth.login.second_factor_failed`, 2 ou mais na janela; §4.4, §15 B4-8). Quem ainda não ativou: o 2FA é obrigatório para toda a equipe com ação crítica (§11, P-1) — entra sem permissões e só pode ativar (resíduo do 1º cadastro: R-126). |
| Código visto por alguém (ombro, print) | Vale uma vez só (anti-repetição) e no máximo ~90 s. |
| Clique duplo / duas abas / concorrência no código | UPDATE condicional do passo e do desafio: só um envio passa; o outro recebe "código já usado — espere o próximo". |
| Resposta perdida no login | O bilhete só é consumido pelo Auth.js; se a resposta se perder, a pessoa repete o login (desafio novo). Nunca duas sessões pelo mesmo bilhete. |
| Relógio do celular errado | Até ±30 s aceito. Mais que isso: a tela diz para acertar a hora automática do celular, ou usar um código de recuperação. |
| Celular perdido | Código de recuperação → entra → "Trocar de celular" confirmando com **outro** código de recuperação **e a senha** (§15, M-1; §16, A-2) → escaneia o QR no celular novo → 10 códigos novos. O uso de cada código fica na auditoria (alerta). Se aparecer "código bloqueado" ao confirmar o celular novo, alguém está errando códigos com a sua senha: troque a senha primeiro. |
| Celular e códigos perdidos | Outro administrador redefine (Usuários). Único administrador: script break-glass no servidor (§2), auditado. |
| `APP_ENCRYPTION_KEY` trocada (R-77) | Segredo ilegível → entra com um código de recuperação → "Trocar de celular" com outro código de recuperação e a senha (§15, §16). Documentado no plano de emergência. |
| `AUTH_SECRET` girado | Os códigos de recuperação deixam de valer (HMAC, §13): quem gira gera códigos novos em Segurança, com o código do aplicativo. A tela continua mostrando "10 de 10" (R-134). |
| E-mail fora do ar / não configurado | O login não depende do e-mail: o B1 só grava a auditoria; o envio é dos alertas (fila de entregas com tentativas). |
| Banco cai no meio do login | Tudo do 2º passo numa transação: ou cria sessão + consome desafio + registra aparelho, ou nada. |
| Sessão roubada (cookie) | Ações críticas pedem o código (as de acesso — trocar o 2FA, códigos novos, usuários e papéis — pedem o código digitado na hora, nem o login nem os 5 min valem, §11 P-3); a ativação pendente só vale na sessão que a começou; errar 5 códigos de reautenticação encerra a sessão (P-5) — qualquer texto errado, inclusive o que nem tem forma de código, conta só na sessão (§16, A-1); em "Trocar de celular" e "Gerar novos códigos" o código de recuperação vale só **junto com a senha** (§16, A-2): sessão roubada + 1 código não troca o 2FA; a sessão vence com 30 min parada — a atualização automática da fila para antes (P-6); "Encerrar" e troca de senha derrubam no servidor (R-125 corrigido). |
| Desafio roubado (cookie do 2º passo) | Sozinho não serve: falta o código; vale 5 min e 5 tentativas; amarrado à pessoa. |
| Alguém tenta o endpoint do Auth.js direto | Sem bilhete válido, `authorize` devolve nulo. Bilhete: 256 bits, 2 min, uso único, nunca enviado ao navegador. |
| Atacante bloqueia o 2FA do dono de propósito | Com a **senha**, pode bloquear o código do aplicativo no login (até 24 h, renovável) — mas o **código de recuperação continua entrando** (§11, P-5). Com **só a sessão**, os erros de reautenticação — qualquer texto, inclusive o que nem tem forma de código (§16, A-1) — contam naquela sessão e a encerram no 5º, sem tocar no bloqueio do login. A redefinição de senha pelo administrador zera o bloqueio; o break-glass troca a senha e o 2FA (senha primeiro). |
| Administrador mal-intencionado redefine o 2FA do dono | Exige reautenticação e fica na auditoria (`auth.mfa.reset` → alerta ao dono). A redefinição só zera o 2FA e encerra as sessões da pessoa — não dá acesso a ninguém; a própria pessoa ativa de novo no próximo login. Ninguém redefine o próprio 2FA pela tela de Usuários (usa Segurança, com reautenticação). |
| Acesso de outra pessoa às sessões | A lista e o "Encerrar" só mostram e mexem nas sessões **da própria conta** (o id vem da sessão, nunca do formulário sem conferência). |
| Navegador compartilhado por duas pessoas | Cada pessoa tem o seu registro de aparelho; registro (e alerta) para cada uma na 1ª vez. |

## 7. Impacto
- **Todos entram de novo** depois do deploy (sessões antigas sem `sid`). **Toda a equipe com ação crítica ativa o 2FA** no 1º acesso.
- Financeiro, Estoque e Atendimento: entram como hoje; para estorno, promoção, liberar códigos etc. precisam ativar o 2FA.
- E2E: um ajudante único de login (`tests/e2e/helpers/staff-login.ts`) faz o 2º passo com o segredo de TESTE do admin
  (`scripts/e2e/accounts.ts`) e reaproveita a sessão entre specs (o mesmo código não vale duas vezes); o preparo do banco de
  E2E ativa o 2FA do admin de teste. Specs que fazem ações críticas preenchem o código pelo mesmo ajudante.
- Telas novas/alteradas (capturas para o "sim" do dono): login (2º passo), ativação (QR + chave + códigos), Segurança
  (sessões), campo de reautenticação nas ações críticas, coluna de 2FA em Usuários. O e-mail de aparelho novo é capturado no PR dos
  alertas (sessão de E-mails), que faz o e-mail.
- Conflitos previstos: `admin-actions.ts`/`admin-action-impact.ts` (entradas novas), `RISK_REGISTER.md`, `ops.test.ts` (trava `ADMIN_MFA`; o #67
  mexe no mesmo teste).

## 8. Rollback
- **Código:** reverter o PR. A migration é **só aditiva** — com o código antigo, tabelas e colunas novas ficam sem uso e nada
  quebra; sessões emitidas pelo código novo continuam válidas no antigo (ele ignora o `sid`). Não precisa desfazer a migration.
- **Desfazer o banco (só se necessário):** `DROP TABLE admin_recovery_codes, admin_devices, admin_login_challenges,
  admin_sessions;` e `ALTER TABLE users DROP COLUMN totp_secret, …` (lista em §5) — apaga os 2FA ativados (todos ativariam de
  novo). Script: `docs/rollback/20261028180000_admin_mfa.down.sql` (ensaio em `docs/evidence/admin-2fa/rollback.log`).
- **Banco local ou de prévia que aplicou uma versão ANTERIOR desta migration** (antes do valor `step_up_failed` no CHECK de
  `admin_sessions.revoke_reason`): recriar o banco ou rodar `ALTER TABLE admin_sessions DROP CONSTRAINT admin_sessions_reason_chk`
  e o `ADD CONSTRAINT` com a lista da migration. Sem isso, encerrar a sessão por erros de reautenticação falha — mas as tentativas
  continuam recusadas pela contagem (§12, N-1), então o caminho fica fechado. Produção nunca aplicou a versão antiga.
- **Emergência sem reverter:** break-glass por pessoa (`ops:admin-reset-2fa`).
- **Atenção:** reverter reabre o R-125 (sessão antiga revive) e o R-02. Só com motivo forte.

## 9. Testes (antes → depois) — `docs/evidence/admin-2fa/`
- **Puro:** TOTP com os vetores do RFC 6238; janela ±1; base32; formato e normalização do código de recuperação; QR (estrutura:
  padrões de posição, formato, tamanho por versão) + leitura do QR por decodificador externo (evidência); prazos da sessão;
  regra do bloqueio progressivo.
- **Banco:** login sem 2FA (admin → `mustEnrollMfa`, sem permissões); login com 2FA (sem código não há bilhete; código certo →
  sessão; errado → contagem; 5 erros → bloqueio + auditoria; repetição do mesmo código → recusada; 2 envios simultâneos → 1);
  recuperação (uso único, concorrência); bilhete (uso único, vencido, revogado); sessão (parada 30 min, 8 h, revogada, de outra
  pessoa, sem `sid`); troca/redefinição de senha e desativação revogam; ativação (código certo, errado, pendente vencida,
  revoga as outras sessões, gera 10 códigos); reautenticação (fresca, vencida, sem 2FA, código errado); aparelho novo (auditoria
  no formato combinado, uma vez; navegador conhecido não registra; compartilhado; nenhuma entrega de e-mail pelo login); redefinição por administrador;
  break-glass; trava `ADMIN_MFA`.
- **Estático:** cobertura do `requireStepUp` e do `<StepUpField>`; `currentUser`/middleware usam `resolveAdminSession`;
  `authorize` só aceita bilhete.
- **E2E:** `admin-sessao.spec.ts` (R-125, antes/depois) e `admin-2fa.spec.ts` (ativação obrigatória, login com código, código
  errado, recuperação, reautenticação, aparelho novo na auditoria); suíte inteira com o ajudante novo.

## 10. Riscos residuais (registrados)
- Limites de login continuam em memória (R-13): com várias instâncias, por instância. O bloqueio do 2FA é no banco.
- Passkeys/WebAuthn (melhor que TOTP contra phishing em tempo real) ficam para depois do lançamento.
- O 1º acesso de quem ainda não ativou depende só da senha até ativar (§4.7) — R-126, mitigado pela trava `ADMIN_MFA`, pelas sessões só com senha caindo ao ativar e pela auditoria (o alerta por e-mail é da sessão de alertas).

## 11. Revisão completa do PR #69 — o que muda (desenho ANTES do código)

Revisão independente de 16/10 (conteúdo `1dcc6f5`, head `6008b57`; adendo no `c43c130`): **CORREÇÃO OBRIGATÓRIA**, 3 ALTA e
8 MÉDIA, mais 3 testes vermelhos no CI do `c43c130`. A coordenação passou a decisão principal: **2FA obrigatório para todo papel
com ação crítica, derivado de `config/admin-actions.ts`** (é a recomendação da revisão; o dono delegou o recomendável). Ordem:
este desenho → testes que falham antes → código → depois. Impacto e rollback no fim desta seção.

| Achado | Decisão |
|---|---|
| **P-1** (ALTA) 2FA opcional para 3 dos 4 papéis | O 2FA é obrigatório para **quem tem qualquer permissão de uma ação crítica** — as permissões das chaves `stepUp` do catálogo (`MFA_CRITICAL_PERMISSIONS`, derivado; nunca lista solta). Hoje isso cobre Administrador, Financeiro (`refunds.execute`), Estoque (`products.write`) e Atendimento (`quotes.write`, `customers.write`). Sem 2FA ativo, a sessão sai **sem permissões** e vai para a ativação (como já era com o administrador). A prontidão `ADMIN_MFA` passa a contar toda pessoa ativa nessa condição. Some `mfaRequiredRoles`. |
| **P-2** (ALTA) preço, orçamento e frete sem código | `stepUp: true` em `price.set`, `price.advanced`, `price.tiers`, `quote.send`, `quote.send_offline`, `quote.convert`, `shipping.table`, `shipping.free_above`. `quote.edit` fica de fora **de propósito**: editar um orçamento enviado só muda o que o cliente vê, e ele só vira pedido pelo `quote.convert`, que pede o código. |
| **P-3** (ALTA) sessão roubada logo depois do login troca o 2FA | (a) toda chave `access.*` pede o código **digitado agora**: o login e a janela de 5 min não valem, e o código repetido é recusado (sem o atalho do clique duplo); (b) a ativação pendente (QR) fica **presa à sessão que a começou** (o id da sessão vai dentro do segredo pendente cifrado): outra sessão da mesma pessoa não vê o QR nem confirma; (c) coberto por (a); (d) os alertas de `auth.mfa.enabled/changed/recovery_regenerated` são da sessão de E-mails (R-122–R-124). |
| **P-4** (MÉDIA) 1º cadastro só com a senha | Fica como risco registrado (**R-126**): com o P-1 a janela vale para toda pessoa nova da equipe até o primeiro acesso. Mitigação de hoje: ativação obrigatória no 1º acesso, sessões só com senha caem ao ativar, auditoria `auth.mfa.enabled`. Próxima ação: código de ativação de uso único fora da banda + alerta imediato. |
| **P-5** (MÉDIA) trancar o dono errando códigos | Erro na **reautenticação** conta **por sessão** (auditoria `auth.stepup.failed`) e **não** alimenta o bloqueio do login; no 5º a sessão é encerrada (motivo `step_up_failed`, novo no CHECK da migration ainda não aplicada em produção). Com o código do aplicativo bloqueado, o **código de recuperação continua entrando**. O break-glass **também troca a senha** (provisória mostrada uma vez, troca obrigatória). A redefinição de senha pelo administrador **zera o bloqueio**. §6 corrigido. |
| **P-6** (MÉDIA) atualização automática mantém a sessão viva | O `AutoRefresh` **para** depois de 25 min sem tecla, toque ou clique (abaixo dos 30 min de sessão parada); volta quando a pessoa interage. Regra pura testada. |
| **P-7** (MÉDIA) teste do R-82 contradiz o novo | A asserção do R-82 passa a vigiar `signInAction` (`adminLoginContext(await headers())` → `beginAdminLogin`) e `beginAdminLogin` (o contexto → `loginWithCredentials`). |
| **P-8** (MÉDIA) campo do código some quando a janela vence | Com 2FA ativo, o `<StepUpField>` **sempre** mostra o campo (opcional enquanto a confirmação recente vale, obrigatório quando vence ou em `access.*`); o assistente de promoção atualiza a página e limpa o campo no erro. |
| **P-9** (MÉDIA) teste estático contornável; repetição sem teste | Toda chave `financial` e toda `access.*`/`store.*`/`customer.*` sem `stepUp` precisa de `stepUpExempt: "<motivo>"`; a action chama `requireStepUp(u, entrada, "<chave>")` com a chave escrita (comentários ignorados) **como primeira espera**, salvo exceções listadas com motivo; a conferência do campo é **por formulário**. Testes de banco do ramo de repetição (mesma sessão aceita, outra sessão recusada, duas abas juntas). |
| **P-10** (MÉDIA) textos prometem e-mail | Textos condicionais: "fica registrado; o aviso por e-mail chega com os alertas da loja" (catálogo, bloqueio, R-02, títulos de teste). |
| **P-11** (MÉDIA) retirada e política sem código | `stepUp: true` em `shipping.origin` e `store.policy`. |
| **B-7** permissão depois do código | `requireStepUp(usuário, entrada, chave)` confere **primeiro a permissão da chave**; quem não pode a ação não gasta código nem soma erro. Conserta o `rbac-26a-refunds` do CI. |
| **B-8** cancelamento sem dinheiro com e sem código | Separado: o cancelamento de pedido **não pago** não pede código em nenhum dos dois caminhos; o **pago** (estorno) pede, decidido **depois** do plano travado no banco (o serviço chama a reautenticação antes de qualquer efeito). |
| **B-1** troca de senha confiava só no JWT | `changePasswordAction` usa a sessão do servidor (`currentUser`). |
| **B-4** rollback sem ensaio | Ensaio em banco `_test` descartável, com log (`docs/evidence/admin-2fa/rollback.log`). |
| `admin-hud` (CI) | `/admin/seguranca` exige só identidade (quem ainda não ativou, sem permissões, precisa chegar à ativação), como `/admin/trocar-senha`: entra na exceção do teste com o motivo. |

**Impacto.** Toda a equipe com ação crítica passa a precisar do celular no 1º acesso depois do deploy (a prontidão `ADMIN_MFA`
avisa quem falta); mais formulários pedem o código (preço, orçamento enviado/convertido, frete, retirada, política); as ações de
acesso pedem o código toda vez. E2E: as contas de teste de Estoque, Atendimento e sessão nascem com 2FA (segredos de TESTE em
`scripts/e2e/accounts.ts`), e o ajudante só preenche o campo quando ele é obrigatório.

**Rollback.** Código: reverter este conjunto volta ao comportamento do `c43c130` (2FA só do administrador, cache do login para
tudo) — **não** reabre o R-125. Banco: a mudança é só o valor `step_up_failed` no CHECK de `admin_sessions` da migration ainda
não aplicada em produção; o `down.sql` dela continua apagando as tabelas inteiras. Dados: nenhum dado existente muda; quem já
tinha 2FA continua com ele.

## 12. 2ª revisão do PR #69 (delta `f8dbfe9..8baf75f`) — o que muda (desenho ANTES do código)

Revisão de 16/10 (comentário 6227072229): as 3 ALTA fecharam; **CORREÇÃO de escopo pequeno** em N-1 a N-5. Ordem: este desenho →
testes que falham antes → código → depois.

| Achado | Decisão |
|---|---|
| **N-1** limite de 5 erros conferido fora da trava e depois de avaliar o código | O limite passa para **dentro** da transação que já trava a linha da pessoa (todas as reautenticações dela ficam em fila): conta os erros **desta sessão** e, se já são 5, **recusa sem avaliar o código**; o erro é gravado na mesma transação. Assim uma rajada paralela avalia no máximo 5 códigos. O encerramento da sessão vem logo depois. Se ele falhar (banco local que aplicou a versão antiga da migration, com o CHECK sem `step_up_failed`), as tentativas continuam recusadas, porque a contagem já chegou a 5: o caminho é fechado. Sem migration nova; nota de operação no §8. A contagem usa o índice `(entity_type, entity_id)` (N-12). |
| N-6 (junto do N-1) | "5 **seguidos**": contam só os erros depois da última confirmação certa (o login também conta), não as 8 h inteiras. |
| **N-2** quem só tem a senha travava a reautenticação do dono | A reautenticação **ignora o bloqueio do login** (ela tem o próprio limite por sessão, N-1): o atacante que erra códigos no login não tira do dono as ações de acesso nem o "Encerrar todas" do #72. A **troca da própria senha zera o bloqueio**. A mensagem da reautenticação não manda usar código de recuperação (que ela não aceita). |
| **N-3** preço por portas laterais | `stepUp` em `bundle.change` (composição do kit) e `category.change` (categoria); chave nova **`product.category`**, que pede o código quando um produto **publicado** muda de categoria (a promoção da categoria passa a valer); chave nova **`quote.edit_sent`**, que pede o código ao mudar itens ou condições de um orçamento **já enviado**. A regra do `stepUpExempt` passa a olhar também o **efeito**: chave cujo `money` não é "Nenhum…" precisa de `stepUp` ou de motivo escrito. |
| **N-4** tentativa com cara de código de recuperação furava o bloqueio e custava argon2 dentro da trava | Teto próprio: **5 tentativas erradas de recuperação por hora por pessoa**, conferido **antes** de qualquer argon2. A comparação com os códigos guardados (argon2) acontece **fora** da transação; a transação só trava, confere que o candidato ainda não foi usado e o marca. A tentativa errada conta no bloqueio do código do aplicativo e fica na auditoria (`auth.mfa.recovery_failed`). **Substituído na 3ª revisão (§13, R3-1/R3-2):** o teto por pessoa trancava o dono fora; agora HMAC, sem teto e sem somar no bloqueio. |
| **N-5** reautenticação do cancelamento pago num callback opcional | `beforeRefund` vira parâmetro **obrigatório** de `executeCancellation` (quem chama precisa dizer o que faz antes do estorno); testes de banco: pedido pago chama antes do estorno, e um erro nele não estorna nada; pedido não pago não chama. |
| N-8 | O teste da 1ª ativação em outra sessão exige a mensagem "outra sessão". |
| N-13 | A parada da atualização automática por inatividade vale **só no painel**; na conta do cliente a atualização continua. |
| N-10, N-11 | O break-glass mostra a senha provisória **no terminal** de quem roda (não vai para a auditoria). Num contêiner com log centralizado, a saída pode ficar guardada, por isso a orientação é rodar num terminal interativo; o painel força a troca no 1º acesso. Textos que ainda diziam "2FA só para administrador" foram corrigidos. |

**Fica para acompanhamento (registrado no `RISK_REGISTER` como **R-134** na 3ª revisão, §13):** P-6 no servidor (a atualização de fundo ainda conta
como uso até a aba parar), N-7 (clique duplo em ação de acesso mostra "código já usado"), N-9 (rótulo do `rollback.log`), N-14,
B-2, B-3 (teto de desafios abertos), B-5, B-6, B-7 (`assertCanGrant` na redefinição do 2FA), B-9 a B-12.

**Impacto.** Mais formulários pedem o código (kit, categoria, categoria de produto publicado, orçamento enviado). A
reautenticação deixa de depender do bloqueio do login. Tentativas de código de recuperação passavam a ter teto por hora — **saiu
na 3ª revisão** (R3-2, §13: o teto trancava o dono; o limite é o do desafio).

**Rollback.** Só código: reverter volta ao `8baf75f`. Nenhuma migration nova; nenhum dado muda.

## 13. 3ª revisão do PR #69 (head `e31c37d`) — o que muda (desenho ANTES do código)

Revisão de 17/10 (comentário 6228285685): CORREÇÃO OBRIGATÓRIA por quatro MÉDIAS no próprio escopo (R3-1 a R3-4), nenhuma ALTA.
Ordem: este desenho → testes que falham antes (`tests/db/admin-2fa-review3.test.ts`, `docs/evidence/admin-2fa/revisao3-before.log`:
7 de 7 falham; a rajada fazia **200** argon2 e o desafio esgotado, 10) → código → depois.

| Achado | Decisão |
|---|---|
| **R3-1** o teto de recuperação conferia antes e gravava depois, fora da trava: quem tem a senha gastava argon2 sem limite (rajada, desafio esgotado) | **R3-1 e R3-2 juntos:** o código de recuperação passa a ser guardado como **HMAC-SHA256 com o segredo do servidor** (`serverSecret()`, o mesmo dos códigos de acesso do cliente, com rótulo próprio `admin-recovery\|<pessoa>\|`), não mais argon2. O código tem 50 bits aleatórios: adivinhar pela tela é inviável (5 tentativas por desafio, e cada desafio pede a senha); um vazamento só do banco não basta (falta o segredo). A conferência vira **uma instrução** (`UPDATE … WHERE code_hash = HMAC AND used_at IS NULL`), **dentro** da transação e **depois** de gastar a tentativa do desafio (`attempts < 5`, já era a 1ª instrução): nenhum argon2 no 2º passo do login, nem em rajada, nem com o desafio esgotado. |
| **R3-2** o teto "por pessoa" deixava quem tem só a senha trancar o dono fora do login | Sai o teto por pessoa (`recoveryPrecheck` e `recovery.maxFailuresPerHour`): o código de recuperação **certo sempre entra**, também com o código do aplicativo bloqueado (era o prometido no §6 e no §11, P-5). Erro de recuperação **não soma** no bloqueio do código do aplicativo; fica só na auditoria (`auth.mfa.recovery_failed`, que os alertas do #70 podem ler). O que limita palpite continua sendo o desafio: 5 tentativas, 5 min, e a senha para abrir outro. |
| **R3-3** `quote.edit_sent` se contornava mandando o `quoteId` de outro orçamento | A decisão do código passa para **dentro da trava do orçamento**: `QuoteEditOpts.beforeEdit(status)` é chamado pelo serviço depois de travar o orçamento **do item** (o mesmo padrão do `beforeRefund`, N-5); a action passa a reautenticação por ele. E o item precisa ser do orçamento da tela (`quoteId`): de outro → "não encontrado". Fecha também o R3-8 (decisão fora da trava). |
| **R3-4** `product.category` se contornava tirando o produto da loja | Mudar a categoria pede o código **em qualquer situação do produto** (operação rara): tirar da loja → mudar → publicar deixa de ser atalho. O texto da chave muda para "Mudar a categoria de um produto". |
| R3-5 | Spec do E2E já corrigido em `e31c37d`; vale o CI verde no SHA final (o E2E inteiro). |
| R3-6 | Os testes novos contam exato (nenhum argon2; exatamente 5 tentativas gastas; o dono entra). Os testes do N-4 que provavam o teto por pessoa passam a provar o contrário. |
| R3-7, R3-9 a R3-12, B-1, B-13 | Registrados no `RISK_REGISTER` como **R-134** (LOW), com dono e condição de fechamento, junto dos abertos do §12. R3-9 (docs): o §12 marca o N-4 como substituído; o comentário do break-glass deixa de dizer que a senha "nunca vai para log". |

**Consequência nova (escrita no plano de emergência do #72):** girar o `AUTH_SECRET` passa a invalidar os códigos de recuperação
(o HMAC deixa de conferir). Quem gira gera códigos novos em Segurança → "Gerar novos códigos" (pede o código do aplicativo). Sem o
aplicativo e sem códigos válidos, a saída é o break-glass no servidor (§2), como antes. Em desenvolvimento sem `AUTH_SECRET`, a
chave é do processo: reiniciar o servidor invalida os códigos de teste.

**Impacto.** Login com código de recuperação fica mais barato e sempre possível com o código certo; nada muda para quem usa o
aplicativo. Editar orçamento enviado e mudar categoria de produto em rascunho passam a pedir o código. Sem migration: a coluna
`code_hash` continua texto; como o B1 ainda não está no `main`, não há código de recuperação em produção para converter (um banco
de teste que já tinha códigos em argon2 precisa gerar novos).

**Rollback.** Só código: reverter volta ao `e31c37d`. Atenção: os códigos gerados depois desta versão estão em HMAC e **não**
conferem no código anterior (argon2) — quem gerou códigos nesse meio-tempo gera de novo depois do rollback (Segurança, com o código
do aplicativo); quem perdeu o celular nesse intervalo usa o break-glass. Nenhum dado é apagado.

## 14. Achado nas capturas da 3ª revisão (autor, `e5ea0c8`) — o que muda (desenho ANTES do código)

Ao capturar a tela do orçamento enviado para o "sim" do dono, duas falhas de **tela** (o servidor já decidia certo pelo
`beforeEdit` do §13; nada passava sem o código):

| Achado | Decisão |
|---|---|
| **C-1** "Adicionar item" de orçamento **enviado** não tinha o campo do código | Com a confirmação vencida, o servidor recusava (lado seguro), mas a tela não deixava digitar o código: o dono ficava sem saída. O formulário passa a mostrar o campo quando o orçamento está enviado, como as linhas do item e as condições. **Trava:** o teste "por formulário" passa a cobrir também as actions mistas (só algumas chaves pedem o código): todo formulário delas tem o campo, salvo exceção com motivo escrito (só "Recusar orçamento", que não pede). |
| **C-2** o aviso de impacto da seção **Itens** mostrava o texto do orçamento em análise também com o orçamento enviado | Faltava a linha "Confirmação: pede o código". Passa a seguir o mesmo critério da seção Condições (`quote.edit_sent` quando enviado). **Trava:** nenhum aviso de impacto da tela do orçamento fixa `quote.edit`. |

**Cenários.** Confirmação recente: o campo aparece como opcional e o envio sem digitar passa (como nas outras linhas). Confirmação
vencida: o campo pede os 6 dígitos; sem eles, o servidor recusa e nada muda. Orçamento em análise: sem campo (não pede o código).

**Impacto.** Só tela (um campo e um texto); nenhuma regra, chave ou dado muda. **Rollback:** reverter o commit; o servidor continua
pedindo o código (volta só a falta do campo).

## 15. 4ª revisão do PR #69 (head `e5ea0c8`, comentário 6229760856) — o que muda (desenho ANTES do código)

Uma MÉDIA nova (M-1) e baixas (B4-1 a B4-8). Ordem: este desenho → testes que falham antes (`tests/db/admin-2fa-review4.test.ts`,
`docs/evidence/admin-2fa/revisao4-before.log`) → código → depois.

| Achado | Decisão |
|---|---|
| **M-1** "Perdi o celular": o código de recuperação entrava, mas "Trocar de celular" e "Gerar novos códigos" pediam o código do aplicativo perdido — sem saída para o dono | **Opção (b) da revisão** (escolha do Arquiteto 2 pela delegação do dono, avisada à coordenação): um código de recuperação **ainda não usado** vale como confirmação **só** dessas duas ações (`access.mfa_change`, `access.recovery_regenerate`). Ele é gasto (vale uma vez); o erro conta no limite da sessão (5 → a sessão cai). Nas outras ações críticas, um código com cara de recuperação recebe mensagem própria ("aqui vale só o código do aplicativo"), **não é gasto e não conta erro**. Caminho do dono: entra com o código 1 → Segurança → "Trocar de celular" com o código 2 → escaneia o QR no celular novo e confirma → recebe 10 códigos novos (os antigos deixam de valer). **Por que (b):** sem migration (a opção (a) precisaria marcar na sessão "entrou por recuperação", coluna nova), menor e testável de ponta a ponta. **Custo aceito (substituído no §16, A-2):** a premissa "o mesmo poder de quem tem a senha e o código" estava errada (a sessão roubada não precisa da senha); desde a 5ª revisão, o código de recuperação nessas duas ações só vale junto com a senha. Fica na auditoria (`auth.mfa.recovery_used` + `auth.mfa.changed`); o aviso por e-mail é dos alertas (#70) — dependência no R-134. |
| **B4-1** `beforeEdit` dentro da transação, com o prazo padrão, e opcional | (1) **Falha fechada:** editar orçamento ENVIADO sem `beforeEdit` passa a ser recusado pelo serviço — chamador futuro que esquecer a reautenticação não edita. (2) A transação de edição ganha prazo explícito (o mesmo das transações do 2FA: `timeout` 20 s, `maxWait` 10 s), para a reautenticação (outra conexão) não estourar os 5 s padrão. Reautenticar **fora** da transação e reconferir sob a trava fica no R-134 (esgotar o pool exige ≥ 10 edições simultâneas com o código vencido: inferência; a loja tem 1 a 3 pessoas no painel). |
| **B4-2** "próximo livre" | R-136 (a coordenação reservou o R-135 para o pacote financeiro). |
| **B4-3** e **R3-6** | O R-134 ganha uma frase por item citado só pelo ID. R3-6: o teste da rajada do N-1 passa a contar exato (5). |
| **B4-4** textos velhos | `schema.prisma` e `SECURITY_HARDENING_PLAN.md` (HMAC, não argon2), docstring do break-glass, §12 ("teto por hora" saiu no §13), comentário de `admin-step-up.test.ts`; e a mensagem do 2º passo para código de **recuperação** errado ("Código de recuperação incorreto ou já usado…", não "confira os 6 dígitos"). |
| **B4-5** girar o `AUTH_SECRET` | O plano do #72 (§3.4) já diz (confirmado pela 4ª revisão do #72). A tela continuar mostrando "10 de 10" depois do giro vai para o R-134 (sentinela). |
| **B4-6** categoria decidida fora da trava | R-134 (corrida estreita; o efeito é voltar à categoria anterior). |
| **B4-7** testes do R3-3 | Novos: `quoteId` trocado **com a confirmação recente válida** (isola a conferência do item: "não encontrado"); adicionar e remover em orçamento enviado sem código; `quoteId` vazio. |
| **B4-8** "errar o código bloqueia" | O §6 passa a dizer a verdade: errar o código do **aplicativo** bloqueia; errar o de **recuperação** não bloqueia, fica na auditoria e o aviso vem do #70 (`auth.login.second_factor_failed`, 2 ou mais na janela) — dependência no R-134. |

**Cenários de falha (M-1).** Clique duplo com o mesmo código de recuperação: só um envio o gasta (`UPDATE … used_at IS NULL`); o
outro recebe "incorreto ou já usado". Código de recuperação no campo de outra ação crítica: recusado com mensagem própria, sem gastar.
Cinco erros: a sessão cai. A resposta se perde depois de gastar o código: ele não volta; usa-se outro (são 10). Quem tem a senha
renova o bloqueio do código do aplicativo enquanto o dono confirma o celular novo: a confirmação é recusada com o aviso do bloqueio;
o dono troca a senha primeiro (derruba os desafios de quem a tem) — registrado no R-134.

**Impacto.** Quem perdeu o celular sai sozinho pelo painel (antes: outro administrador ou o break-glass). Nada muda para quem usa
o aplicativo. Editar orçamento enviado sem a reautenticação passa a ser impossível também para código futuro. Sem migration.

**Rollback.** Só código: reverter volta ao head anterior. Os códigos de recuperação continuam valendo para entrar; quem perdeu o
celular volta a depender de outro administrador ou do break-glass. Nenhum dado é apagado.

## 16. 5ª revisão do PR #69 (head `b42ff46`, comentário 6230609365) — o que muda (desenho ANTES do código)

Duas MÉDIAS (A-1, A-2) e baixas. Ordem: este desenho → testes que falham antes (`tests/db/admin-2fa-review5.test.ts`,
`docs/evidence/admin-2fa/revisao5-before.log`) → código → depois.

| Achado | Decisão |
|---|---|
| **A-1** texto que não é código do aplicativo nem código de recuperação ("abc", "0189", um código com `0`/`1`/`8`/`9` digitado por engano) em "Trocar de celular" ou "Gerar novos códigos" somava no bloqueio do **login** (`registerFailure` ignorava `countFailure: false`) — uma sessão roubada trancava o código do aplicativo do dono e gerava alerta falso; o próprio dono podia se trancar no fluxo "perdi o celular" | Na reautenticação, esse texto é um erro **da sessão** (conta no limite de 5 dela) e nunca toca o bloqueio do login. O login continua como era (lixo no 2º passo conta no desafio e no bloqueio do código, P-5). |
| **A-2** sessão roubada + 1 código de recuperação trocava o 2FA **sem a senha** | **Decisão da coordenação (delegação do dono):** nessas duas ações, o código de recuperação só vale **junto com a senha** da conta, no mesmo formulário. Assim o piso volta a ser o do login: senha + código. Detalhes: sem a senha, o código de recuperação é recusado com mensagem própria, **sem ser gasto e sem contar erro**; senha errada conta erro da sessão e o código **não** é gasto; a senha é conferida (argon2) **fora** da transação travada, depois de uma conferência barata do limite da sessão (uma sessão com 5 erros não gasta argon2), e a transação confere que a senha não mudou nesse meio-tempo. Com o código do aplicativo, nada muda (a senha não é pedida). |
| **A-3** textos | `verifyLocked` (docstring "só no login"), R-02 §6 "Sessão roubada" e "Atacante bloqueia o 2FA", docstring de `step-up.ts`, o "custo aceito" do §15 (passa a valer a regra com a senha). |
| A-6 | O rótulo do campo nessas duas ações passa a "Código do aplicativo ou de recuperação" (muda tela: entra nas capturas S). |
| A-8 | Registrado no R-134: quem tem a cópia do cookie lê o QR pendente enquanto o dono troca de celular (anterior a este PR). |
| Celular **e** todos os códigos perdidos | A tela de entrar diz o caminho inteiro: outro administrador (Usuários → Redefinir 2 etapas) ou, sendo o único, o comando de servidor do plano de emergência (`ops:admin-reset-2fa`). |
| A-4, A-5, A-7 | Nos vizinhos: A-4 no #70 (texto do alerta por propósito); A-5 e A-7 no #72 (§3.4 da `APP_ENCRYPTION_KEY`; o B-9 num só risco). |

**Cenários de falha.** Clique duplo com senha + código: só um envio gasta o código. Senha trocada entre a conferência e a
transação: recusado como erro da sessão ("senha ou código de recuperação incorreto"; a troca da própria senha também encerra a
sessão, então o próximo envio já pede para entrar de novo). Senha certa e código errado: erro da sessão, nada gasto. Cinco erros: a sessão cai. Sessão
roubada sem a senha: o código de recuperação não serve; o código do aplicativo, ela não tem.

**Impacto.** Quem perdeu o celular digita a senha junto do 2º código de recuperação (mais uma caixa no formulário). Sem migration.

**Rollback.** Só código: reverter volta ao `b42ff46` (recuperação sem a senha e o lixo somando no bloqueio do login). Nenhum dado muda.
