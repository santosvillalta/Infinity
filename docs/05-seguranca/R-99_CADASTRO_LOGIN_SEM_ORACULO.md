# R-99 — cadastro + login não revelam se um e-mail tem conta ou compra

> [Índice da documentação](../README.md) › **Segurança**

> Achado da conferência do delta do PR #34 (11/10/2026), registrado como R-99 (MEDIUM, acesso). Fila da coordenação: antes do
> lançamento. Branch `claude/r99-signup-login-enumeration`, empilhada no #34 (que mexe no mesmo serviço: teto de códigos do
> R-88). Escrito ANTES da implementação (regra do `CLAUDE.md`: acesso).

## Problema
Alguém quer saber se o e-mail E é cliente da loja. Faz o cadastro com E e uma senha P qualquer e, em seguida, tenta entrar com
E e P:
- **E-mail novo:** o cadastro cria a conta (não confirmada) já com a senha P. O login responde "Falta confirmar seu e-mail".
- **Quem comprou sem conta** (linha de visitante, sem senha), **cadastro não confirmado de outra pessoa** (senha Q) ou **conta
  confirmada:** o cadastro não grava P na conta (fica só no código, ou nem isso). O login responde "E-mail ou senha
  inválidos".

Duas requisições, resposta certa: o e-mail "tem compra ou conta". O R-95 trata a versão por tempo; esta é pela resposta.

## Por que não basta a sugestão do registro
A sugestão era o login conferir também a senha pendente do código de confirmação.
- Isso fecha os casos do visitante e do cadastro não confirmado: o cadastro já emite o código com a senha P guardada nele.
- Não fecha o da **conta confirmada**: para ela, o cadastro não emite código, só o aviso "você já tem conta".
- Emitir código para conta confirmada contaria no teto diário de códigos de conta do R-88 (20 por dia), e o cadastro aceita
  3 a cada 15 minutos.
  - O mesmo bloqueio já é alcançável pelo "Esqueci minha senha" e foi aceito no R-88.
  - Com o código, porém, cada cadastro alheio mandaria um código à dona, e o bloqueio chegaria cerca de 2× mais rápido.
  - O desenho Y não emite nada para a conta confirmada. Com a regra única de "Falta confirmar", que veio da revisão (abaixo),
    as respostas ficam iguais sem esse custo.

## Regra nova (desenho Y)
- **Todo cadastro** (e-mail novo, visitante, não confirmado ou confirmado) grava na linha a **senha do último cadastro**:
  - resumida pelo mesmo algoritmo de senha (Argon2id);
  - com validade de **60 minutos**, a do comprovante de confirmação;
  - nas colunas novas `customers.pending_signup_hash` e `pending_signup_until`.
- **A conta nova nasce sem senha utilizável** (conferência do delta do PR #47, ALTA-A, decisão da coordenação). A senha
  escolhida fica só na marca e no código, e a confirmação a aplica, como já fazia pelo código.
  - Antes, a senha do 1º cadastro virava a senha da conta, sem prazo e sem ser trocada por um cadastro seguinte. Nos outros
    casos valia só a do último cadastro, por 60 min.
  - "Dois cadastros e login com a 1ª senha", ou "login depois de 60 min", separavam o e-mail novo dos demais.
  - Condições da coordenação (11/10):
    - confirmar aplica a senha guardada no código que o navegador usa. Em geral é a do **último** cadastro, porque o código
      mais novo invalida os anteriores. Se um navegador de um cadastro anterior pedir reenvio, o código novo leva a senha
      daquele navegador: quem confirma aplica a senha que ele mesmo provou, que é a proteção contra pré-sequestro;
    - **nenhuma conta já existente perde a senha**: a mudança vale só para conta nova não confirmada. As contas não
      confirmadas criadas antes continuam com o caminho antigo, porque quem testa o e-mail não sabe a senha delas;
    - **sem migration de dados**: nada apaga a senha de contas já criadas.
- O resto não muda:
  - visitante e não confirmado continuam recebendo o código;
  - a conta confirmada continua recebendo só o aviso, sem código e sem nada contando no teto.
- **Login:**
  - se a senha bate com a da conta, faz o que já fazia. Conta não confirmada com senha só existe se foi criada antes desta
    mudança;
  - se não bate, mas bate com a senha do último cadastro (dentro da validade), responde **"Falta confirmar seu e-mail"**,
    igual ao e-mail novo.
- **Regra única de "Falta confirmar"** (revisão independente do PR #47; ajudante `awaitingConfirmation`). Vale nos dois
  caminhos: a senha de conta não confirmada e a senha do último cadastro. Exista ou não conta, código ou teto cheio:
  1. o teto de erradas do R-88 decide primeiro (`locked`, sem emitir);
  2. **sempre** conta no limite de reenvio por e-mail (3 a cada 15 min), reaproveitando ou não; o 4º login em 15 min é
     limitado para todos;
  3. o comprovante válido que o navegador apresentou (mesmo e-mail) **é mantido**; só sem ele sai um novo;
  4. sai código novo só quando não há código vivo preso ao comprovante e a conta não é confirmada. Visitante e não
     confirmado recebem a senha do cadastro guardada no código. A conta confirmada não recebe código nem e-mail, e o
     comprovante não confirma nada.
- **Custo:** o login faz sempre **duas** conferências Argon2id: a da conta (ou uma falsa) e a do último cadastro (ou uma
  falsa).
  - O trabalho de banco ainda difere em milissegundos: a conta confirmada não abre a transação de emissão.
  - É a mesma classe do R-95 (tempo), que continua aberto.
- **Limite de login por IP+e-mail:** só o login com senha que abre a sessão o zera; a confirmação por código e a redefinição
  não zeram. Antes, o login com a senha do cadastro zerava o limite da conta de outra pessoa.
- **Limpeza:**
  - confirmar o e-mail, redefinir a senha ou entrar com a senha certa apagam a senha do último cadastro;
  - a limpeza diária (`purgeAccessCodeFailures`) apaga a que venceu.

## O que NÃO muda
- Telas e textos.
- As mensagens do e-mail novo ("enviamos um código", depois "Falta confirmar"). O que muda é QUANDO o "Falta confirmar"
  aparece: como nos outros casos, só com a senha do último cadastro e só por 60 min. Sem confirmar a tempo, ou depois de um 2º
  cadastro, a 1ª senha passa a dar "E-mail ou senha inválidos" (ver o efeito em "Impacto", abaixo) (2ª conferência do delta, BAIXA-M).
- O cadastro, que continua respondendo igual em todos os casos.
- Os tetos do R-88. O limite de reenvio é o mesmo (3 a cada 15 min), mas agora conta todo login que dá "Falta confirmar";
  antes, o reaproveitamento não contava.
- A confirmação, que usa a senha guardada no código.
- Quem entra com a senha certa.

## Impacto
- **Migration** `20261028150000_customer_pending_signup` (aditiva: duas colunas nulas). **Rollback:** reverter o PR e
  `DROP COLUMN` das duas, sem efeito em outros dados.
- **Login:** cerca de +100 ms (uma conferência de senha a mais, sempre).
- **Efeito da conta nova sem senha utilizável (ALTA-A; decisão da coordenação):** quem se cadastra e não confirma em 60 min
  passa a ver "E-mail ou senha inválidos" ao tentar entrar, em vez de "Falta confirmar".
  - Resolve cadastrando de novo (recebe outro código) ou por "Esqueci minha senha".
  - Depois de 60 min ele já precisava de um código novo, porque o comprovante dura 60 min e o código dura 10 min.
  - Nenhuma tela muda.
- **Efeito colateral (documentado conforme as condições da coordenação para o desenho Y, 11/10; o dono pode vetar):** a dona
  de uma conta confirmada que esquece que tem conta, se cadastra de novo e tenta entrar com a senha nova vê "Falta confirmar
  seu e-mail. Enviamos um novo código.", e nenhum código chega.
  - O e-mail "você já tem conta", que ela recebe do cadastro, explica o caminho: entrar com a senha antiga ou usar "Esqueci
    minha senha".
  - O texto "Enviamos um novo código" já não era exato quando o login reaproveitava o código (R-88).
  - Trocar o texto é mudança de tela, que precisa da aprovação do dono, e foi para o PR dos baixos.

## Cenários de falha (regra do dono)
- **Clique duplo ou várias tentativas:** o mesmo comprovante e a mesma sequência nos quatro casos (`[mesmo, mesmo, mesmo,
  limitado]` no mesmo navegador), inclusive com o teto de envio cheio. Nenhum caminho novo emite mais códigos.
- **Concorrência entre cadastro e login:** a linha guarda só o último cadastro. O login confere a senha gravada no momento.
- **Acesso de outra pessoa:**
  - quem sabe a senha do último cadastro só chega a "Falta confirmar";
  - entrar exige o código do e-mail (visitante ou não confirmado), ou a senha da conta (confirmada).
- **Atraso:** a validade de 60 minutos e a limpeza nos três caminhos (confirmar, redefinir, entrar).
- **Vazamento:** a coluna guarda só o resumo Argon2id, igual à senha. A auditoria nunca grava a senha nem o resumo.

## Testes (antes da implementação)
`tests/db/r99-signup-login-enumeration.test.ts`, falhando no código atual:
1. Teste diferencial: cadastro com P seguido de login com P para quatro e-mails (novo, visitante, cadastro não confirmado de
   outra pessoa, conta confirmada). A resposta é **a mesma** (`unverified`) nos quatro.
2. Conta confirmada:
   - não emite código nem e-mail no login, nem conta no teto;
   - o comprovante não confirma nada;
   - a dona entra normalmente com a senha dela.
3. Validade: depois de 60 minutos, a senha do cadastro não vale mais.
4. Limpeza: confirmar, redefinir ou entrar com a senha certa apaga a senha do último cadastro.
5. O custo do login é o mesmo nos quatro casos: duas conferências de senha, contadas no teste.

## Revisão independente (PR #47, SHA `e947721`) e correções
A revisão (Opus 5.5, skill de acesso) pediu correção obrigatória. Os testes novos foram escritos antes da correção: 7 falharam
no código revisado e passam depois (`docs/evidence/r99/fix-before.log` e `fix-after.log`).

| Achado | O que era | Correção |
|---|---|---|
| ALTA-1 | No **mesmo navegador** do cadastro, só a conta confirmada trocava o comprovante a cada login e chegava ao limite antes: `[novo, novo, novo, limitado]` contra `[mesmo ×4]` | Regra única (acima): sempre conta no limite, mantém o comprovante válido e emite só sem código vivo |
| MÉDIA-2 | Teto de envio do R-88 cheio por 20 "esqueci minha senha": a linha existente trocava o comprovante; o e-mail novo reaproveitava | Fechada pela mesma regra (teste com o teto cheio) |
| MÉDIA-3 | O login com a senha do cadastro zerava o limite de login por IP+e-mail da conta de outra pessoa (10 → 30 palpites a cada 15 min num IP) | Zera só quando a sessão é criada, nos dois caminhos (teste) |
| BAIXA-4 | O documento dizia "o tempo não separa os casos" | Texto corrigido: duas conferências constantes; o banco ainda difere em ms (R-95) |
| BAIXA-5 | Faltavam cenários | Sequência no mesmo navegador e sem cookie, reenvio, teto cheio, clique duplo, 10 erradas, limite de login, código do login confirmando de ponta a ponta, comprovante da conta confirmada sem código e sem reenvio |
| BAIXA-6 | Documentação | Este documento, o registro (o R-99 continua aberto até CI verde e merge) e o `PROJECT_CONTEXT.md` |
| BAIXA-7 | A senha de cadastro vencida ficava guardada sem prazo | Limpeza diária (teste) |
| BAIXA-8 | Conflito com o `quoteSent` do #34 | Rebase no `59c3dfa`, ficando com a linha do #34 |
| BAIXA-9 | Resíduos | Ver abaixo |

**Mudança esperada em testes do R-88:**
- a sequência de 4 logins levando o comprovante passa a terminar em `limitado` (era `reaproveitou`);
- com o código vencido, o login no mesmo navegador mantém o comprovante e emite um código novo preso a ele (antes trocava o
  comprovante).

A igualdade entre os casos, que é o que o R-88 protege, continua testada.

**Resíduos (BAIXA-9):**
- **Conta excluída:** continua distinguível (`invalid` contra `unverified`). Hoje é teórico, porque nenhum caminho exclui
  cliente; precisa ser revisto quando houver exclusão pela LGPD.
- **Custo:** cada login custa duas conferências Argon2id, dentro dos limites do R-52.
- **Janela do R-98:** se o app subir antes do `migrate`, o login de cliente falha até a migration terminar.
- **Texto da tela:** "Enviamos um novo código" mesmo quando nenhum sai. Vai para o PR dos baixos, com aprovação do dono.
- **Botão "Enviar outro código"** (conferência do delta, BAIXA-C): o login que reaproveita o código conta no mesmo limite
  de reenvio.
  - Quem entrou 3 vezes em 15 min lê "Você já pediu vários códigos", tendo recebido um só.
  - É o custo da regra única. Vai para o PR dos baixos, junto com o texto acima.

## Conferência do delta (PR #47, SHA `48c1f6e`) e correções
A conferência resolveu a ALTA-1, as MÉDIAs 2 e 3 e as BAIXAs 7 e 8, e deu como documentadas as BAIXAs 4 e 9. Ela também
achou a **ALTA-A**, que já existia desde o 1º commit.

Os testes foram escritos antes da correção, sempre levando o comprovante **real** de cada cadastro (T1…Tn), porque foi o
comprovante nulo que deixou a ALTA-1 passar:
- ALTA-A nos quatro casos: "cadastro com P1, cadastro com P2, login com P1" e "login depois de 60 min";
- controle com e-mail inexistente;
- "confirmar aplica a senha do último cadastro";
- BAIXA-D.

Os da ALTA-A falharam contra o serviço do `48c1f6e` (`docs/evidence/r99/y-before.log`); no e-mail novo, o comprovante
seguia valendo depois do prazo. Todos passam depois (`y-after.log`).

| Achado | Correção |
|---|---|
| ALTA-A: com dois cadastros, ou depois de 60 min, o e-mail novo respondia "Falta confirmar" e os outros, "inválido" | A conta nova nasce sem senha utilizável; só a marca de 60 min vale, em todos os casos |
| BAIXA-B: corrida entre a conferência do teto e a emissão podia dar `locked` só nos casos com linha | O resultado da emissão não muda a resposta (`unverified`); o `confirmEmail` mostra o bloqueio |
| BAIXA-C: o reaproveitamento consome a cota do "Enviar outro código" | Documentado (resíduo; PR dos baixos) |
| BAIXA-D: o texto prometia mais que o código, e o reset do caminho bom não tinha teste | Texto corrigido; teste com duas rodadas de 9 erradas e a senha certa |
| BAIXA-E: título desatualizado no teste do R-88 | Título e comentário (quem vigia a separação dos tetos) |
| BAIXA-F: o rollback não dizia que o worker também escreve as colunas | Comentário do `.down.sql`: app e worker na versão anterior antes do `DROP` |

**2ª conferência do delta (SHA `a7696a0`): PODE SEGUIR.** A ALTA-A está fechada, e as condições da coordenação foram
cumpridas. As BAIXAs entraram no mesmo PR:
- **G:** a conta não confirmada antiga, criada com senha antes da (Y), virou um 5º caso (`legado`) nas comparações de sequência e no teste de custo
  (o teste da MÉDIA-3 compara só e-mail novo × conta). Há também um teste completo da dona antiga: ela entra, confirma e entra de novo.
- **H:** textos deste documento e um comentário do serviço.
- **I:** teste da corrida de dois cadastros simultâneos do e-mail novo. A corrida da BAIXA-B (a 10ª errada entre a
  conferência e a emissão) não tem teste determinístico; está correta por leitura e por construção, porque o resultado da
  emissão não muda a resposta.

## Como ficou (implementação)
- Migration `20261028150000_customer_pending_signup` (`pending_signup_hash`, `pending_signup_until`) e rollback em
  `docs/rollback/20261028150000_customer_pending_signup.down.sql` (atômico).
- `customer-auth.service.ts`:
  - `signUp` grava a senha do cadastro (o mesmo resumo Argon2id já calculado) em toda linha, nova ou existente, com validade
    de 60 min. A conta nova nasce sem senha utilizável;
  - `logInWithPassword` faz sempre duas conferências. Os dois caminhos de "Falta confirmar" usam `awaitingConfirmation`
    (regra única); só o login com senha que abre sessão zera o limite de login por IP+e-mail;
  - `confirmEmail`, `resetPassword` e o login com a senha certa apagam a marca; a limpeza diária apaga a vencida.
- Evidência: `docs/evidence/r99/`.

