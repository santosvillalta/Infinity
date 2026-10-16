# Plano de emergência — o que fazer se alguém invadir (ou tentar invadir) a loja

> [Índice da documentação](../README.md) › **Lançamento**

> Item **B3** da fila da coordenação (pedido do dono, 15/10/2026: "segurança tanto interna como externa deve ser um dos focos
> da loja"). Branch `claude/emergency-plan`, empilhada sobre o B1 (#69: 2FA e sessão no servidor) — os comandos novos usam a
> sessão do servidor do B1. Documento escrito **antes** dos comandos (rito completo: acesso). Linguagem para o dono; os passos
> técnicos dizem quem faz. **Revisado depois da revisão completa do PR #72 (§8)** — as receitas mudaram.

## 1. Quando usar

Qualquer um destes sinais:
- entrada em **aparelho novo** que ninguém da equipe reconhece (hoje fica na auditoria; o e-mail de alerta chega quando os
  alertas da loja estiverem ligados — PR de alertas, R-122–R-124);
- **código errado várias vezes** (alguém acertou a senha de uma conta do painel);
- **código de recuperação usado** ou **2FA redefinido** sem ninguém ter pedido;
- dado da **Empresa** (WhatsApp, e-mail, endereço), **política**, **preço**, **frete** ou **promoção** mudado sem ninguém ter mudado;
- **estorno** que ninguém fez, ou cobrança/estorno estranho no painel do Mercado Pago;
- suspeita de que uma senha, o servidor, o arquivo de segredos (`.env.production`) ou um backup vazou;
- cliente avisando de mensagem estranha "da Infinity" (golpe em nome da loja).

**Regra de ouro:** calma, nesta ordem, anotando a hora de cada passo. Na dúvida, faça o passo — os passos 1 e 2 são seguros
(no máximo obrigam todo mundo a entrar de novo). O passo 4 (trocar chaves) **não** é: só com o motivo certo (§3.4).

**Alerta falso:** alerta de verdade da loja **nunca traz link de login** nem pede senha ou código. E-mail "da Infinity" com
link para entrar é golpe — não clique; entre digitando o endereço do painel.

## 2. A ordem (resumo de uma página)

| # | O quê | Quem faz | Onde |
|---|---|---|---|
| 0 | Anotar a hora e o que foi visto | dono | papel ou celular |
| 1 | **Derrubar TODAS as sessões do painel** | dono (painel) ou quem tem o servidor | Usuários → "Encerrar todas as sessões do painel" · ou no servidor (§3.0) `pnpm ops:admin-revoke-sessions "<quem — motivo>"` |
| 2 | **Trocar as senhas** (painel e contas externas). Se a **conta do dono** foi tomada: receita do §3.1 (senha → 2FA → sessões) | dono e equipe · quem tem o servidor | §3.1 e §3.2 |
| 3 | **Mercado Pago:** renovar a chave de acesso e o segredo do webhook; conferir estornos (**não estornar durante a troca**) | quem tem o servidor + dono no painel do MP | §3.3 |
| 4 | Trocar `AUTH_SECRET` / `APP_ENCRYPTION_KEY` **só se a própria chave pode ter vazado** (servidor, `.env.production`, cofre, máquina com o arquivo) — **nunca** por "backup vazou" | quem tem o servidor | §3.4 |
| 5 | **Revisar a auditoria** | quem tem o servidor (mostra ao dono) | `pnpm ops:security-audit --horas 72` |
| 6 | **Avisar clientes e a ANPD** se dados pessoais vazaram (LGPD) — inclui "backup vazou" (§3.8) | dono, com advogado | §3.6 e §3.8 |
| 7 | Registrar o que houve e o que foi feito | dono + coordenação | `vigilancia-seguranca.md` e RISK_REGISTER |

Servidor tomado (alguém mexeu na máquina): §3.9 — este plano sozinho **não basta**.

## 3. Passo a passo

### 3.0 Onde rodar os comandos (produção com Docker)
Os comandos `pnpm ops:*` rodam **no servidor**, num contêiner novo da mesma imagem, que lê o `.env.production`:

```
docker compose -f docker-compose.prod.yml run --rm migrate pnpm ops:admin-revoke-sessions "Nome — motivo"
docker compose -f docker-compose.prod.yml run --rm migrate pnpm ops:admin-reset-2fa <e-mail> "Nome — motivo"
docker compose -f docker-compose.prod.yml run --rm migrate pnpm ops:security-audit --horas 72
```

Depois de **mudar um segredo** no `.env.production`, recriar o app **e** o worker (o `restart` não relê o arquivo e o worker é
um contêiner separado):

```
docker compose -f docker-compose.prod.yml up -d --force-recreate app worker
```

Conferir com uma ação real, não só com o relatório de prontidão (que confere presença e formato): por exemplo, "Verificar
situação no Mercado Pago" num pedido recente depois de trocar a chave do Mercado Pago.

### 3.1 Derrubar todas as sessões do painel (passo 1) e a conta do dono tomada
- **No painel** (administrador com 2FA ativo): **Usuários → Emergência → "Encerrar todas as sessões do painel"**. Pede o código
  do aplicativo **toda vez** (ação de acesso). Encerra **todas** as sessões abertas de **todas** as pessoas, **inclusive a sua**;
  recusa os logins que estavam no meio (código ainda não digitado) e esquece os aparelhos conhecidos — a próxima entrada de
  qualquer um, inclusive do invasor, aparece como **aparelho novo** na auditoria.
- **No servidor** (quando ninguém consegue entrar no painel, ou o administrador está sem 2FA): `pnpm ops:admin-revoke-sessions
  "Nome — motivo"` (§3.0). Mesmo efeito.
- Fica na auditoria (`auth.sessions.revoked_all`, com quem fez e quantas sessões).
- **Conta do dono tomada** (2FA trocado por outra pessoa, ou senha + código roubados) — **ordem: senha → 2FA → sessões**:
  1. no servidor, `pnpm ops:admin-reset-2fa <e-mail do dono> "Nome — motivo"` (§3.0). Numa transação só, ele **troca a senha**
     (mostra uma senha provisória **uma vez**, no terminal), **zera o 2FA** e **encerra as sessões** dessa conta. Quem tinha a senha
     antiga não entra mais;
  2. `pnpm ops:admin-revoke-sessions "Nome — motivo"` (as sessões de todo mundo);
  3. o dono entra com a senha provisória → o painel **obriga a trocar a senha primeiro** → depois **obriga a ativar o 2FA** com o
     celular dele. A ativação fica presa à sessão do dono: outra sessão não vê o QR nem confirma (B1, revisão do #69, P-3).

### 3.2 Trocar as senhas (passo 2)
- **Painel:** cada pessoa em **Trocar senha** (a troca já encerra as sessões dela); para a equipe, **Usuários → Gerar nova senha
  provisória** (a pessoa troca no 1º acesso; a senha nova também zera o bloqueio do código). Se a conta de alguém foi usada pelo
  invasor, **Usuários → Redefinir 2 etapas** também. As ações de Usuários pedem o código do aplicativo toda vez.
- **Contas externas**, com a verificação em duas etapas ligada em todas: e-mail do dono, hospedagem/servidor, banco de dados,
  cofre de segredos, GitHub, **Mercado Pago**, Mercado Livre, Resend (e-mail), domínio/DNS.
- Depois: conferir em **Segurança** (painel) que só as suas sessões estão abertas.

### 3.3 Mercado Pago (passo 3)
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

### 3.4 Trocar `AUTH_SECRET` e `APP_ENCRYPTION_KEY` (passo 4 — só se a própria chave pode ter vazado)
**Quando:** só se o **servidor**, o **`.env.production`**, o **cofre** ou a **máquina de quem tem o arquivo** podem ter sido
lidos. **Não** por "backup vazou": o backup é só o banco (`pg_dump`) e as chaves **não** estão nele — girar não protege nada e
destrói dados (§3.8).

**Girar `APP_ENCRYPTION_KEY` = perder o 2FA de TODA a equipe e o token do Mercado Livre.** Não há ferramenta de recifragem (a
chave é uma só, sem chave anterior). A chave protege só os segredos do 2FA e o token do Mercado Livre.

Gerar o valor novo com `openssl rand -base64 32`, trocar no `.env.production`, recriar app e worker (§3.0) e rodar
`pnpm ops:readiness`.

| Segredo | O que deixa de valer na hora | O que fazer depois |
|---|---|---|
| `AUTH_SECRET` | **Todos os logins do painel** (todos entram de novo; rode também o "Encerrar todas", senão as sessões aparecem como abertas na tela Segurança). **Códigos de verificação já enviados a clientes**, os **acessos a pedido e orçamento abertos por código** (cookies assinados — R-77: sem chave anterior aceita por um período), os **tetos de código errado por e-mail** (R-88: recomeçam do zero) e **logins com o Google em andamento**. As contas de cliente continuam logadas | avisar a equipe; clientes que estavam vendo um pedido/orçamento pedem um código novo (a tela já explica) |
| `APP_ENCRYPTION_KEY` | **Segredos do 2FA** de toda a equipe e o **token do Mercado Livre** ficam ilegíveis — o código do aplicativo não confere mais | para **cada pessoa** da equipe, no servidor: `pnpm ops:admin-reset-2fa <e-mail> "Nome — chave girada"` (§3.0), que troca a senha e zera o 2FA; a pessoa entra com a senha provisória, troca e ativa o 2FA de novo. **Não** dependa de código de recuperação nem de "Trocar de celular" (pede o código do aplicativo, que não confere mais). Reconectar o Mercado Livre em **Integrações** |

Não troque os dois ao mesmo tempo: troque o `AUTH_SECRET`, confirme que entra, depois a `APP_ENCRYPTION_KEY`.

### 3.5 Revisar a auditoria (passo 5)
- No servidor: `pnpm ops:security-audit --horas 72` (ou `--desde 2026-10-15 [--ate 2026-10-16]`, `--limite 20` por grupo).
  Mostra, sem segredos: **entradas no painel** (certas, erradas, bloqueadas, aparelho novo, pedido de código, código errado,
  código de recuperação usado, reautenticação errada e sessão encerrada por isso), **contas, 2FA e sessões** (criação, papéis,
  senhas, 2FA começado/ativado/trocado/redefinido, sessões derrubadas), **dinheiro** (estornos), **preços, cupons, frete e
  orçamentos** (preço, faixas, opção de venda, cupom, faixa e opções de frete, orçamento enviado e convertido, promoções) e
  **loja e integrações** (dados da Empresa — com o **campo** que mudou —, política, Mercado Livre, importação, códigos de cliente
  liberados). As últimas ocorrências vêm **por grupo** (uma enxurrada de logins errados não esconde a criação de um usuário).
- O que procurar: entradas de aparelho novo fora do horário da equipe; código errado repetido; papéis ou senhas mudados sem pedido;
  estornos que ninguém fez; preço ou frete grátis mudado; WhatsApp/e-mail da Empresa trocado; Mercado Livre conectado a outra conta.
- Mais detalhe (quem tem o banco): a tabela `audit_logs` (consulta só de leitura, por `created_at` e `action`).
- Hoje **não há tela de auditoria no painel** (R-127): o dono pede a quem tem o servidor para rodar o comando e mostrar.

### 3.6 Avisar clientes e a ANPD (passo 6 — LGPD)
- Se dados pessoais de clientes (nome, e-mail, telefone, endereço, CPF/CNPJ) podem ter vazado: **falar com o advogado no mesmo
  dia**. A regra da ANPD sobre comunicação de incidentes (Resolução CD/ANPD nº 15/2024) prevê comunicar a ANPD e os titulares
  afetados, quando o incidente puder causar risco ou dano relevante, em prazo curto (dias úteis) — **conferir com o advogado o
  prazo e a forma** (este documento não substitui orientação jurídica).
- O aviso ao cliente diz: o que aconteceu, quais dados, quando, o que a loja já fez e o que ele deve fazer (desconfiar de
  mensagens pedindo pagamento ou senha). **Nunca** pedir dados ou pagamento no próprio aviso.
- Se for golpe em nome da loja (mensagem falsa), avisar nas redes/WhatsApp da loja e registrar boletim de ocorrência.

### 3.7 Depois (passo 7)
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
| `DATABASE_URL` (senha do banco) | banco/hospedagem | o app até recriar |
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
| `pnpm ops:admin-reset-2fa <e-mail> "<quem — motivo>"` (B1) | troca a senha (provisória mostrada uma vez), zera o 2FA e encerra as sessões da conta | só no servidor; auditoria como sistema com o nome de quem fez; a senha nunca vai para log ou auditoria |
| `pnpm ops:security-audit [--horas N \| --desde AAAA-MM-DD [--ate AAAA-MM-DD]] [--limite N]` | resumo da auditoria de segurança do período: contagens por ação e últimas ocorrências **por grupo** | só leitura; nunca mostra segredo, código, token ou hash; e-mail só o de quem agiu (e o digitado nas tentativas erradas de login); texto limpo de caracteres de controle; data inválida recusada |

## 5. Cenários de falha

| Cenário | O que acontece |
|---|---|
| Invasor clica "Encerrar todas as sessões" | precisa do código do aplicativo da conta, digitado na hora; se tiver, só tira todo mundo — o dono entra de novo e segue este plano |
| Invasor com senha + código guardou um login no meio (desafio aberto) antes do "Encerrar" | o desafio é recusado ("entre de novo"): o "Encerrar" consome os desafios abertos |
| Invasor volta pelo mesmo navegador depois do "Encerrar" | aparece como **aparelho novo** (os aparelhos conhecidos foram esquecidos) |
| Clique duplo / dois administradores ao mesmo tempo | idempotente: a 2ª vez encerra 0 sessões; as duas ficam na auditoria |
| Banco fora do ar | o comando falha com erro (nada pela metade: uma transação só); repetir quando voltar |
| Ninguém consegue entrar no painel | comandos de servidor (§3.0): `ops:admin-reset-2fa` (senha + 2FA) e `ops:admin-revoke-sessions` |
| Enxurrada de logins errados no período | não esconde nada: as últimas ocorrências vêm por grupo |
| Nome de funcionário com caracteres de controle (tentando reescrever a linha no terminal) | o resumo remove os caracteres de controle e corta textos longos |
| Dado pessoal no resumo | só o e-mail de quem agiu e o digitado em tentativas erradas (para ver ataque de senha); nada de cliente além disso; o resumo fica no terminal de quem tem o servidor |

## 6. Impacto e rollback
- Código: uma função no serviço de sessões do B1 (que também consome desafios abertos e esquece aparelhos), uma action e um bloco
  na tela Usuários (com o painel de impacto e o campo do código), dois scripts de operação e um serviço de leitura da auditoria.
  **Sem migration**, sem mudança para o cliente. A troca de senha pessoal, a redefinição de senha e a do 2FA também passam a
  recusar os logins no meio daquela pessoa.
- Rollback: reverter o PR; nada a desfazer no banco (o comando só marca sessões como encerradas, desafios como usados e apaga a
  lista de aparelhos conhecidos — quem foi tirado entra de novo, e a 1ª entrada de cada um aparece como aparelho novo).

## 7. Riscos residuais
- **R-127 (LOW):** sem tela de auditoria no painel — a revisão depende de quem tem o servidor (o comando novo mitiga).
- **R-77 (LOW, já registrado):** trocar o `AUTH_SECRET` derruba todos os acessos assinados de uma vez (sem chave anterior).
- **R-126 (MEDIUM, do B1):** o 1º cadastro do 2FA pede só a senha — por isso a receita do §3.1 troca a senha **antes**.
- Girar a `APP_ENCRYPTION_KEY` destrói o 2FA de todos e o token do Mercado Livre (sem recifragem): por isso só com a chave vazada.
- O plano não automatiza a troca no Mercado Pago, no cofre nem nas contas externas: são passos humanos, listados aqui.
- Alertas por e-mail de "sessões derrubadas" e de "2FA ativado/trocado" são do PR de alertas (R-122–R-124), ainda fora.

## 8. Revisão completa do PR #72 (16/10, conteúdo `6969cfa`, head `b062d23`) — o que mudou

| Achado | Decisão |
|---|---|
| **A-1** (ALTA) a receita da conta tomada reabria a tomada; não havia comando de senha | O break-glass do B1 agora **troca a senha** (revisão do #69, P-5); §3.1 reescrito na ordem senha → 2FA → sessões, com a ativação presa à sessão (P-3 do #69) e a troca de senha obrigatória antes da ativação |
| **A-2** (ALTA) girar as chaves por "backup vazou" destruía o 2FA e o token do ML sem proteger nada | §3.4: gatilho só "a própria chave vazou", com o aviso "girar = perder"; §3.8 nova para "backup vazou" (LGPD, senhas, aviso de golpe, sem girar) |
| **A-3** (ALTA) a receita pós-giro dependia da janela de 5 min do login | §3.4: por pessoa, o break-glass (senha + 2FA); nada de recuperação ou "Trocar de celular" (pedem o código, que não confere mais) |
| **M-1** o resumo não mostrava qual dado da loja mudou | mostra `campo: <chave>` a partir do `entityId`; teste com o escritor real (`updateSetting`) |
| **M-2** lista de ações incompleta | grupo novo "Preços, cupons, frete e orçamentos" (preço, faixas, opção de venda, cupom, frete, orçamento enviado/convertido, promoções); início de 2FA, pedido de código, reautenticação errada, importação; teste com o escritor real (preço) |
| **M-3** logins errados escondiam as últimas ocorrências | últimas ocorrências **por grupo** e `--limite`; teste com 100 falhas + 1 usuário criado |
| **M-4** "Encerrar todas" não barrava desafios abertos nem aparelhos | consome os desafios abertos e apaga os aparelhos conhecidos na mesma transação; por pessoa, as revogações (troca/redefinição de senha, 2FA) também consomem os desafios dela; testes |
| **M-5**, **M-6** onde rodar, "reiniciar" não aplica, segredos incompletos | §3.0 (comandos Docker copiáveis, `--force-recreate app worker`, conferir com ação real); §3.9 (tabela de todos os segredos; servidor tomado = reconstruir) |
| **M-7** testes e evidência | testes da sessão de quem clicou, concorrência, conteúdo hostil e "sem segredo" com sentinela; log novo dos comandos |
| Baixos: B-1 (controle no terminal), B-4, B-5, B-6, B-7 (datas), B-8 (`por` do sistema), B-10, B-11, B-12 (R-127) | feitos neste ciclo; B-2, B-3, B-9, B-13, B-14 ficam para acompanhamento |
