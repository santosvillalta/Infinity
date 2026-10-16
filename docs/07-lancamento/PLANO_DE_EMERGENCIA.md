# Plano de emergência — o que fazer se alguém invadir (ou tentar invadir) a loja

> [Índice da documentação](../README.md) › **Lançamento**

> Item **B3** da fila da coordenação (pedido do dono, 15/10/2026: "segurança tanto interna como externa deve ser um dos focos
> da loja"). Branch `claude/emergency-plan`, empilhada sobre o B1 (#69: 2FA e sessão no servidor) — os comandos novos usam a
> sessão do servidor do B1. Documento escrito **antes** dos comandos (rito completo: acesso). Linguagem para o dono; os passos
> técnicos dizem quem faz.

## 1. Quando usar

Qualquer um destes sinais:
- e-mail de **alerta de acesso em aparelho novo** que ninguém da equipe reconhece;
- alerta de **código errado várias vezes** (alguém acertou a senha de uma conta do painel);
- **código de recuperação usado** ou **2FA redefinido** sem ninguém ter pedido;
- dado da **Empresa** (WhatsApp, e-mail, endereço) ou **preço/promoção** mudado sem ninguém ter mudado;
- **estorno** que ninguém fez, ou cobrança/estorno estranho no painel do Mercado Pago;
- suspeita de que uma senha, o servidor, o cofre de segredos ou um backup vazou;
- cliente avisando de mensagem estranha "da Infinity" (golpe em nome da loja).

**Regra de ouro:** calma, nesta ordem, anotando a hora de cada passo. Na dúvida, faça o passo — todos são seguros (no máximo
obrigam todo mundo a entrar de novo).

## 2. A ordem (resumo de uma página)

| # | O quê | Quem faz | Onde |
|---|---|---|---|
| 0 | Anotar a hora e o que foi visto | dono | papel ou celular |
| 1 | **Derrubar TODAS as sessões do painel** | dono (painel) ou quem tem o servidor | Usuários → "Encerrar todas as sessões do painel" · ou `pnpm ops:admin-revoke-sessions "<quem — motivo>"` |
| 2 | **Trocar as senhas** (painel e contas externas) | dono e equipe | §3.2 |
| 3 | **Mercado Pago:** trocar a chave de acesso e o segredo do webhook; conferir estornos | quem tem o servidor + dono no painel do MP | §3.3 |
| 4 | Trocar `AUTH_SECRET` e `APP_ENCRYPTION_KEY` **se o servidor, o cofre ou um backup vazou** | quem tem o servidor | §3.4 |
| 5 | **Revisar a auditoria** | quem tem o servidor (mostra ao dono) | `pnpm ops:security-audit --horas 72` |
| 6 | **Avisar clientes e a ANPD** se dados pessoais vazaram (LGPD) | dono, com advogado | §3.6 |
| 7 | Registrar o que houve e o que foi feito | dono + coordenação | `vigilancia-seguranca.md` e RISK_REGISTER |

## 3. Passo a passo

### 3.1 Derrubar todas as sessões do painel (passo 1)
- **No painel** (administrador): **Usuários → Emergência → "Encerrar todas as sessões do painel"**. Pede o código do
  aplicativo (reautenticação). Encerra **todas** as sessões abertas de **todas** as pessoas, **inclusive a sua** — você entra de
  novo com senha e código. Quem invadiu fica de fora na próxima página que abrir.
- **No servidor** (quando ninguém consegue entrar no painel): `pnpm ops:admin-revoke-sessions "Nome — motivo"`. Mesmo efeito.
- Fica na auditoria (`auth.sessions.revoked_all`, com quem fez e quantas sessões).
- Se a **conta do dono** foi tomada (2FA trocado por outra pessoa): no servidor, `pnpm ops:admin-reset-2fa <e-mail do dono>
  "Nome — motivo"` (break-glass do B1) e depois o comando acima; o dono entra com a senha (trocar logo — §3.2) e ativa o 2FA de novo.

### 3.2 Trocar as senhas (passo 2)
- **Painel:** cada administrador em **Trocar senha** (a troca já encerra as sessões dele); para a equipe, **Usuários → Gerar nova
  senha provisória** (a pessoa troca no 1º acesso). Se a conta de alguém foi usada pelo invasor, **Usuários → Redefinir 2 etapas**
  também.
- **Contas externas**, com a verificação em duas etapas ligada em todas: e-mail do dono (o que recebe os alertas), hospedagem/
  servidor, banco de dados, cofre de segredos, GitHub, **Mercado Pago**, Mercado Livre, Resend (e-mail), domínio/DNS.
- Depois: conferir em **Segurança** (painel) que só as suas sessões estão abertas.

### 3.3 Mercado Pago (passo 3)
A chave do Mercado Pago (`MP_ACCESS_TOKEN`) **não fica no painel** (só no ambiente do servidor) — quem tomou o painel não a vê.
Troque se houver suspeita do **servidor, do cofre ou de um backup**, ou se o painel do Mercado Pago mostrar algo estranho:
1. No painel do Mercado Pago: **Suas integrações → a aplicação da loja → Credenciais de produção → renovar** a chave de acesso.
2. No ambiente do servidor (cofre): trocar `MP_ACCESS_TOKEN` e **reiniciar o app**. Rodar `pnpm ops:readiness` (o item do Mercado
   Pago deve ficar PRONTO).
3. **Segredo do webhook:** no Mercado Pago, **Webhooks → assinatura secreta → gerar nova**; trocar `MP_WEBHOOK_SECRET`; reiniciar.
   Durante a troca, avisos assinados com o segredo antigo são **recusados** (é o certo); a verificação automática de cobranças e
   estornos (jobs de conciliação) e o botão "Verificar situação no Mercado Pago" recuperam o que não chegou — nada vira "não pago"
   por falta de aviso.
4. No painel do Mercado Pago, conferir as **últimas movimentações, estornos e aplicações conectadas**; o que não for reconhecido,
   tratar direto com o Mercado Pago.

### 3.4 Trocar `AUTH_SECRET` e `APP_ENCRYPTION_KEY` (passo 4 — só com suspeita do servidor, do cofre ou de um backup)
Gerar o valor novo com `openssl rand -base64 32`, trocar no cofre/ambiente, **reiniciar o app** e rodar `pnpm ops:readiness`.

| Segredo | O que deixa de valer na hora | O que fazer depois |
|---|---|---|
| `AUTH_SECRET` | **Todos os logins do painel** (todos entram de novo). **Códigos de verificação já enviados a clientes** e os **acessos a pedido e orçamento abertos por código** (cookies assinados — R-77: a troca derruba todos de uma vez; não há chave anterior aceita por um período). As contas de cliente continuam logadas | avisar a equipe; clientes que estavam vendo um pedido/orçamento pedem um código novo (a tela já explica) |
| `APP_ENCRYPTION_KEY` | **Token do Mercado Livre** (integração) e **segredos do 2FA** do painel ficam ilegíveis | reconectar o Mercado Livre em **Integrações**; cada pessoa entra com um **código de recuperação** (o login com recuperação já vale como confirmação por 5 min) e, nesse tempo, usa **Segurança → Trocar de celular** para cadastrar de novo; quem não tiver códigos: outro administrador em **Usuários → Redefinir 2 etapas**, ou o break-glass |

Não troque os dois ao mesmo tempo sem códigos de recuperação à mão: troque o `AUTH_SECRET`, confirme que entra, depois a
`APP_ENCRYPTION_KEY`.

### 3.5 Revisar a auditoria (passo 5)
- No servidor: `pnpm ops:security-audit --horas 72` (ou `--desde 2026-10-15`). Mostra, sem segredos: entradas no painel (certas,
  erradas, bloqueadas, aparelho novo, código errado, código de recuperação usado), contas e 2FA (criação, papéis, senhas, 2FA
  ativado/trocado/redefinido, sessões derrubadas), **dinheiro** (estornos) e **loja/integrações** (dados da Empresa, Mercado Livre,
  promoções publicadas, códigos de cliente liberados), com as últimas ocorrências (quando, o quê, quem, IP confiável).
- O que procurar: entradas de aparelho novo fora do horário da equipe; código errado repetido; papéis ou senhas mudados sem pedido;
  estornos que ninguém fez; WhatsApp/e-mail da Empresa trocado; Mercado Livre conectado a outra conta.
- Mais detalhe (quem tem o banco): a tabela `audit_logs` (consulta só de leitura, por `created_at` e `action`).
- Hoje **não há tela de auditoria no painel** (R-126): o dono pede a quem tem o servidor para rodar o comando e mostrar.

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
- Conferir no dia seguinte: `pnpm ops:security-audit --horas 24` e a tela **Segurança** de cada administrador.

## 4. Comandos novos deste item (com testes)

| Comando | O que faz | Proteções |
|---|---|---|
| Painel: **Usuários → Emergência → "Encerrar todas as sessões do painel"** | revoga **todas** as sessões abertas de todas as pessoas (inclusive a de quem clicou) e manda para o login | só administrador (`users.write`); **reautenticação** (código do aplicativo); auditoria `auth.sessions.revoked_all` com quem fez e quantas |
| `pnpm ops:admin-revoke-sessions "<quem — motivo>"` | o mesmo, no servidor (quando ninguém entra no painel) | precisa do acesso ao servidor/banco; "quem — motivo" obrigatório; auditoria como sistema |
| `pnpm ops:security-audit [--horas N \| --desde AAAA-MM-DD]` | resumo da auditoria de segurança do período (contagens por ação + últimas ocorrências) | só leitura; nunca mostra segredo, código, token ou hash; e-mail só o de quem agiu (e o digitado nas tentativas erradas de login) |

## 5. Cenários de falha

| Cenário | O que acontece |
|---|---|
| Invasor clica "Encerrar todas as sessões" | precisa do código do aplicativo da conta (reautenticação); se tiver, só tira todo mundo — o dono entra de novo e segue este plano |
| Clique duplo / dois administradores ao mesmo tempo | idempotente: a 2ª vez encerra 0 sessões; as duas ficam na auditoria |
| Banco fora do ar | o comando falha com erro (nada pela metade: uma instrução só); repetir quando voltar |
| Ninguém consegue entrar no painel | comandos de servidor: break-glass (B1) + `ops:admin-revoke-sessions` |
| Comando de auditoria num período enorme | conta por ação no banco e lista só as últimas N ocorrências (padrão 30) |
| Dado pessoal no resumo | só o e-mail de quem agiu e o digitado em tentativas erradas (para ver ataque de senha); nada de cliente além disso; o resumo fica no terminal de quem tem o servidor |

## 6. Impacto e rollback
- Código: uma função no serviço de sessões do B1, uma action e um bloco na tela Usuários (com o painel de impacto e o campo do
  código), dois scripts de operação e um serviço de leitura da auditoria. **Sem migration**, sem mudança para o cliente.
- Rollback: reverter o PR; nada a desfazer no banco (o comando só marca sessões como encerradas — quem foi tirado entra de novo).

## 7. Riscos residuais
- **R-126 (LOW):** sem tela de auditoria no painel — a revisão depende de quem tem o servidor (o comando novo mitiga).
- **R-77 (LOW, já registrado):** trocar o `AUTH_SECRET` derruba todos os acessos assinados de uma vez (sem chave anterior).
- O plano não automatiza a troca no Mercado Pago, no cofre nem nas contas externas: são passos humanos, listados aqui.
