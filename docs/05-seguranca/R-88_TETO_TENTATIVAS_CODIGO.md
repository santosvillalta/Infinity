# R-88 — teto de tentativas erradas de código por e-mail

> [Índice da documentação](../README.md) › **Segurança**

> Achado A2 da revisão do sistema inteiro (`main` `a401ea6`, 10/10/2026). Decisão do dono (10/10, ~20:05 UTC), ordem 5 da
> fila autorizada (mesmo critério de merge; mudança de texto na tela só com aprovação do dono). Branch
> `claude/r88-code-attempt-cap`. Escrito ANTES da implementação (regra do `CLAUDE.md`: toca acesso e dados pessoais).

## Problema
Os códigos de 6 dígitos (confirmação de e-mail, redefinição de senha, consulta de pedido, consulta de orçamento e lista de
orçamentos) têm limite **por código** (5 tentativas) e **por IP** (só com política de IP — R-52). Não há teto **acumulado** por
e-mail: cada código novo traz mais 5 tentativas.
- Login com a senha certa numa conta não confirmada emite um código novo a CADA login, sem limite de envio além do limite de
  login (30 por 15 min por e-mail).
- A revisão mediu: em 15 min, 31 códigos e 150 palpites. Em 30 dias, ≈35% de chance de confirmar um e-mail que não é seu
  (cadastro com o e-mail de outra pessoa) e ≈8%/mês de assumir a conta de quem comprou como visitante (passa a ver histórico,
  endereços e documentos fiscais).

## Decisão do dono (10/10, ~20:05 UTC)
1. Teto de **10 tentativas erradas por e-mail e finalidade em 24 h**, numa soma **durável** (banco, não memória).
2. Depois do teto, **nenhum código vale** até a janela acabar, nem o certo. A mensagem explica e indica o WhatsApp.
3. Não emitir código novo a cada login quando já há um recente.
4. Teto diário de e-mails de código por endereço.

## Desenho
### 1. Tentativas erradas: tabela própria, contada igual para qualquer e-mail
Contar só pelas linhas de `customer_access_codes` criaria um **oráculo**: as tentativas só se acumulam quando existe código
para aquele e-mail. Nas consultas sem conta (pedido, orçamento, lista de orçamentos) e na redefinição de senha, que respondem
igual exista ou não a conta, o aviso de bloqueio passaria a dizer "este e-mail é o do pedido/orçamento/conta".

Por isso, uma tabela nova, **`access_code_failures`** (migration `20261028120000_access_code_failures`, na faixa da loja; a
`20261023`–`20261027` é da IA):
- `subject_hash` (HMAC-SHA256 do e-mail normalizado com o segredo do servidor, `serverSecret()`): **o e-mail não é gravado**
  (LGPD — a tabela recebe e-mails digitados por qualquer pessoa, inclusive de quem não é cliente);
- `purpose` (as 5 finalidades);
- `created_at`.

**Toda** tentativa errada que chega à etapa de conferir o código grava uma linha, exista ou não código, conta, pedido ou
orçamento. A soma é das linhas de (`subject_hash`, `purpose`) nas últimas 24 h.
- Teto `customerAccount.code.maxWrongPerWindow = 10` (no plano, `maxWrongPerDay`; config, ajustável por mudança revisada).
- Com a soma ≥ 10, a validação recusa **antes** de conferir o código, devolve o motivo novo `locked` e não grava mais nada
  (o bloqueio não se estende sozinho). A emissão de código novo para esse e-mail e finalidade também para, em silêncio nas
  telas de resposta neutra (abaixo).
- A trava de transação que já existe por (e-mail, finalidade) (`lockCodeScope`) serializa a contagem e a gravação: duas
  tentativas simultâneas não passam juntas do teto.
- Nas consultas de orçamento (caminho de tempo uniforme, R-55), a contagem e a gravação acontecem em TODO caminho, sem
  depender de o e-mail ser o destinatário.
- Limpeza: um job diário próprio do worker (`purge-access-code-failures`) apaga linhas com mais de 2 dias, sem efeito no
  teto (a janela é de 24 h).

### 2. Teto diário de e-mails de código por endereço
`customerAccount.code.maxIssuedPerWindow = 20` códigos por endereço em 24 h (no plano, `maxIssuedPerDay`), contados nas linhas
de `customer_access_codes` (já existe o índice por e-mail e data). **Ajuste da revisão do delta (achado 1):** dois grupos —
- códigos de **conta** (confirmar e-mail, redefinir senha): o teto conta só os de conta;
- códigos de **consulta** (pedido, orçamento, lista de orçamentos): o teto conta todos (os de conta também).
- Pior caso: até **40 e-mails de código por dia** por endereço (20 de conta + 20 de consulta). O dono foi avisado (10/10) e
  não se opôs.
- Nas telas de resposta **neutra** (cadastro, reenvio da confirmação, "esqueci minha senha", consulta de pedido, consulta e
  lista de orçamentos), passar do teto **não emite e não muda a resposta**: dizer "limitado" só para quem tem conta, pedido ou
  orçamento criaria o mesmo oráculo.
- ~~No login com a senha certa numa conta não confirmada, passar do teto devolve `limited`.~~ **Corrigido na revisão (achado 1,
  ALTA):** o teto soma códigos de orçamento e pedido, que só existem quando há orçamento/pedido; quem cria uma conta não
  confirmada com o e-mail de outra pessoa sabe a senha e veria `limited` × `unverified`. Agora o login responde IGUAL com e
  sem teto, e a transação sem emissão grava e apaga uma marca (tempo uniforme, como no SEC-01).
- **Revisão do delta (`0ce6c26`, achado 1, ALTA):** o 1º login ficou igual, mas o oráculo voltava a partir do 2º. No teto,
  nenhum código ficava preso ao bilhete devolvido; o login seguinte com o mesmo bilhete não achava código vivo, trocava o
  token (cookie novo) e, no 4º login em 15 min, devolvia `limited` — enquanto sem orçamento/pedido o login reaproveitava o
  bilhete. **Corrigido:** o teto que decide os códigos de conta conta só códigos de conta, que quem sabe a senha já conhece
  (grupos acima). Teste diferencial: 4 logins carregando o bilhete devolvido dão a MESMA sequência para alvo, controle,
  destinatário do orçamento N e chute (falhava no `0ce6c26`: `docs/evidence/r88/delta-before.log`).
- Trava de transação por endereço na emissão, para o teto não estourar com pedidos simultâneos.

### 3. Login de conta não confirmada não emite código a cada vez
- **Mesmo navegador:** se ele já tem a confirmação pendente (cookie `infinity_confirmacao`) e o código preso a ela ainda vale
  (não usado, no prazo), o login **reaproveita** esse código: nenhum e-mail novo.
- **Outro navegador:** o código anterior está preso ao navegador que o pediu e não serviria. Emite um novo, mas passa pelo
  limite em memória de reenvio por e-mail (`rate.resendPerEmail`, 3 a cada 15 min) e pelo teto diário (item 2).

### 4. Mensagem
Motivo novo `locked`, separado do `limited` atual ("Muitas tentativas seguidas. Aguarde alguns minutos…"). Texto proposto,
igual em todas as telas de código (entrar/confirmar, redefinir senha, consulta de pedido, consulta de orçamento):

> "Muitas tentativas com código errado para este e-mail. Por segurança, os códigos ficam bloqueados por até 24 horas. Se
> precisar antes, fale com a gente pelo WhatsApp ou pela página de Atendimento."

(Texto aprovado pelo dono em 10/10, com o acréscimo "ou pela página de Atendimento"; fonte única:
`src/lib/customer-messages.ts`, `CODE_LOCKED_MESSAGE`.)

O botão do WhatsApp já aparece nessas páginas (o flutuante; no orçamento, o atalho da própria página). **Muda texto da
tela: capturas para o dono (computador e celular) antes do merge.**

## O que NÃO muda
O limite de 5 tentativas por código, o prazo de 10 min, o uso único, a trava por IP confiável, os limites em memória, a
sessão, a permissão do pedido (R-71) e do orçamento, o valor e o estado de pedidos e cobranças. Nenhum dado de cliente é
alterado.

## Análise de impacto
- **Cliente legítimo:** só é afetado depois de errar o código 10 vezes no mesmo dia na mesma finalidade, ou de receber 20
  códigos no dia. Saída: esperar a janela ou falar pelo WhatsApp.
- **Bloqueio de propósito por terceiros (DoS) — descrição completa (revisão do PR #34, achado 2):**
  - quem conhece o e-mail de alguém pode errar 10 vezes e travar os códigos dessa pessoa numa finalidade por 24 h; como a
    janela é MÓVEL, repetir isso todo dia mantém o bloqueio indefinidamente;
  - pedindo 20 códigos de conta no dia (por exemplo, "esqueci minha senha"), trava o ENVIO de códigos para esse endereço em
    TODAS as finalidades (confirmar e-mail, trocar senha, ver pedido, ver orçamento); pedindo 20 de consulta, trava o envio
    das consultas. Isso não aparece nas telas de pedir código (a resposta continua neutra, para não virar oráculo), nem no
    login. **Velocidade:** cada tela tem o próprio limite de 3 a cada 15 min (cadastro, "esqueci minha senha", reenvio,
    consulta de pedido, consulta de orçamento) e esses limites são por processo (R-51) — dá para chegar a 20 em menos de 1 h;
  - quem tem conta confirmada continua entrando com a senha; quem comprou como visitante (sem senha) depende só de código;
  - saída: WhatsApp ou página de Atendimento → desbloqueio antecipado (`pnpm ops:unlock-codes` SEM finalidade libera os
    dois tetos; com finalidade, só as erradas e os códigos dela — o script avisa quantos códigos ainda contam no envio);
  - **aceito pelo dono (10/10 ~20:05) no lugar do risco de tomada de conta e RECONFIRMADO com esta descrição completa
    (10/10): "sim, com o botão no painel".** Condição: botão "Liberar códigos deste e-mail" no painel, com auditoria de quem
    liberou, num PR de acompanhamento (fila dos baixos; aprovação visual; não bloqueia este PR). O dono também foi avisado
    do pior caso de 40 e-mails de código por dia (tetos separados) e não se opôs.
- **Probabilidade de acerto depois:** 10 palpites por dia em 10⁶ códigos → ≈ 0,03% em 30 dias por finalidade (antes: ≈35%).
- **Dados pessoais:** a tabela nova guarda só o HMAC do e-mail. Trocar o `AUTH_SECRET` zera os contadores (aceito: mesma
  regra das permissões assinadas, R-77).
- **Banco:** 1 tabela, 1 índice; uma consulta de contagem por tentativa (índice por `subject_hash`, `purpose`, `created_at`).

## Cenários de falha (regra do dono)
- **Clique duplo / concorrência:** contagem e gravação dentro da trava de transação por (e-mail, finalidade); duas tentativas
  simultâneas na 10ª posição: uma grava, a outra já vê o teto. Emissões simultâneas: trava por endereço.
- **Resposta perdida / atraso:** a tentativa errada fica gravada antes da resposta; repetir conta de novo (é tentativa).
- **Provedor de e-mail fora:** o código emitido conta no teto diário mesmo sem chegar (o envio já é em segundo plano, R-53);
  com 20 por dia, sobra margem.
- **Acesso de outra pessoa:** é o objetivo — 10 palpites/dia por finalidade.
- **Banco fora:** a validação já falha fechada (transação); nada é liberado sem a contagem.

## Rollback
- **Código:** reverter o PR. A tabela `access_code_failures` pode ficar (nada lê) ou sair pelo SQL de rollback
  `docs/rollback/20261028120000_access_code_failures.down.sql` (`DROP TABLE`), sem efeito em outros dados.
- **Operacional:** desbloquear um cliente antes das 24 h = `pnpm ops:unlock-codes <e-mail> "<quem atendeu>" [finalidade]`
  (só com pedido do próprio cliente pelo WhatsApp e conferência de identidade). Apaga as tentativas erradas (linhas do
  `subject_hash` dele) **e os códigos já emitidos**. Para liberar também o envio, rode SEM finalidade. Apagar os
  `verify_email` encerra o cadastro em andamento: o cliente refaz o cadastro ou usa "Esqueci minha senha" (quem comprou sem
  conta não tem senha gravada: a do cadastro só existia no código apagado).

## Testes (antes da correção)
`tests/db/r88-code-attempt-cap.test.ts`, que falha no código atual:
- 10 tentativas erradas (em códigos diferentes, pedindo código novo entre elas) → a 11ª, mesmo com o código CERTO, é recusada
  com `locked`, para confirmação de e-mail, redefinição de senha, consulta de pedido e consulta de orçamento;
- a soma é por finalidade (o teto da redefinição não trava a consulta de pedido) e some depois de 24 h (datas das linhas
  ajustadas no teste);
- **sem oráculo:** e-mail que não é o do pedido/orçamento/conta chega ao `locked` exatamente como o verdadeiro; a resposta
  da emissão é a mesma com e sem teto;
- e-mail não é gravado (só o HMAC);
- concorrência: tentativas simultâneas na fronteira do teto não passam de 10 gravadas;
- teto diário: 20 códigos por endereço, a 21ª emissão não grava código nem envia e-mail; ~~no login não confirmado devolve
  `limited`~~ (mudou na revisão: o login responde igual com e sem teto — achado 1);
- login não confirmado no MESMO navegador com código ainda válido → nenhum código novo.

## Resultado (implementação, 10/10/2026)
| Verificação | Resultado |
|---|---|
| `tests/db/r88-code-attempt-cap.test.ts` na `main` `f7c6f5a` | **13/13 falham** (`docs/evidence/r88/before.log`): o código certo ainda vale depois de 10 erradas; e-mail que não é o dono nunca chega ao teto; 25 códigos por dia para um endereço; o login emite código a cada vez |
| idem, depois | **14/14** (`after.log`; o 14º é o desbloqueio antecipado, acrescentado com a implementação) |
| `customer-account`, `sec01-quote-access`, `sec01-review`, `quote-email-lookup`, `stage26a-auth`, `ops` | 125/127 no Windows: só as 2 falhas conhecidas e alheias do `ops.test.ts` (CRLF; `export.sh` sem zip). O CI Linux é a referência |
| typecheck / eslint | limpos |
| Telas (computador e celular) | mensagem nova em "Meus pedidos" e "Esqueci minha senha" depois de 10 erradas — capturas para o dono |

**Como ficou no código** (`src/modules/customers/customer-auth.service.ts`):
- `wrongCapReached`/`recordWrongAttempt` sob a trava do escopo (e-mail, finalidade); `consumeCode` e os dois caminhos
  uniformes de orçamento contam e recusam em todo caminho; pedido inexistente conta pelo `wrongWithoutCode`;
- `issueCode` devolve `issued`/`locked`/`capped` (trava por endereço `lockIssueScope` antes da do escopo; teto de envio em
  dois grupos, conta e consulta); as telas neutras ignoram o resultado; o login mostra só `locked` (`capped` responde igual
  a `issued`) — o `limited` do login é só o limite em memória de reenvio, que não depende de pedido nem orçamento;
- login de conta não confirmada recebe a confirmação pendente do navegador (`ctx.ticket`) e reaproveita o código vivo;
- `clearAccessCodeFailures` + `pnpm ops:unlock-codes <e-mail> "<quem atendeu>" [finalidade]` (desbloqueio antecipado,
  auditado com quem atendeu e o id do cliente, sem o e-mail; recusa "quem atendeu" igual a uma finalidade ou com "@");
- job `purge-access-code-failures` (diário); tabela na lista do `truncateAll` dos testes;
- texto único em `src/lib/customer-messages.ts` (`CODE_LOCKED_MESSAGE`).

**Ajuste em relação ao plano:** os tetos ficaram em `customerAccount.code` como `maxWrongPerWindow` (10), `maxIssuedPerWindow`
(20) e `capWindowHours` (24), uma janela só para os dois; o teto de envio é contado em dois grupos (conta; tudo).

## Revisão independente (10/10/2026, Opus 5.5, SHA `c8b077b`)
Veredito: **CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR** (1 ALTA). Comentário no PR #34. Destino de cada achado:

| # | Sev. | Achado | Destino |
|---|---|---|---|
| 1 | ALTA | oráculo pelo login: o teto diário soma códigos de orçamento → `limited` × `unverified` revelava se o e-mail tem orçamento ou é o destinatário do orçamento N (sonda A1/A2 do revisor) | **corrigido no 1º login** (`298ff14`): login responde igual com e sem teto; marca transitória na emissão sem código; testes "sem oráculo" (A1/A2) falham antes e passam depois (`docs/evidence/r88/review-before.log`, `review-after.log`). **Nos logins seguintes**, corrigido depois da revisão do delta (abaixo) |
| 2 | MÉDIA | descrição do DoS aceito incompleta (janela móvel renovável, teto de envio silencioso e de todas as finalidades, desbloqueio não liberava o envio, visitante depende de código) | **corrigido**: descrição completa (acima e no RISK_REGISTER); desbloqueio passa a apagar também os códigos emitidos (libera o teto de envio); **reconfirmação do dono pedida** |
| 3 | BAIXA | bloqueado não vê aviso nas telas de pedir código | **PR dos baixos**: e-mail informativo sem código (não é oráculo: vai ao dono do e-mail) — texto novo, aprovação do dono |
| 4 | BAIXA | tabela cresce com tentativas anônimas (sem `CLIENT_IP_SOURCE`, sem limite por IP) | **resíduo registrado**: em produção a política de IP é obrigatória (R-52) e limita por IP; linhas por e-mail param no teto; limpeza diária |
| 5 | BAIXA | comentário do SEC-01 preso ao modelo novo no `schema.prisma` | **corrigido** |
| 6 | BAIXA | "Enviamos um novo código" aparece também quando o login reaproveita o código | **PR dos baixos** (texto da tela: aprovação do dono) |
| 7 | BAIXA | auditoria do desbloqueio sem quem rodou nem qual cliente | **corrigido**: operador obrigatório e id do cliente (nunca o e-mail) |
| 8 | BAIXA | faltavam testes (lista de orçamentos travada, login `locked`, emissões simultâneas na fronteira, limpeza, bilhete inválido) | **corrigido**: 7 testes novos (21/21) |

## Revisão independente do delta (10/10/2026, Opus 5.5, `c8b077b..0ce6c26`)
Veredito: **CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR** (1 ALTA). Comentário no PR #34. Destino de cada achado:

| # | Sev. | Achado | Destino |
|---|---|---|---|
| 1 | ALTA | o oráculo voltava a partir do 2º login: no teto, o bilhete devolvido ficava sem código, o login seguinte trocava o token e o 4º dava `limited` (alvo `[novo, novo, novo, limited]` × controle `[novo, reaproveitou, reaproveitou, reaproveitou]`) | **corrigido** (correção preferida do revisor): o teto dos códigos de conta conta só os de conta; o das consultas conta todos (pior caso de 40 e-mails/dia, dono avisado). Testes "sem oráculo nos logins seguintes" (alvo, controle, destinatário do orçamento N e chute) e "tetos separados" falham no `0ce6c26` (`delta-before.log`) e passam depois (`delta-after.log`, 26/26 depois da conferência). Afirmações corrigidas: comentário do serviço, este documento, RISK_REGISTER e CURRENT_STATE |
| 2 | BAIXA | desbloqueio: (a) "libera os dois tetos" só vale sem finalidade; (b) apagar os `verify_email` encerra o cadastro em andamento | **corrigido**: documentado aqui, no RISK_REGISTER e no script; o desbloqueio devolve `remainingCodes` e o script avisa quando ainda há códigos contando no envio e como o cliente retoma o cadastro |
| 3 | BAIXA | o script aceitava o uso antigo (`<e-mail> [finalidade]`), pondo a finalidade no lugar do operador | **corrigido**: "quem atendeu" igual a uma finalidade ou com "@" é recusado (no serviço, com teste); uso atualizado aqui |
| 4 | BAIXA | documentação desatualizada (texto da mensagem, rollback operacional, "o login mostra `limited`", velocidade do teto de envio) | **corrigido** neste documento e no RISK_REGISTER |
| 5 | BAIXA | fila do `CURRENT_STATE.md` com duas linhas "5" | **corrigido**: fila renumerada com a ordem atual (#34 → #35 → R-87 → R-90/R-89 → R-73 → Google → baixos) |
| 6 | BAIXA | dois testes provavam menos do que diziam ("código já vencido"; "fronteira") | **corrigido**: bilhete vencido num cadastro próprio; fronteira em 19 com 3 pedidos simultâneos disputando 1 vaga |

## Conferência do delta `0ce6c26..db71aa4` (Opus 5.5)
Veredito: **APROVADO COM RISCO RESIDUAL DOCUMENTADO** (comentário no PR #34). O achado ALTA anterior está fechado. Destino
de cada achado:

| # | Sev. | Achado | Destino |
|---|---|---|---|
| 1 | MÉDIA (preexistente, fora do delta) | cadastro com o e-mail de alguém + login com a senha escolhida revela se o e-mail já tem cadastro ou compra ("Falta confirmar" × "inválidos") | **registrado: R-99** (PR próprio, rito completo) |
| 2 | BAIXA (plausível, não medido) | tempo do "esqueci minha senha" disputando a trava por endereço com o código de orçamento pode revelar o destinatário do orçamento N | **registrado: R-100** (mesma classe do R-55/R-95) |
| 3 | BAIXA | o teste da fronteira usava uma finalidade só (passaria sem a trava por endereço) | **corrigido**: teste novo com consulta de pedido e lista de orçamentos ao mesmo tempo |
| 4 | BAIXA | o teste "tetos separados" não provava que os códigos de conta contam no teto das consultas | **corrigido**: teste novo (20 "esqueci minha senha" travam a consulta de pedido) |
| 5 | BAIXA | orientação depois do desbloqueio ("entra com a senha") não serve a quem comprou sem conta; imprecisões no RISK_REGISTER e no nome do teto | **corrigido** (serviço, script, este documento, RISK_REGISTER) |
| 6 | BAIXA | `delta-before.log` rodou sem as asserções novas do desbloqueio | **corrigido**: refeito com o arquivo de teste atual sobre o código do `0ce6c26` (README da evidência) |
