# Plano de emergência — o que fazer se alguém invadir (ou tentar invadir) a loja

> [Índice da documentação](../README.md) › **Lançamento**

> Item **B3** da fila da coordenação (pedido do dono, 15/10/2026: "segurança tanto interna como externa deve ser um dos focos
> da loja"). Branch `claude/emergency-plan`, empilhada sobre o B1 (#69: 2FA e sessão no servidor) — os comandos novos usam a
> sessão do servidor do B1. Documento escrito **antes** dos comandos (rito completo: acesso). Linguagem para o dono; os passos
> técnicos dizem quem faz. **Revisado depois da revisão completa do PR #72 (§8)** — as receitas mudaram.

## 1. Quando usar

Qualquer um destes sinais:
- entrada em **aparelho novo** que ninguém da equipe reconhece (fica na auditoria e vira e-mail de alerta quando os
  alertas da loja estão ligados, com o e-mail de alertas preenchido — PR #70, R-122–R-124);
- **código errado várias vezes** (alguém acertou a senha de uma conta do painel);
- **código de recuperação usado** ou **2FA redefinido** sem ninguém ter pedido;
- dado da **Empresa** (WhatsApp, e-mail, endereço), **política**, **preço**, **frete** ou **promoção** mudado sem ninguém ter mudado;
- **estorno** que ninguém fez, ou cobrança/estorno estranho no painel do Mercado Pago;
- suspeita de que uma senha, o servidor, o arquivo de segredos (`.env.production`) ou um backup vazou;
- cliente avisando de mensagem estranha "da Infinity" (golpe em nome da loja).

**Regra de ouro:** calma, nesta ordem, anotando a hora de cada passo. Na dúvida, faça o passo — derrubar sessões e desativar uma
conta suspeita são seguros (no máximo obrigam alguém a entrar de novo). **Reativar** uma conta **não** é seguro (ela entra com a
senha e o 2FA que tem — talvez os do invasor): só depois de trocar a senha e o 2FA dela. O passo 5 (trocar chaves) também não é:
só com o motivo certo (§3.4).

**Alerta falso:** alerta de verdade da loja **nunca traz link de login** nem pede senha ou código. E-mail "da Infinity" com
link para entrar é golpe — não clique; entre digitando o endereço do painel.

## 2. A ordem (resumo de uma página)

| # | O quê | Quem faz | Onde |
|---|---|---|---|
| 0 | Anotar a hora e o que foi visto | dono | papel ou celular |
| 1 | **A conta do DONO foi tomada, desativada ou rebaixada?** Então, no servidor, **um comando só**: `pnpm ops:admin-restore-owner <e-mail do dono> "<quem — motivo>"` — com o app **parado** (§3.0): desativa **todas** as outras contas do painel (administradores e equipe), devolve ao dono o papel de administrador com senha provisória nova e 2FA zerado, e derruba todas as sessões. Sem janela entre comandos; com o app parado, nenhuma requisição em voo. Depois: o dono entra, troca a senha, ativa o 2FA e segue o passo 2 (conferir Usuários) | quem tem o servidor | §3.0 e §3.1 |
| 2 | **O dono ainda está no controle?** **Desativar** cada conta suspeita (criada ou promovida sem pedido, entrada estranha) e **só depois** derrubar **todas** as sessões do painel (ao contrário, quem tem senha e código entra de novo no meio — §3.1) | dono (painel) · ou quem tem o servidor | Usuários → Desativar e depois Usuários → Emergência · no servidor `ops:admin-deactivate` e depois `ops:admin-revoke-sessions` (§3.1a). Para achar a conta: `pnpm ops:admin-list-users` |
| 3 | **Trocar as senhas** (painel e contas externas). Conta promovida que deve continuar: **desativar primeiro** (tirar só o papel não encerra a sessão), gerar senha provisória **e** redefinir o 2FA, e só então reativar com o papel certo | dono e equipe | §3.1a e §3.2 |
| 4 | **Mercado Pago:** renovar a chave de acesso e o segredo do webhook; conferir estornos (**não estornar durante a troca**) | quem tem o servidor + dono no painel do MP | §3.3 |
| 5 | Trocar `AUTH_SECRET` / `APP_ENCRYPTION_KEY` **só se a própria chave pode ter vazado** (servidor, `.env.production`, cofre, máquina com o arquivo) — **nunca** por "backup vazou" | quem tem o servidor | §3.4 |
| 6 | **Revisar a auditoria** | quem tem o servidor (mostra ao dono) | `pnpm ops:security-audit --horas 72` |
| 7 | **Avisar clientes e a ANPD** se dados pessoais vazaram (LGPD) — inclui "backup vazou" (§3.8) | dono, com advogado | §3.6 e §3.8 |
| 8 | Registrar o que houve e o que foi feito | dono + coordenação | `vigilancia-seguranca.md` e RISK_REGISTER |

Servidor tomado (alguém mexeu na máquina): §3.9 — este plano sozinho **não basta**.

## 3. Passo a passo

### 3.0 Onde rodar os comandos (produção com Docker)
Os comandos `pnpm ops:*` rodam **no servidor**, num contêiner novo da mesma imagem, que lê o `.env.production`. Use `--build` (ou
confira que a imagem é a desta versão): uma imagem anterior ao PR #72 não tem estes comandos.

```
docker compose -f docker-compose.prod.yml stop app
docker compose -f docker-compose.prod.yml run --rm --build migrate pnpm ops:admin-restore-owner <e-mail do dono> "Nome — motivo"
docker compose -f docker-compose.prod.yml start app
docker compose -f docker-compose.prod.yml run --rm migrate pnpm ops:admin-list-users
docker compose -f docker-compose.prod.yml run --rm migrate pnpm ops:admin-revoke-sessions "Nome — motivo"
docker compose -f docker-compose.prod.yml run --rm migrate pnpm ops:admin-deactivate <e-mail> "Nome — motivo"
docker compose -f docker-compose.prod.yml run --rm migrate pnpm ops:admin-reactivate <e-mail> "Nome — motivo"
docker compose -f docker-compose.prod.yml run --rm migrate pnpm ops:admin-reset-2fa <e-mail> "Nome — motivo"
docker compose -f docker-compose.prod.yml run --rm migrate pnpm ops:security-audit --horas 72
```

Depois de **mudar um segredo** no `.env.production`, recriar o app **e** o worker (o `restart` não relê o arquivo e o worker é
um contêiner separado):

```
docker compose -f docker-compose.prod.yml up -d --force-recreate app worker
```

Se um comando falhar com erro de impasse ("deadlock") ou de tempo esgotado, **rode de novo**: nada fica pela metade (cada comando é
uma transação só). Rode os comandos que mostram senha (`ops:admin-restore-owner`, `ops:admin-reset-2fa`) num terminal **interativo**.
**`restore-owner` com o app parado** (4ª revisão, M4-1): uma requisição do painel que já passou da reautenticação espera as travas do
comando e é recusada, mas parar o app tira até essa corrida (e um impasse que obrigaria a rodar de novo). O comando mostra a conta-
alvo (criada em, por quem, último acesso) e pede o e-mail **de novo**; avisa em destaque conta criada por outra conta, recente ou que
nunca entrou (sósia de e-mail: `l`/`1`, `rn`/`m`). Sem terminal interativo, recusa. A senha provisória vale para o dono entrar
**agora**: se ele não entrar em 15 minutos, rode de novo (vale só a senha da última execução).

Conferir com uma ação real, não só com o relatório de prontidão (que confere presença e formato): por exemplo, "Verificar
situação no Mercado Pago" num pedido recente depois de trocar a chave do Mercado Pago.

### 3.1 A conta do dono tomada (passo 1) e derrubar todas as sessões do painel (passo 2)
- **Ordem com o dono no controle (4ª revisão, B4-7):** primeiro **desativar** a conta suspeita (§3.1a), **depois** derrubar as
  sessões — ao contrário, quem tem senha e código entra de novo entre um passo e outro. Na dúvida, `restore-owner`.
- **Derrubar todas as sessões (passo 2, com o dono no controle).** No servidor: `pnpm ops:admin-revoke-sessions "Nome — motivo"` (§3.0). Encerra **todas** as sessões abertas
  de **todas** as pessoas, recusa os logins que estavam no meio (código ainda não digitado) e **neutraliza** os aparelhos
  conhecidos — a próxima entrada de qualquer um, inclusive do invasor, aparece como **aparelho novo** na auditoria; o histórico
  dos aparelhos continua lá para a revisão (§3.5).
- **No painel** (administrador com 2FA ativo): **Usuários → Emergência → "Encerrar todas as sessões do painel"**. Mesmo efeito,
  **inclusive a sua sessão**. Pede o código do aplicativo **toda vez** (ação de acesso). Se o seu código não confere (2FA trocado
  pelo invasor, chave do servidor girada), use o servidor.
- Fica na auditoria (`auth.sessions.revoked_all`, com quem fez e quantas sessões).
- **Conta do dono tomada, desativada ou rebaixada** (2FA trocado por outra pessoa, senha + código roubados, ou o invasor tirou o
  papel de administrador do dono) — **um comando só, no servidor** (3ª revisão do PR #72, A-1):
  1. com o app parado, `pnpm ops:admin-restore-owner <e-mail do dono> "Nome — motivo"` (§3.0). Numa transação só, com as contas
     travadas: **desativa todas as outras contas ativas do painel** — administradores **e** equipe (4ª revisão, M4-2: a conta
     financeiro ou atendimento do invasor não sobra) —, **reativa o dono como administrador**, troca a senha dele (mostra uma
     senha provisória **uma vez**, no terminal), **zera o 2FA** e **encerra todas as sessões do painel** (e os logins no meio).
     Quando o comando termina, a única conta ativa do painel é a do dono, com uma senha que só o terminal viu (sem janela entre
     comandos; o comando trava a tabela de contas: uma gravação que já tinha começado termina antes e a conta dela também é
     desativada, e uma que chega depois espera e é recusada — M4-1, M5-1; num impasse com uma gravação, o Postgres desfaz um dos dois
     inteiro: se for o comando, rode de novo. No fim, o comando confere e mostra as contas ativas além do dono — deve ser nenhuma);
  2. o dono entra com a senha provisória → o painel **obriga a trocar a senha primeiro** → depois **obriga a ativar o 2FA** com o
     celular dele. A ativação fica presa à sessão do dono: outra sessão não vê o QR nem confirma (B1, revisão do #69, P-3);
  3. já no painel: **Usuários** → conferir a lista e os papéis (§3.1a). **Avise a equipe** (o comando lembra): as contas foram
     desativadas de propósito. A equipe legítima volta **uma pessoa por vez, depois de conferir a auditoria** (§3.5): pela tela,
     **Gerar senha provisória** e **Redefinir 2 etapas** de cada pessoa, depois **Reativar**; sem o painel, no servidor,
     `ops:admin-reset-2fa <e-mail>` e depois `ops:admin-reactivate <e-mail>`. Isso vale para **todas** as contas do painel,
     **inclusive as que já estavam inativas antes do comando** (o invasor pode ter gerado a senha de alguém e desativado a conta
     antes; o comando as lista à parte). A tela **e** o servidor recusam reativar, sem senha provisória nova e 2FA zerado, conta
     desativada no incidente ou que já estava inativa nele (4ª revisão, M4-3; §12; 6ª conferência, N-1, §14). Se o comando disser
     "PARE o app e rode o comando de novo" (impasse com uma gravação do painel ou tabela presa), nada foi mudado: pare o app (§3.0)
     e rode de novo.
- **Não** use `ops:admin-reactivate` no dono nem `ops:admin-reset-2fa` seguido de reativação: são dois comandos, com uma janela
  entre eles, e o dono rebaixado continuaria sem o papel de administrador.

### 3.1a Conferir Usuários (passo 2, com o dono no controle)
- **Achar a conta:** no painel, **Usuários** (a lista **inteira**); no servidor, `pnpm ops:admin-list-users` (e-mail, papéis,
  ativo, 2FA, criada em, por quem e último acesso). O resumo da auditoria (§3.5) mostra a **conta-alvo** de cada criação, troca de
  papel, desativação, senha e 2FA.
- **Conta que ninguém reconhece** → **Desativar** (tela ou `ops:admin-deactivate`). A desativação encerra as sessões dela na hora e
  recusa os logins que estavam no meio. Fica na auditoria (`user.deactivated`).
- **Pessoa da equipe promovida a administrador sem pedido** → **desativar primeiro** (tirar só o papel não encerra a sessão: ela continua
  logada), depois **Gerar nova senha provisória**, **Redefinir 2 etapas** e **Alterar papéis** (tirar administrador), e só então **Reativar** —
  o invasor pode ter trocado a senha ou o 2FA dela.
- **Nunca reative** uma conta que o invasor pode ter tocado sem antes trocar a senha e o 2FA dela. Conta desativada **pelo servidor**
  (`restore-owner` ou `ops:admin-deactivate`): a tela e o `ops:admin-reactivate` só reativam depois de uma senha provisória nova **e** do 2FA
  redefinido (no servidor: `ops:admin-reset-2fa` antes).

### 3.2 Trocar as senhas (passo 3)
- **Painel:** cada pessoa em **Trocar senha** (a troca já encerra as sessões dela e recusa os logins que estavam no meio); para a
  equipe, **Usuários → Gerar nova senha provisória** (a pessoa troca no 1º acesso; a senha nova também zera o bloqueio do código).
- **Conta que o invasor usou:** **Desativar**, ou **Gerar nova senha provisória** pelo administrador — **não** a troca pela própria
  pessoa (que é mais lenta e deixa a conta com todas as permissões enquanto isso). Funcionário: **primeiro a senha, depois o 2FA**
  (Redefinir 2 etapas), nunca só o 2FA. As ações de Usuários pedem o código do aplicativo toda vez.
- **Contas externas**, com a verificação em duas etapas ligada em todas: e-mail do dono, hospedagem/servidor, banco de dados,
  cofre de segredos, GitHub, **Mercado Pago**, Mercado Livre, Resend (e-mail), domínio/DNS.
- Depois: conferir em **Segurança** (painel) que só as suas sessões estão abertas.

### 3.3 Mercado Pago (passo 4)
A chave do Mercado Pago (`MP_ACCESS_TOKEN`) **não fica no painel** (só no ambiente do servidor) — quem tomou o painel não a vê.
Troque se houver suspeita do **servidor ou do `.env.production`**, ou se o painel do Mercado Pago mostrar algo estranho:
1. **Não estorne nada durante a troca:** entre renovar a credencial e recriar o app e o worker, o Mercado Pago recusa a chave
   antiga e um estorno tentado nesse intervalo volta como "não executado" (correto pelo contrato, mas evitável).
2. No painel do Mercado Pago: **Suas integrações → a aplicação da loja → Credenciais de produção → renovar** a chave de acesso.
3. No `.env.production`: trocar `MP_ACCESS_TOKEN` e recriar app e worker (§3.0). Conferir com "Verificar situação no Mercado Pago".
4. **Segredo do webhook:** no Mercado Pago, **Webhooks → assinatura secreta → gerar nova**; trocar `MP_WEBHOOK_SECRET`; recriar
   app e worker. Entre um passo e outro, o Mercado Pago já assina com o segredo **novo** e o servidor ainda tem o **antigo**: os
   avisos desse intervalo são **recusados** (é o certo); a verificação automática de cobranças e estornos (jobs de conciliação) e
   o botão "Verificar situação no Mercado Pago" recuperam o que não chegou — nada vira "não pago" por falta de aviso. Por quanto
   tempo o Mercado Pago reenvia e se a chave antiga morre na hora: **dependência de homologação** (confirmar na conta real).
5. No painel do Mercado Pago, conferir as **últimas movimentações, estornos e aplicações conectadas**; o que não for reconhecido,
   tratar direto com o Mercado Pago.

### 3.4 Trocar `AUTH_SECRET` e `APP_ENCRYPTION_KEY` (passo 5 — só se a própria chave pode ter vazado)
**Quando:** só se o **servidor**, o **`.env.production`**, o **cofre** ou a **máquina de quem tem o arquivo** podem ter sido
lidos. **Não** por "backup vazou": o backup é só o banco (`pg_dump`) e as chaves **não** estão nele — girar não protege nada e
destrói dados (§3.8).

**Girar `APP_ENCRYPTION_KEY` = perder o 2FA de TODA a equipe e o token do Mercado Livre.** Não há ferramenta de recifragem (a
chave é uma só, sem chave anterior). A chave protege só os segredos do 2FA e o token do Mercado Livre.

Gerar o valor novo com `openssl rand -base64 32`, trocar no `.env.production`, recriar app e worker (§3.0) e rodar
`pnpm ops:readiness`.

| Segredo | O que deixa de valer na hora | O que fazer depois |
|---|---|---|
| `AUTH_SECRET` | **Os códigos de recuperação do 2FA** de toda a equipe (guardados com HMAC dessa chave, B1 §13: gere novos em Segurança logo depois) e **todos os logins do painel** (todos entram de novo; rode também o "Encerrar todas", senão as sessões aparecem como abertas na tela Segurança). **Códigos de verificação já enviados a clientes**, os **acessos a pedido e orçamento abertos por código** (cookies assinados — R-77: sem chave anterior aceita por um período), os **tetos de código errado por e-mail** (R-88: recomeçam do zero) e **logins com o Google em andamento**. As contas de cliente continuam logadas. **Convite para avaliar (R-218):** os links de avaliar e de descadastro dos e-mails já enviados param de valer ("link não é válido"); a lista de descadastro NÃO depende da chave (SHA-256, r230 M-2) — mas, se o "Pedir avaliação por e-mail" já esteve ligado antes da correção M-2, linhas antigas (HMAC) deixam de casar: desligue-o em Avaliações antes de trocar | avisar a equipe; clientes que estavam vendo um pedido/orçamento pedem um código novo (a tela já explica) |
| `APP_ENCRYPTION_KEY` | **Segredos do 2FA** de toda a equipe e o **token do Mercado Livre** ficam ilegíveis — o código do aplicativo não confere mais | para **cada pessoa** da equipe, no servidor: `pnpm ops:admin-reset-2fa <e-mail> "Nome — chave girada"` (§3.0), que troca a senha e zera o 2FA; a pessoa entra com a senha provisória, troca e ativa o 2FA de novo. Quem tem os **códigos de recuperação** (eles não dependem desta chave) também pode sair sozinho: entra com um e, em Segurança → "Trocar de celular", confirma com **outro código + a senha** (B1, R-02 §15/§16); sem os códigos, o comando acima. **Não** gire o `AUTH_SECRET` junto: ele invalida os códigos. Reconectar o Mercado Livre em **Integrações** |

Não troque os dois ao mesmo tempo: troque o `AUTH_SECRET`, confirme que entra, depois a `APP_ENCRYPTION_KEY`.

### 3.5 Revisar a auditoria (passo 6)
- No servidor: `pnpm ops:security-audit --horas 72` (ou `--desde 2026-10-15 [--ate 2026-10-16]`, `--limite 20` de cada ação, `--acao user.created` só uma ação).
  Mostra, sem segredos: **entradas no painel** (certas, erradas, bloqueadas, aparelho novo, pedido de código, código errado,
  código de recuperação usado, reautenticação errada e sessão encerrada por isso), **contas, 2FA e sessões** (criação, papéis,
  senhas, 2FA começado/ativado/trocado/redefinido, sessões derrubadas), **dinheiro** (estornos), **preços, cupons, frete e
  orçamentos** (preço, faixas, opção de venda, cupom, faixa e opções de frete, orçamento enviado e convertido, promoções) e
  **loja e integrações** (dados da Empresa — com o **campo** que mudou —, política, Mercado Livre, importação, códigos de cliente
  liberados), além de **catálogo, pedidos e conversas da loja com clientes** e **anomalias de pagamento**. Nas ações de conta aparece a
  **conta-alvo** (`conta: e-mail`) e, na criação e troca de papéis, os papéis. As últimas ocorrências vêm **por ação** (uma enxurrada
  de logins, certos ou errados, não esconde a criação de um usuário nem um bloqueio).
- O que procurar, e o que fazer:
  - entrada de aparelho novo fora do horário da equipe, ou código errado repetido → §3.1 e §3.2 para aquela conta;
  - **conta criada** ou **papel de administrador dado** sem pedido → com o dono no controle, **Desativar** / tirar o papel e trocar
    senha e 2FA (§3.1a); se o dono foi desativado ou rebaixado, `ops:admin-restore-owner` (§3.1);
  - **preço, cupom ou promoção** mudados → desfazer na tela de Preços/Promoções (com o código);
  - **frete** (faixa, frete grátis) ou **endereço de retirada** mudados → refazer em Frete;
  - **WhatsApp/e-mail/política da Empresa** mudados → corrigir em Empresa/Políticas e avisar os clientes (golpe);
  - **Mercado Livre** conectado a outra conta → desconectar em Integrações;
  - **estorno** que ninguém fez → tratar com o Mercado Pago (§3.3).
- Mais detalhe (quem tem o banco): a tabela `audit_logs` (consulta só de leitura, por `created_at` e `action`).
- Hoje **não há tela de auditoria no painel** (R-127): o dono pede a quem tem o servidor para rodar o comando e mostrar.

### 3.6 Avisar clientes e a ANPD (passo 7 — LGPD)
- Se dados pessoais de clientes (nome, e-mail, telefone, endereço, CPF/CNPJ) podem ter vazado: **falar com o advogado no mesmo
  dia**. A regra da ANPD sobre comunicação de incidentes (Resolução CD/ANPD nº 15/2024) prevê comunicar a ANPD e os titulares
  afetados, quando o incidente puder causar risco ou dano relevante, em prazo curto (dias úteis) — **conferir com o advogado o
  prazo e a forma** (este documento não substitui orientação jurídica).
- O aviso ao cliente diz: o que aconteceu, quais dados, quando, o que a loja já fez e o que ele deve fazer (desconfiar de
  mensagens pedindo pagamento ou senha). **Nunca** pedir dados ou pagamento no próprio aviso.
- Se for golpe em nome da loja (mensagem falsa), avisar nas redes/WhatsApp da loja e registrar boletim de ocorrência.

### 3.7 Depois (passo 8)
- Registrar data, sinais, passos e horários em `coordenacao/vigilancia-seguranca.md`; o que for falha de sistema vira R-xx no
  RISK_REGISTER com correção e teste.
- Conferir no dia seguinte: `pnpm ops:security-audit --horas 24` e a tela **Segurança** de cada pessoa da equipe.

### 3.8 "Um backup vazou" (só o banco)
O backup é o banco (`pg_dump`); as chaves ficam no `.env.production`, fora dele. **Não gire chaves** por isso (§3.4). Faça:
1. **LGPD** (§3.6): o banco tem dados pessoais de clientes.
2. **Trocar as senhas de toda a equipe** (§3.2): o banco tem os hashes das senhas (fortes, mas é o certo).
3. **Avisar clientes sobre golpe**: quem tem nome, e-mail e pedidos pode mandar mensagem falsa "da Infinity".
4. Revisar a auditoria (§3.5) e descobrir **como** o backup saiu (onde estava guardado e quem tinha acesso).

### 3.9 "O servidor foi tomado" (alguém mexeu na máquina)
Com o servidor tomado, **nada deste plano basta sozinho**: quem tem a máquina tem todos os segredos e pode ter deixado acesso
escondido. Faça: **reconstruir a máquina** a partir de imagem limpa; **girar todos os segredos** abaixo; **restaurar o banco de
um backup anterior à invasão** (conferindo com o advogado o que fazer com o que aconteceu depois); seguir §3.6.

| Variável do `.env.production` | Onde renovar | O que para enquanto troca |
|---|---|---|
| `AUTH_SECRET` | gerar (`openssl rand -base64 32`) | logins do painel e acessos por código (§3.4) |
| `APP_ENCRYPTION_KEY` | gerar | 2FA de toda a equipe e token do Mercado Livre (§3.4) |
| `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` | painel do Mercado Pago | cobranças e avisos do MP (§3.3) |
| `RESEND_API_KEY` | painel do Resend | e-mails da loja (quem tem a chave manda e-mail **como a loja**) |
| `DATABASE_URL` (senha do banco) | **no banco** (`ALTER USER … PASSWORD …`) **e** nas duas variáveis (`DATABASE_URL` e `POSTGRES_PASSWORD`) — mudar só a variável não muda a senha de um banco já criado | o app até recriar |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY` | provedor de arquivos | envio de fotos e anexos |
| `ME_CLIENT_SECRET` | Melhor Envio | cotação e etiquetas |
| `ML_CLIENT_SECRET` | Mercado Livre | integração |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Google Cloud | login com o Google dos clientes |
| `ANTHROPIC_API_KEY` | provedor de IA (se usado) | recursos de IA |
| `SEED_ADMIN_PASSWORD` | **apagar** do arquivo | nada (só serve na 1ª instalação) |

## 4. Comandos deste item (com testes)

| Comando | O que faz | Proteções |
|---|---|---|
| Painel: **Usuários → Emergência → "Encerrar todas as sessões do painel"** | revoga **todas** as sessões abertas de todas as pessoas (inclusive a de quem clicou), **recusa os logins no meio** (desafios do código abertos) e **esquece os aparelhos conhecidos**; manda para o login | só administrador (`users.write`); código do aplicativo **toda vez**; auditoria `auth.sessions.revoked_all` com quem fez e quantas |
| `pnpm ops:admin-revoke-sessions "<quem — motivo>"` | o mesmo, no servidor (quando ninguém entra no painel) | precisa do acesso ao servidor/banco; "quem — motivo" obrigatório; auditoria como sistema |
| `pnpm ops:admin-reset-2fa <e-mail> "<quem — motivo>"` (B1) | troca a senha (provisória mostrada uma vez), zera o 2FA e encerra as sessões da conta | só no servidor; auditoria como sistema com o nome de quem fez; a senha **não** vai para a auditoria, mas aparece no terminal — rode num terminal interativo (num contêiner com log centralizado, a saída pode ficar guardada); a troca no 1º acesso é obrigatória |
| `pnpm ops:admin-restore-owner <e-mail do dono> "<quem — motivo>"` (3ª revisão, A-1) | numa transação só, com a tabela de contas travada: desativa **todas** as outras contas ativas (4ª revisão, M4-2; 5ª, M5-1), reativa o dono como administrador com senha provisória nova e 2FA zerado e encerra todas as sessões do painel | só no servidor; auditoria `auth.owner_restored` como sistema, com quem fez e quem foi desativado; a senha aparece só no terminal (rode num terminal interativo) e a troca no 1º acesso é obrigatória |
| `pnpm ops:admin-list-users` (3ª revisão, M-1) | lista as contas do painel: e-mail, nome, papéis, ativo, 2FA, criada em, por quem e último acesso | só leitura; nunca senha, hash ou código; texto limpo de caracteres invisíveis |
| `pnpm ops:admin-deactivate <e-mail> "<quem — motivo>"` · `pnpm ops:admin-reactivate <e-mail> "<quem — motivo>"` | desativa (encerra sessões e logins no meio) ou reativa uma conta do painel | só no servidor; auditoria como sistema com quem fez; desativa também o **último** administrador ativo (a conta do invasor não se protege atrás da trava) e então manda rodar `ops:admin-restore-owner`; reativar avisa que a conta entra com a senha e o 2FA que tem |
| `pnpm ops:security-audit [--horas N \| --desde AAAA-MM-DD [--ate AAAA-MM-DD]] [--limite N] [--acao <ação>]` | resumo da auditoria de segurança do período: contagens por ação e últimas ocorrências de **cada ação** (com a conta-alvo nas ações de conta) | só leitura; nunca mostra segredo, código, token ou hash; e-mails só de quem agiu, da conta-alvo e o digitado nas tentativas erradas de login; texto limpo de caracteres de controle e invisíveis; data inválida recusada |

## 5. Cenários de falha

| Cenário | O que acontece |
|---|---|
| Invasor clica "Encerrar todas as sessões" | precisa do código do aplicativo da conta, digitado na hora; se tiver, só tira todo mundo — o dono entra de novo e segue este plano |
| Invasor com senha + código guardou um login no meio (desafio aberto) antes do "Encerrar" | o desafio é recusado ("entre de novo"): o "Encerrar" consome os desafios abertos |
| Invasor volta pelo mesmo navegador depois do "Encerrar" | aparece como **aparelho novo** (os aparelhos conhecidos foram esquecidos) |
| Clique duplo / dois administradores ao mesmo tempo | idempotente: a 2ª vez encerra 0 sessões; as duas ficam na auditoria |
| Banco fora do ar | o comando falha com erro (nada pela metade: uma transação só); repetir quando voltar |
| Ninguém consegue entrar no painel | `ops:admin-restore-owner` no dono (§3.1) |
| Invasor criou um administrador, ou desativou ou rebaixou o dono | `ops:admin-restore-owner` no dono, com o app parado: um comando, uma transação — todas as outras contas ficam desativadas e não há janela entre comandos (3ª revisão, A-1; 4ª, M4-2) |
| Requisição do invasor já autorizada (passou da reautenticação) chega durante o `restore-owner` | espera as travas do comando e é recusada: quem age é reconferido dentro da transação que grava (4ª revisão, M4-1, teste de banco com o restore parado no meio); com o app parado, nem chega |
| Dono perdeu o celular **e** os códigos de recuperação (sem ataque) | `ops:admin-reset-2fa` no dono (senha provisória + 2FA zerado) — **não** o `restore-owner`, que derruba a equipe inteira (4ª revisão, B4-12). Só o celular: entra com um código de recuperação e troca de celular com outro (B1, R-02 §15) |
| Invasor, no meio da receita, gera uma senha provisória nova para o dono | antes do comando: o `restore-owner` troca a senha de novo e a dele deixa de valer; durante: espera e é recusada (M4-1). Os dois com teste de banco |
| Invasor promoveu uma pessoa da equipe | tirar o papel **e** trocar a senha **e** redefinir o 2FA dela (§3.1a) |
| Comando falha com impasse (deadlock) ou tempo esgotado | rode de novo: cada comando é uma transação só, nada fica pela metade (§3.0) |
| Login em andamento enquanto a pessoa troca a senha (o atacante já tinha senha e código) | o login que conferiu a senha antiga é recusado: o desafio e a sessão são comparados com a hora da troca de senha |
| Enxurrada de logins (errados ou certos) no período | não esconde nada: as últimas ocorrências vêm **por ação**; e `--acao <ação>` mostra só uma |
| Nome de funcionário com caracteres de controle (tentando reescrever a linha no terminal) | o resumo remove os caracteres de controle e corta textos longos |
| Dado pessoal no resumo | só e-mails da equipe (quem agiu e a conta-alvo) e o digitado em tentativas erradas (para ver ataque de senha); nada de cliente além disso; o resumo fica no terminal de quem tem o servidor |

## 6. Impacto e rollback
- Código: uma função no serviço de sessões do B1 (que também consome desafios abertos e neutraliza aparelhos), uma action e um
  bloco na tela Usuários (com o painel de impacto e o campo do código), os comandos de operação (`ops:admin-revoke-sessions`,
  `ops:admin-deactivate`/`reactivate`, `ops:admin-restore-owner`, `ops:admin-list-users`, `ops:security-audit`) e um serviço de
  leitura da auditoria.
  **Sem migration**, sem mudança para o cliente. A troca de senha pessoal, a redefinição de senha e a do 2FA também passam a
  recusar os logins no meio daquela pessoa.
- Rollback: reverter o PR; nada a desfazer no banco (os comandos só marcam sessões como encerradas, desafios como usados,
  neutralizam os aparelhos conhecidos e desativam contas — quem foi tirado entra de novo, a 1ª entrada de cada um aparece como
  aparelho novo, e contas desativadas pelo `restore-owner` voltam pela tela).

## 7. Riscos residuais
- **R-127 (LOW):** sem tela de auditoria no painel — a revisão depende de quem tem o servidor (o comando novo mitiga).
- **R-77 (LOW, já registrado):** trocar o `AUTH_SECRET` derruba todos os acessos assinados de uma vez (sem chave anterior).
- **R-126 (MEDIUM, do B1):** o 1º cadastro do 2FA pede só a senha — por isso a receita do §3.1 troca a senha **antes**.
- Girar a `APP_ENCRYPTION_KEY` destrói o 2FA de todos e o token do Mercado Livre (sem recifragem): por isso só com a chave vazada.
- O plano não automatiza a troca no Mercado Pago, no cofre nem nas contas externas: são passos humanos, listados aqui.
- Já geram alerta por e-mail (PR #70, R-122–R-124): "Encerrar todas as sessões do painel", a sessão derrubada por código errado, "2FA ativado/trocado" e usuário desativado. "Encerrar" e "Encerrar todas as outras" em Segurança não geram; o estorno feito direto no painel do Mercado Pago também não.
- O corte do "Encerrar todas" é **agora**: quem tem senha e código entra de novo até a credencial mudar (por isso §3.1/§3.2).
- Acompanhamentos do B3 sem número próprio de cada um: **R-128** (lista no RISK_REGISTER).
- **Deveres de casa do dono, ANTES de um incidente** (3ª revisão, B-12): ligar o 2FA nas contas externas (§3.2); guardar os
  códigos de recuperação fora do celular; **combinar quem é "quem tem o servidor"** e como achá-lo; **ensaiar este plano num banco
  `_test`** (inclusive o `docker compose run` no servidor real) uma vez, com a coordenação.

## 8. Revisão completa do PR #72 (16/10, conteúdo `6969cfa`, head `b062d23`) — o que mudou

| Achado | Decisão |
|---|---|
| **A-1** (ALTA) a receita da conta tomada reabria a tomada; não havia comando de senha | O break-glass do B1 agora **troca a senha** (revisão do #69, P-5); §3.1 reescrito na ordem senha → 2FA → sessões, com a ativação presa à sessão (P-3 do #69) e a troca de senha obrigatória antes da ativação |
| **A-2** (ALTA) girar as chaves por "backup vazou" destruía o 2FA e o token do ML sem proteger nada | §3.4: gatilho só "a própria chave vazou", com o aviso "girar = perder"; §3.8 nova para "backup vazou" (LGPD, senhas, aviso de golpe, sem girar) |
| **A-3** (ALTA) a receita pós-giro dependia da janela de 5 min do login | §3.4: por pessoa, o break-glass (senha + 2FA); nada de recuperação ou "Trocar de celular" (pedem o código, que não confere mais) |
| **M-1** o resumo não mostrava qual dado da loja mudou | mostra `campo: <chave>` a partir do `entityId`; teste com o escritor real (`updateSetting`) |
| **M-2** lista de ações incompleta | **PARCIAL.** Grupos novos (preços/cupons/frete/orçamentos; na 2ª revisão, também anomalias de pagamento e itens/condições do orçamento). **Fica:** a lista ainda é separada da dos alertas (#70) — unificar em `config/` quando o #70 entrar — e não há o teste estático "toda ação crítica cai num grupo" (R-128) |
| **M-3** logins errados escondiam as últimas ocorrências | **PARCIAL na 2ª revisão** (por grupo, `--limite`, tentativas erradas num grupo próprio — ainda enterrável dentro do grupo). **FEITO na 3ª** (§10, M-4): últimas **por ação** e `--acao` |
| **M-4** "Encerrar todas" não barrava desafios abertos nem aparelhos | **FEITO na 2ª revisão.** Desafios abertos consumidos **antes** das sessões; aparelhos **neutralizados** (sem apagar o histórico); login em voo comparado com a hora da troca de senha (N-2). **Fica:** por pessoa, os aparelhos não são neutralizados (R-128) |
| **M-5**, **M-6** onde rodar, "reiniciar" não aplica, segredos incompletos | §3.0 (comandos Docker copiáveis, `--force-recreate app worker`, conferir com ação real); §3.9 (tabela de todos os segredos; servidor tomado = reconstruir) |
| **M-7** testes e evidência | **PARCIAL.** Testes da sessão de quem clicou, concorrência, conteúdo hostil e sentinela; na 2ª revisão, da server action e do login em voo. **Fica:** scripts automatizados (hoje `comandos.log`, transcrição não literal) — R-128 |
| Baixos: B-1 (controle no terminal), B-4, B-5, B-6, B-7 (datas), B-8 (`por` do sistema), B-10, B-11, B-12 (R-127) | feitos neste ciclo; B-2, B-3, B-9, B-13, B-14 ficam para acompanhamento |

## 9. 2ª revisão do PR #72 (delta `b062d23..fbcf176`, comentário 6227009467) — desenho ANTES do código

| Achado | Decisão |
|---|---|
| **N-1** (ALTA) o plano não tirava o acesso criado pelo invasor; não havia comando de servidor | Passo **1b** (§2, §3.1a): conferir Usuários e desativar o desconhecido antes de trocar senhas; receita do §3.1 com o passo das contas do invasor. Comandos `ops:admin-deactivate` e `ops:admin-reactivate` (servidor, auditados como sistema com quem fez; desativar encerra sessões e logins no meio; não desativa o último administrador ativo). Testes de banco: administrador intruso desativado não entra; dono desativado pelo intruso é reativado. |
| **N-2** login "em voo" sobrevivia à troca de senha | O 1º passo do login guarda a hora da última troca de senha que viu **antes** de conferir a senha e só cria o desafio (ou a sessão) se ela não mudou; o 2º passo recusa desafio criado antes da troca; o bilhete e a sessão também são comparados com a hora da troca. No "Encerrar todas", desafios são consumidos **antes** das sessões. Plano: conta usada pelo invasor → Desativar ou senha provisória pelo administrador (§3.2). |
| N-3 apagar os aparelhos apagava evidência | Os aparelhos são **neutralizados** (o identificador do cookie deixa de valer), sem apagar linhas nem vínculos; a auditoria registra quantas sessões, desafios e aparelhos foram afetados. |
| M-3, M-2 (parte) | Grupo próprio para tentativas erradas (login, código, recuperação); grupo de anomalias de pagamento; itens e condições do orçamento; `product.cost.set`, `product.bundle.set` e `payment.refunded.without_settlement` entram; `inventory.movement.*` fica de fora de propósito (operação diária de estoque, volume alto). |
| N-4, N-5, N-6, N-7, N-8, N-10 | `--limite` até 200 (avisa acima disso) e opção desconhecida recusada; nota do `POSTGRES_PASSWORD`; o que fazer com cada achado (§3.5); texto honesto sobre a senha no terminal; transação do "Encerrar todas" com prazo de 20 s; `termSafe` tira também caracteres bidirecionais e de largura zero. |
| N-9 e os adiados | **R-128** (reservado ao B3) registra os acompanhamentos com dono: B-2, B-3, B-9, B-13, B-14, M-2 (lista única com o #70 e teste estático), M-3 (`--acao`), M-4 (aparelhos por pessoa), M-7 (scripts automatizados). A linha do R-127 volta para a ordem e não cita alertas que ainda não existem. |
| Enquanto o N-2 do #69 não estiver na `main` | O plano mantém o **comando de servidor** como saída principal para derrubar as sessões (§2, §3.1). |

**Impacto.** Dois comandos de servidor novos (desativar/reativar). O login passa a comparar o desafio e a sessão com a hora da troca de senha. O "Encerrar todas" neutraliza os aparelhos em vez de apagá-los. O resumo da auditoria ganha grupos. **Sem migration.**
**Rollback.** Reverter o código. Nada a desfazer no banco: aparelhos neutralizados só obrigam a 1ª entrada de cada um a aparecer como aparelho novo.

## 10. 3ª revisão do PR #72 (delta `fbcf176..d87e134`, comentário 6228434075) — desenho ANTES do código

Veredito CORREÇÃO: uma ALTA (A-1), quatro MÉDIAS (M-1 a M-4) e baixas. Ordem: este desenho → testes que falham antes
(`tests/db/emergency-review3.test.ts`, `docs/evidence/plano-de-emergencia/revisao3-before.log`) → código → depois. O #69 entrou de
novo (`e5ea0c8`): a recuperação passou a ser por HMAC, sem teto por pessoa — o código de recuperação certo do dono sempre entra.

| Achado | Decisão |
|---|---|
| **A-1** (ALTA) dono desativado ou rebaixado pelo invasor: "último administrador ativo" protegia a conta do invasor; não havia comando de papel; janela entre comandos | **Comando novo `pnpm ops:admin-restore-owner <e-mail do dono> "<quem — motivo>"`**, que faz tudo numa **transação só, com as linhas travadas**: (1) **desativa todos os OUTROS administradores ativos** (só administrador mexe em usuários: sem outro administrador ativo, ninguém redefine a senha do dono no meio da receita); (2) **restaura o dono**: reativa, devolve o papel de administrador, gera senha provisória nova (mostrada uma vez, troca obrigatória), zera o 2FA (segredo, códigos, bloqueio); (3) **encerra todas as sessões do painel**, recusa os logins no meio e neutraliza os aparelhos (o mesmo do "Encerrar todas"). Auditoria `auth.owner_restored` (sistema, com quem fez, quem foi desativado e o que o dono tinha antes). Não há janela **entre comandos**: quando o comando termina, a única conta de administrador ativa é a do dono, com uma senha que só o terminal viu (4ª revisão, §11: a requisição já autorizada em voo é o M4-1; o restore passa a desativar todas as contas, M4-2). Depois, o dono reativa pela tela os administradores legítimos, **com senha provisória e 2FA novos** (o invasor pode ter trocado os deles). **`ops:admin-deactivate` no servidor desativa também o último administrador** (é a saída de recuperação) e avisa "nenhum administrador ativo agora — rode `ops:admin-restore-owner`"; na tela a trava continua (ninguém se tranca fora pelo painel). |
| **M-1** pelo servidor não dava para saber QUAL conta foi criada, promovida ou desativada | Comando novo **`pnpm ops:admin-list-users`** (só leitura: e-mail, nome, papéis, ativo, 2FA, criado em, último acesso, quem criou). No resumo da auditoria, as ações de conta, 2FA e as tentativas erradas mostram a **conta-alvo** (`conta: e-mail`) e, na criação e na troca de papéis, os papéis. |
| **M-2** ordens contraditórias; mensagens que empurravam a reativação antes da troca de senha | **Uma ordem só** em todo o plano (§2, §3.1, §3.1a, §5): conta do dono tomada, desativada ou rebaixada → `ops:admin-restore-owner`; conta desconhecida com o dono no controle → Desativar (tela ou servidor); conta promovida → tirar o papel **e** gerar senha provisória **e** redefinir o 2FA. As mensagens dos comandos dizem o próximo passo certo (reativar pelo servidor avisa: "a pessoa entra com a senha e o 2FA que a conta tem — se o invasor pode ter mexido, use `ops:admin-restore-owner` (dono) ou redefina senha e 2FA antes"). §3.0 com a linha Docker de cada comando; §6 e `comandos.log` refeitos (B-7). |
| **M-3** as três defesas do N-2 não tinham teste | Testes de banco: desafio criado antes da troca de senha → `completeAdminLogin` recusa; sessão pendente criada antes → `consumeLoginTicket` nulo; sessão ativa criada antes → `resolveAdminSession` nulo; o teste do intruso confere `revokedAt` (B-3; feito de fato na 4ª revisão, B4-1). |
| **M-4** o resumo ainda era enterrável (o §8 dizia "FEITO") | As últimas ocorrências passam a vir **por AÇÃO** (N de cada uma; padrão 5): logins certos em laço ou a tela de ativação alternando não empurram `user.created`, `auth.mfa.locked` ou `auth.mfa.recovery_failed` para fora. Opção **`--acao <ação>`** (só aquela ação, até 200). §8 corrigido: o M-3 antigo foi PARCIAL até aqui. |
| B-1 | O ramo sem 2FA do 1º passo e o bilhete conferem `is_active` sob a trava: sessão nascida durante a desativação não revive na reativação. |
| B-5 | `termSafe` remove toda a categoria Unicode de controle e formato (`\p{Cc}`, `\p{Cf}`, `\p{Zl}`, `\p{Zp}`), inclusive U+061C e U+2060–2064. |
| B-6 | Entram nos grupos: conversa iniciada pela loja (`support.case.started_by_staff`, `support.staff_message`, `support.staff_conversation.limit_reached`), exceções de pagamento resolvidas/cientes (`payment.exception.*`), produto alterado e publicado/tirado, pedido cancelado e etiqueta de devolução. |
| B-8 | O "quem — motivo" sem aspas não perde palavras: o comando junta o resto da linha. |
| B-2, B-4, B-9 a B-13 | B-4 (mensagem do "último administrador" para conta já inativa) some com o A-1 no servidor. B-2 (impasse raro entre login e troca de senha), B-9, B-10, B-11 (contagem do último administrador fora da transação na TELA), B-12 (deveres de casa: ensaiar o plano num banco `_test`, combinar antes quem tem o servidor — escritos no §7) e B-13 entram no R-128, com o "se der erro de impasse, rode de novo" no §5. |
| CI de `d87e134` (run 38992348907) | Teste estático `r82-ip-followup` procurava a 1ª linha antiga do `beginAdminLogin`; passa a conferir que o contexto chega intacto ao `loginWithCredentials` dentro da função (o N-2 pôs a leitura da hora da troca antes). |

**Impacto.** Dois comandos de servidor novos (`ops:admin-restore-owner`, `ops:admin-list-users`); `ops:admin-deactivate` passa a
desativar também o último administrador. O resumo da auditoria mostra a conta-alvo e as últimas por ação. **Sem migration** (os
motivos de encerramento usados já existem no CHECK do B1). Nada muda para o cliente.

**Rollback.** Reverter o código. Nada a desfazer no banco: contas desativadas pelo `restore-owner` continuam desativadas (o dono
reativa pela tela) e as sessões encerradas só obrigam a entrar de novo.

## 11. 4ª revisão do PR #72 (delta `d87e134..8baff52`, comentário 6229919442) — desenho ANTES do código

Veredito CORREÇÃO (escopo pequeno): três MÉDIAS (M4-1 a M4-3) e baixas. Ordem: este desenho → testes que falham antes
(`tests/db/emergency-review4.test.ts`, `docs/evidence/plano-de-emergencia/revisao4-before.log`) → código → depois. O #69 entra de
novo (4ª revisão dele: código de recuperação também troca de celular — o "perdi o celular" deixa de precisar do servidor).

| Achado | Decisão |
|---|---|
| **M4-1** "sem janela" valia ENTRE comandos: a requisição do painel que já passou da reautenticação gravava DEPOIS do commit do `restore-owner` (senha provisória do invasor por cima, administrador novo) | **Código:** todo escritor de conta do painel (`createUser`, `setUserRoles`, `setUserActive`, `resetUserPassword`, `resetUserMfa`, `changeOwnPassword`) passa a **reconferir quem age DENTRO da transação que grava**: trava a linha da pessoa que age (`FOR SHARE`) e recusa se ela foi desativada ou se a sessão dela foi encerrada. O `restore-owner` trava as mesmas linhas (`FOR UPDATE`) e, desde a 5ª revisão (M5-1, §13), a **tabela** de contas antes de escolher quem desativar: ou o escritor termina antes (e o restore, que esperou a trava da tabela, enxerga a conta e a desativa), ou espera o restore e encontra a conta desativada e a sessão encerrada — nunca grava depois. `changeOwnPassword` grava só se a senha ainda é a que ele conferiu (compara `password_changed_at` sob a trava). Um impasse entre os dois (40P01) desfaz um deles inteiro: se for o restore, rode de novo (§3.0). **Plano:** "pare o `app` durante o `restore-owner`" (`docker compose … stop app` → comando → `start app`) e o texto exato no lugar de "sem janela": sem janela entre comandos; com o app parado, nenhuma requisição em voo. |
| **M4-2** o restore devolvia o PAINEL, não a loja: contas não administradoras do invasor seguiam ativas e o plano mandava pular a revisão | O `restore-owner` desativa **todas** as outras contas ativas do painel (administradores e equipe), no lado seguro da regra do dono ("na dúvida, bloquear"), e lista na saída quem desativou, com os papéis. O dono reativa a equipe pela tela, **com senha provisória e 2FA novos** (M4-3 trava isso). A linha 1 do §2 deixa de mandar pular o passo 2. |
| **M4-3** reativar pela TELA não trocava senha nem 2FA — o A-1 dependia de disciplina | Reativar uma conta que foi desativada **pelo servidor** (`restore-owner` ou `ops:admin-deactivate`) passa a exigir, antes, **senha provisória nova** (gerada depois da desativação) **e** o 2FA redefinido; senão a tela recusa e diz o que falta. Desativação feita pela tela segue como hoje (férias, desligamento). |
| **B4-1** o §10 dizia que o teste do intruso conferia `revokedAt` | O teste passa a conferir `revokedAt` da sessão do intruso (não só "sessão nula", que passava pela conta inativa) e a limpeza mexe só no que ele mudou. |
| **B4-2** senha provisória sem prazo e impressa sem conferir o terminal | Sem terminal interativo, o comando **recusa** (a não ser com `--confirmar <e-mail>`, para o ensaio); a saída e o plano dizem: entregue a senha ao dono **agora**; se ele não entrar em 15 minutos, rode de novo (vale só a senha da última execução — B4-10). |
| **B4-4** "criada por sistema/instalação" sem registro | Texto honesto: "sem registro de criação no painel"; a lista mostra também "troca de senha pendente", "senha trocada em" e sessões abertas. |
| **B4-5** e-mails cortados em 20 caracteres | Limite próprio de 80 na lista de papéis do resumo. |
| **B4-7** ordem do passo 2 com o dono no controle | Desativar o suspeito **primeiro**, depois "Encerrar todas"; na dúvida, `restore-owner`. |
| **B4-9** sem eco nem confirmação da conta-alvo; sósia de e-mail | O comando mostra a conta (criada em, por quem, último acesso, papéis) e pede para **digitar o e-mail de novo**; avisa em destaque quando a conta foi criada por outra conta, é recente (menos de 30 dias) ou nunca entrou. |
| **B4-12** "perdi o celular e os códigos" (sem ataque) | Linha nova no §5: `ops:admin-reset-2fa` no dono — nunca o `restore-owner`, que derruba a equipe. |
| B4-3 | O teste estático do r82 barra também atribuição a propriedade (`ctx.x =`), `Object.assign(ctx` e `delete ctx.`. |
| B4-15 | §3.0: `docker compose … run --rm --build` (ou conferir que a imagem tem o comando) — imagem antiga não tem os scripts do #72. |
| B4-6, B4-8, B4-10 (impasse; a saída já diz "vale a última"), B4-11, B4-13, B4-14 | **R-128** (acompanhamentos do B3), com dono e condição. |

**Cenários de falha.** Requisição do invasor já autorizada durante o restore: espera a trava e é recusada (teste com a trava
segura). Restore durante a requisição: a requisição termina antes e o restore, que espera a trava da tabela, enxerga a conta e a desativa (M5-1). Impasse: um dos dois é desfeito
inteiro; o restore roda de novo. Restore rodado duas vezes: vale a senha da última; ninguém a mais é desativado. Operador digita o
e-mail errado: a confirmação recusa. Conta da equipe desativada pelo restore reativada às pressas: a tela recusa sem senha e 2FA
novos. Banco fora: nada pela metade, a senha não é impressa.

**Impacto.** Os escritores de conta fazem uma leitura travada a mais (contas de equipe: poucas, raramente escritas). O restore
passa a desativar também a equipe (o dono reativa pela tela, com senha e 2FA novos). Reativar conta desativada pelo servidor pede
senha provisória e 2FA redefinido antes. **Sem migration.**

**Rollback.** Reverter o código. Nada a desfazer no banco: contas desativadas continuam desativadas (o dono reativa pela tela) e
sessões encerradas só obrigam a entrar de novo.

## 12. Ajustes da coordenação depois da 4ª revisão (17/10) e junção do #69 `29aaa6f` — desenho ANTES do código

| Item | Decisão |
|---|---|
| Voltar a equipe depois do `restore-owner` (pedido da coordenação) | Uma pessoa por vez, **depois de conferir a auditoria** (§3.5). Pela tela: "Gerar senha provisória" + "Redefinir 2 etapas" + "Reativar". Sem o painel, no servidor: `ops:admin-reset-2fa <e-mail>` (senha provisória + 2FA zerado) e depois `ops:admin-reactivate <e-mail>`. O comando do restore termina mandando o dono **avisar a equipe** (as contas foram desativadas de propósito; cada pessoa volta com senha nova e 2FA refeito). |
| A reativação pelo SERVIDOR também exige senha e 2FA novos | Para o passo acima não reabrir o M4-3: `ops:admin-reactivate` de uma conta desativada pelo servidor (incidente) recusa enquanto a senha provisória não for gerada **depois** da desativação e o 2FA não for zerado — a mesma regra da tela. Teste antes. |
| §3.4, linha da `APP_ENCRYPTION_KEY` (A-5 da 5ª revisão do #69) | O motivo "Trocar de celular pede o código do aplicativo" deixou de ser verdade: com os códigos de recuperação (que não dependem dessa chave), cada pessoa entra com um e troca de celular com outro **junto com a senha**; sem os códigos, `ops:admin-reset-2fa` no servidor. Não gire o `AUTH_SECRET` junto: ele invalida os códigos. |
| B-9 em dois riscos (A-7 da 5ª revisão do #69) | Fica só no R-128 (c); o R-134 (e) aponta para ele. O `restore-owner` já confirma o e-mail (4ª revisão, B4-9); os outros comandos ainda não. |

**Impacto.** Reativar pelo servidor uma conta desativada no incidente pede, antes, o `ops:admin-reset-2fa`. **Rollback:** reverter o
código; nada no banco muda.

## 13. 5ª revisão do PR #72 (head `23573f9`, comentário 6232018772) — desenho ANTES do código

Uma MÉDIA (M5-1) e baixas. Já feitas no `f07f8b5` (§12): B5-2 (a reativação pelo servidor exige senha e 2FA novos), B5-6 (motivo do
§3.4) e B5-8 (B-9 num risco só). Ordem: este desenho → testes que falham antes (`tests/db/emergency-review6.test.ts`,
`docs/evidence/plano-de-emergencia/revisao6-before.log`) → código → depois.

| Achado | Decisão (coordenação: corrigir, não aceitar como residual) |
|---|---|
| **M5-1** "fantasma no restore": a seleção travada pega as contas ativas da FOTO do início do comando; uma conta criada ou reativada por uma requisição que já tinha gravado e ainda não confirmado sobrevive ao restore | O `restore-owner` abre com `LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE`: toda gravação em `users` (criar, reativar, mudar senha) que já começou termina **antes** — e a seleção, feita depois, enxerga e desativa a conta —, e toda gravação que chega depois espera o fim do restore (e o escritor, reconferido sob trava, encontra a própria conta desativada e é recusado). Quando a ordem das travas cruza (o escritor travou a própria conta e o restore travou a tabela), o Postgres desfaz um dos dois inteiro (`40P01`): se for o restore, rode de novo (§3.0). No fim, o comando relê e imprime as contas ativas além do dono (deve ser nenhuma). Testes com o **escritor primeiro**: "Criar usuário" e "Reativar" seguros no meio da gravação (sem confirmar) enquanto o restore começa. |
| **B5-1** "Desativar" de novo uma conta já desativada pelo servidor apagava a marca da guarda do M4-3 | Desativar uma conta já desativada (ou reativar uma já ativa) pela tela é recusado ("nada a mudar"), sem auditoria nova: a última desativação continua sendo a do servidor. |
| **B5-9** `--confirmar` pulava a confirmação no terminal também em produção | `--confirmar` só vale com banco `_test` (ensaio); em produção, só no terminal interativo. |
| **B5-5** frases falsas | "a única conta ativa é a do dono" passa a ser verdade (M5-1) e diz o caso do impasse; §4 "todas as outras contas"; §11 sem "o restore grava por cima"; o cabeçalho do comando diz que os 15 minutos são instrução. |
| **B5-7** o teste do r82 não barrava `??=`, `||=`, `&&=`, `Reflect.set(ctx` e `Object.defineProperty(ctx` | Barrados também. |
| B5-3, B5-4, B5-10, I-1 | **R-128**: a sessão do ator lida sem trava (pequeno com a ordem B4-7); impasse escritor × restore (fecha no lado seguro, "rode de novo"); testes de `setUserRoles`/`resetUserMfa` durante o restore; `Actor.sessionId` opcional. |

**Cenários de falha.** Escritor grava antes do restore e confirma no meio: o restore espera a trava da tabela e o desativa. Escritor
chega depois: espera o restore e é recusado (conta desativada). Ordem cruzada: impasse, um dos dois é desfeito inteiro. Restore
rodado com o app parado (o recomendado): nenhuma gravação em voo, nada disso acontece.

**Impacto.** Durante o restore (frações de segundo), toda gravação em `users` espera — inclusive o "último acesso" de um login.
**Rollback:** reverter o código; nada a desfazer no banco.

## 14. 6ª conferência do PR #72 (head `95d4743`, comentário 6232754282) — desenho ANTES do código

Uma MÉDIA (N-1) e baixas. Ordem: este desenho → testes que falham antes (`tests/db/emergency-review7.test.ts`,
`src/components/admin/__tests__/impact-panel-step-up.test.ts`, `docs/evidence/plano-de-emergencia/revisao7-before.log`) → código →
depois.

| Achado | Decisão (coordenação: corrigir, não aceitar) |
|---|---|
| **N-1** "conta adormecida": o invasor gera a senha de uma funcionária B e desativa B pela tela ANTES do restore; o restore só escolhe as contas ativas, então B não recebe a marca do servidor, e depois o dono (ou `ops:admin-reactivate`) reativa B sem a guarda — com a senha que o invasor conhece | A guarda da reativação (tela **e** servidor) passa a ter um **marco**: o mais recente entre (a) a última desativação da conta, se veio do servidor (como antes), e (b) o último `auth.owner_restored`, se a conta **já estava inativa** nele (a última desativação é anterior ao restore, ou não há desativação registrada) — qualquer que tenha sido a via da desativação. Com marco, só reativa com **senha provisória gerada depois do marco** e **2FA zerado** (tela: "Gerar senha provisória" + "Redefinir 2 etapas"; servidor: `ops:admin-reset-2fa`). A operação normal não muda: conta desativada pela tela **depois** do último restore (férias, desligamento) volta sem a guarda. O restore passa a **listar as contas que já estavam inativas** (na saída do comando e na auditoria `auth.owner_restored`, `alreadyInactive`), e o §3.1, passo 3, diz "inclusive as que já estavam inativas antes do comando". |
| **N-2** impasse com uma gravação do painel mostrava o erro cru do Prisma | O restore reconhece o impasse (`40P01`/`P2034`) e a trava ocupada (`55P03`) e responde, em português: "nada foi mudado — PARE o app e rode o comando de novo". |
| **N-3** `LOCK TABLE` sem prazo deixava as gravações em `users` na fila atrás dele | `SET LOCAL lock_timeout = '5s'` antes do `LOCK TABLE`: com a tabela ocupada por mais de 5 s, o restore desiste inteiro (mensagem do N-2) em vez de enfileirar os logins do painel. |
| Texto do aviso de impacto (achado nas capturas S) | Nas ações de acesso (`access.*`: Trocar de celular, Gerar códigos, Encerrar todas, Usuários), a linha "Confirmação" diz que o código é pedido **toda vez** — como o campo e o servidor já fazem; nas outras ações críticas continua "se você não confirmou nos últimos 5 minutos". A regra "ações de acesso pedem sempre" passa a morar em `config/admin-actions.ts` (`stepUpAlwaysFresh`), lida pelo servidor e pelo aviso (que também roda no navegador). |
| N-4 a N-9 | **R-128** (y)–(ad), com dono e condição. |

**Cenários de falha.** Conta desativada pela tela antes do restore e reativada pela tela ou pelo servidor sem senha nova: recusada.
Com senha provisória gerada **antes** do restore (a do invasor): recusada. Com senha nova depois do restore e 2FA zerado: passa.
Restore com uma gravação em `users` presa há mais de 5 s: desiste inteiro, nada muda, mensagem "PARE o app". Clique duplo e
concorrência: a guarda roda sob a trava da linha (`FOR UPDATE`), como antes.

**Impacto.** Depois de um restore, reativar uma conta que já estava inativa pede o mesmo que reativar uma conta desativada pelo
restore. Nenhuma tabela nova, nenhuma migration. **Rollback:** reverter o código; nada a desfazer no banco (a guarda só lê a
auditoria).
