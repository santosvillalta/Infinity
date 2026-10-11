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
  3 a cada 15 minutos. Alguém esgotaria o teto da dona em menos de duas horas e bloquearia a redefinição de senha dela pelo
  resto do dia. Seria um problema novo, pior.

## Regra nova (desenho Y)
- **Cadastro com e-mail que já tem linha** (visitante, não confirmado ou confirmado): grava na linha a **senha do último
  cadastro**, resumida pelo mesmo algoritmo de senha (Argon2id), com validade de **60 minutos** (a do comprovante de
  confirmação). Colunas novas `customers.pending_signup_hash` e `pending_signup_until`. Nada mais muda:
  - visitante e não confirmado continuam recebendo o código;
  - a conta confirmada continua recebendo só o aviso, sem código e sem nada contando no teto.
- **Login:**
  - se a senha bate com a da conta, faz o que já fazia;
  - se não bate, mas bate com a senha do último cadastro (dentro da validade), responde **"Falta confirmar seu e-mail"**,
    igual ao e-mail novo, com os mesmos limites de reenvio e o mesmo bloqueio do R-88.
  - Visitante e não confirmado ganham código novo (com a senha do cadastro guardada nele), como hoje.
  - A conta confirmada não ganha código nem e-mail: o comprovante de confirmação não confirma nada, porque a conta já é
    confirmada.
- **Custo constante:** o login faz sempre **duas** conferências de senha (a da conta, ou uma falsa, e a do último cadastro, ou
  uma falsa). O tempo não separa os casos.
- **Limpeza:** confirmar o e-mail, redefinir a senha ou entrar com a senha certa apaga a senha do último cadastro.

## O que NÃO muda
- Telas e textos.
- O e-mail novo, que continua idêntico.
- O cadastro, que continua respondendo igual em todos os casos.
- Os tetos do R-88.
- A confirmação, que usa a senha guardada no código.
- Quem entra com a senha certa.

## Impacto
- **Migration** `20261028150000_customer_pending_signup` (aditiva: duas colunas nulas). **Rollback:** reverter o PR e
  `DROP COLUMN` das duas, sem efeito em outros dados.
- **Login:** cerca de +100 ms (uma conferência de senha a mais, sempre).
- **Efeito colateral aceito:** a dona de uma conta confirmada que esquece que tem conta, se cadastra de novo e tenta entrar com
  a senha nova vê "Falta confirmar seu e-mail", e nenhum código chega. O e-mail "você já tem conta", que ela recebe do
  cadastro, explica o caminho: entrar com a senha antiga ou usar "Esqueci minha senha".

## Cenários de falha (regra do dono)
- **Clique duplo ou várias tentativas:** os mesmos limites de login e de reenvio. Nenhum caminho novo emite mais códigos.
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

## Como ficou (implementação)
- Migration `20261028150000_customer_pending_signup` (`pending_signup_hash`, `pending_signup_until`) e rollback em
  `docs/rollback/20261028150000_customer_pending_signup.down.sql` (atômico).
- `customer-auth.service.ts`:
  - `signUp` grava a senha do cadastro (o mesmo resumo Argon2id já calculado) na linha que já existe, com validade de 60 min;
  - `logInWithPassword` faz sempre duas conferências. Com a senha do cadastro: mesmo caminho do e-mail novo (teto do R-88,
    reaproveitamento do código por este navegador, limite de reenvio); código só para visitante ou não confirmado;
  - `confirmEmail`, `resetPassword` e o login com a senha certa apagam a marca.
- Evidência: `docs/evidence/r99/`.

