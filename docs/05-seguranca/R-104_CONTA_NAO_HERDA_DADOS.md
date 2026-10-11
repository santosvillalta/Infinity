# R-104 — a conta nova não herda os dados de quem comprou sem conta

> [Índice da documentação](../README.md) › **Segurança**

> Achado M-7 da revisão independente do PR #38 (11/10/2026), registrado como R-104 (MEDIUM, dados pessoais). Fila da
> coordenação: depois do R-102 e do R-103. Branch `claude/r104-account-guest-data`, empilhada no #38 (que mudou o cadastro do
> visitante). Escrito ANTES da implementação (regra do `CLAUDE.md`: acesso e dados pessoais).

## Problema
1. Alguém compra **sem conta** com um e-mail que ainda não tem cadastro. O checkout cria uma linha de cliente "visitante"
   com o nome, o telefone e o CPF digitados por quem comprou.
2. Depois, a dona real do e-mail cria a conta. O cadastro encontra a linha de visitante e a reaproveita, mas **ignora o nome
   digitado**. Na confirmação do e-mail, a conta nasce com o nome, o telefone e o CPF de quem comprou.
3. A dona vê esses dados em "Meus dados", e eles podem aparecer no checkout dela.

A mesma coisa acontece por "Esqueci minha senha", que também transforma a linha de visitante em conta. Existe ainda uma
variante sem compra: alguém cria a conta com o e-mail de outra pessoa e não confirma. Quando a dona real se cadastra e
confirma, a conta fica com o nome que o outro digitou. **Corrigida pelo cadastro e confirmação no mesmo navegador** (o nome é
o do comprovante). Continua em dois casos, como resíduo:
- pela **redefinição de senha**, o nome continua o que estava na linha — R-106 (a);
- confirmando num navegador **sem o cookie do cadastro** (outro aparelho, cookies apagados, janela anônima — é o caminho que a
  própria tela "Confirme seu e-mail" indica), o nome da linha fica, e pode ser um texto escolhido por outra pessoa — R-106 (d).

## Regra nova
- **Confirmação do cadastro:** a conta passa a ter o **nome digitado no cadastro** por quem acabou de provar que é dona do
  e-mail. Se a linha era de **visitante**, o telefone e o documento (CPF/CNPJ) herdados são **apagados**.
  - O nome viaja no próprio comprovante do cadastro, o cookie de confirmação, que já carrega o token e o e-mail.
  - Quem pode mudá-lo é a mesma pessoa que confirma o e-mail. Ela já pode mudar o nome depois em "Meus dados", então isso
    não abre nenhum poder novo.
  - Cookie antigo, sem o nome, continua valendo: nesse caso o nome não muda e o resto da regra vale igual.
  - **"Entrar" antes de digitar o código** (com o R-99, a senha do cadastro leva a "Falta confirmar seu e-mail"). No mesmo
    navegador, o comprovante mantido continua levando o nome digitado (revisão do merge da `main`, M-1). Num navegador **sem
    o cookie do cadastro** (outro aparelho, cookies apagados, janela anônima) não há comprovante com o nome. Ali sai um novo,
    sem nome, e na confirmação o nome da linha fica — o de quem comprou sem conta ou um texto escolhido por quem fez um
    cadastro não confirmado com o e-mail da dona. Telefone e documento saem do mesmo jeito. Registrado como resíduo LOW:
    **R-106 (d)**, com aceite do dono pendente.
- **"Esqueci minha senha" sobre linha de visitante:** apaga o telefone e o documento herdados.
  - O nome fica, porque esse fluxo não pede nome — vale para a linha de visitante e também para um cadastro não confirmado
    feito por outra pessoa com o mesmo e-mail (revisão do PR #46, B-1).
  - A pessoa vê e edita o nome em "Meus dados". Registrado como resíduo LOW: **R-106 (a)**.
- **Nome com caractere de controle** (NUL, quebra de linha…) é recusado já no cadastro, antes de gastar o código, e ignorado
  no cookie (revisão do PR #46, B-4).
- **Regra para caminhos futuros** (revisão do PR #46, B-5): qualquer caminho novo que transforme a linha de visitante em
  conta — por exemplo "Entrar com o Google" — tem de aplicar a mesma limpeza (`clearInheritedGuestData`, em
  `customer-auth.service.ts`), com teste. Registrado em **R-106 (c)**.
- **O que não é apagado:** os dados de cada pedido continuam no próprio pedido (`customerSnapshot`). O pedido feito sem conta
  continua marcado (R-87) e, na conta, aparece sem endereço, observação nem nota fiscal.
- **Endereços:** desde o R-87, a linha de visitante não guarda endereço. Linhas de antes do R-87 só existem em dados de teste,
  porque a produção nunca rodou.

## O que NÃO muda
- Cadastro novo, sem linha anterior.
- Login, sessões e consulta de pedido com código. Exceção: o comprovante mantido no "Falta confirmar seu e-mail" passa a
  levar o nome do cadastro (M-1 acima).
- O checkout com conta, que continua atualizando o próprio cadastro.
- Respostas neutras: nada revela se o e-mail tinha linha de visitante.

## Impacto
- Quem comprou sem conta e depois criou a conta com o **próprio** e-mail perde o telefone e o CPF pré-preenchidos.
  - Ele digita de novo no próximo checkout.
  - O telefone pode ser cadastrado em "Meus dados".
  - É o lado seguro: o sistema não sabe se quem comprou é a dona do e-mail.
- Sem migration e sem mudança de tela. A auditoria registra quais campos foram apagados, nunca os valores.

## Cenários de falha (regra do dono)
- **Clique duplo na confirmação:** o código é de uso único. A segunda tentativa é recusada e nada é apagado duas vezes.
- **Concorrência entre o cadastro e um checkout sem conta com o mesmo e-mail:**
  - desde o R-87, o checkout sem sessão não altera cliente existente;
  - se a linha de visitante nasce depois do cadastro, ela não existe: o e-mail já é da conta, ainda não confirmada.
- **Confirmação e redefinição de senha ao mesmo tempo** (corrigido pela revisão do PR #46, B-2):
  - as duas leem a linha **sem trava**. Se a redefinição terminar primeiro, a confirmação simultânea ainda pode gravar a
    senha do cadastro por cima e abrir sessão (problema anterior a este PR, registrado em **R-106 (b)**);
  - para o R-104 isso não vaza nada: os dois caminhos apagam os mesmos campos da linha de visitante.
- **Acesso de outra pessoa:** sem mudança. Só quem tem o código enviado ao e-mail confirma ou redefine.
- **Cookie adulterado com outro nome:** só vale com o token certo e o código do e-mail. Quem consegue isso é a própria dona.

## Rollback
- **Código:** reverter o PR (sem migration).
- **Dados apagados não voltam:** são telefone e documento que pertenciam a quem comprou e continuam no pedido. Isso não
  afeta pedido, pagamento nem nota.

## Testes (antes da implementação)
`tests/db/r104-account-guest-data.test.ts`, falhando no código atual:
1. Compra sem conta com o e-mail X (nome, telefone e CPF de quem comprou). A dona cria a conta com o nome "Dona Real" e
   confirma. Esperado:
   - nome "Dona Real";
   - telefone e documento vazios;
   - "Meus dados" sem o telefone de quem comprou;
   - o pedido continua com os dados de quem comprou no próprio pedido.
2. Mesmo cenário por "Esqueci minha senha": telefone e documento vazios, nome mantido (resíduo).
3. Alguém cria a conta com o e-mail da dona e não confirma. A dona se cadastra e confirma: o nome é o dela.
4. Cookie de confirmação antigo, sem nome: a confirmação continua funcionando, e o telefone e o CPF herdados são apagados.
5. Cadastro novo, sem linha anterior: igual a hoje.

## Como ficou (implementação)
- `src/lib/confirmation-cookie.ts` (novo, puro): o cookie de confirmação leva `token.e-mail.nome` (base64url); o antigo
  (`token.e-mail`) continua sendo lido; nome fora de 2–120 caracteres é ignorado. `customer-session.ts` usa as duas funções.
- `customer-auth.service.ts`:
  - `signUp` põe o nome digitado no comprovante;
  - `confirmEmail` grava o nome do comprovante (quando válido) e chama `clearInheritedGuestData`, que tira telefone, documento
    e tipo de documento da linha de visitante e audita `customer.guest_data_cleared` com os NOMES dos campos;
  - `resetPassword` chama a mesma limpeza (o nome fica).
- Evidência: `docs/evidence/r104/`.

## Revisão independente (11/10/2026, Opus 5.5, SHA `964ea9a`, skill de acesso)
Veredito: **APROVADO COM RESSALVAS (BAIXAS)** — nenhum BLOQUEANTE/ALTA/MÉDIA. Comentário no PR #46. Destino:

| # | Achado | Destino |
|---|---|---|
| B-1 | pela redefinição de senha, o nome de um cadastro não confirmado de outra pessoa fica; o doc dava o caso como corrigido | **doc corrigido**; resíduo **R-106 (a)** (pedir o nome na redefinição de conta nova é decisão de tela) |
| B-2 | confirmação e redefinição leem a linha sem trava; o doc afirmava uma ordem garantida | **doc corrigido**; anterior a este PR, **R-106 (b)** |
| B-3 | faltavam testes (redefinição em conta já confirmada; clique duplo; código errado; nome com emoji, longo ou com controle) | **corrigido**: testes novos (a corrida confirmação × redefinição fica com o R-106 b) |
| B-4 | o nome aceitava NUL (falha só na confirmação, depois de gastar o código) | **corrigido**: recusado no cadastro e ignorado no cookie (`hasControlChars`, `src/lib/text.ts`) |
| B-5 | "Entrar com o Google" vai transformar visitante em conta por outro caminho | **regra escrita** (acima) e **R-106 (c)** |
| B-6 | resíduos sem registro; "PR do R-104" em vez do número | **corrigido**: R-106 (LOW) no registro; linha do R-104 cita o PR #46 |

## Revisão do merge da `main` (SHA `3ef66df`, Opus 5.5)
CORREÇÃO OBRIGATÓRIA, com 1 MÉDIA (sem BLOQUEANTE nem ALTA). A resolução do conflito em si estava certa: confirmação e
redefinição mantêm as duas regras (R-104 e R-99), e a contagem do registro de riscos bate.

- **M-1: o login antes do código perdia o nome.** Com o R-99, a senha do cadastro leva a "Falta confirmar seu e-mail" pela
  tela de login, em qualquer linha. O comprovante refeito ali (`awaitingConfirmation`) não levava o nome, e a conta nascia com
  o nome de quem comprou ou de quem fez o cadastro alheio.
  - **Correção:** o comprovante mantido (mesmo navegador) leva o nome apresentado, validado pelo `nameSchema`. Nome inválido
    é descartado.
  - **Navegador sem o cookie do cadastro** (outro aparelho, cookies apagados, janela anônima): não há de onde tirar o nome.
    Há duas saídas: guardá-lo no servidor, o que exige migration, ou pedir o nome na confirmação, que não exige. Fica como
    resíduo **R-106 (d)** (LOW, aceite do dono pendente). Telefone e documento saem do mesmo jeito; o nome aparece e é
    editável em "Meus dados", e os e-mails da loja não usam o nome.
  - **Testes** (`tests/db/r104-account-guest-data.test.ts`):
    - mesmo navegador: o nome vale; falha antes da correção (`docs/evidence/r104/merge-m1-before.log`);
    - nome inválido no comprovante: descartado;
    - outro navegador: o resíduo, documentado.
  - **Rollback:** reverter o commit; só o comprovante do login deixa de levar o nome.
