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
confirma, a conta fica com o nome que o outro digitou.

## Regra nova
- **Confirmação do cadastro:** a conta passa a ter o **nome digitado no cadastro** por quem acabou de provar que é dona do
  e-mail. Se a linha era de **visitante**, o telefone e o documento (CPF/CNPJ) herdados são **apagados**.
  - O nome viaja no próprio comprovante do cadastro, o cookie de confirmação, que já carrega o token e o e-mail.
  - Quem pode mudá-lo é a mesma pessoa que confirma o e-mail. Ela já pode mudar o nome depois em "Meus dados", então isso
    não abre nenhum poder novo.
  - Cookie antigo, sem o nome, continua valendo: nesse caso o nome não muda e o resto da regra vale igual.
- **"Esqueci minha senha" sobre linha de visitante:** apaga o telefone e o documento herdados.
  - O nome fica, porque esse fluxo não pede nome.
  - A pessoa vê e edita o nome em "Meus dados". Fica registrado como resíduo baixo.
- **O que não é apagado:** os dados de cada pedido continuam no próprio pedido (`customerSnapshot`). O pedido feito sem conta
  continua marcado (R-87) e, na conta, aparece sem endereço, observação nem nota fiscal.
- **Endereços:** desde o R-87, a linha de visitante não guarda endereço. Linhas de antes do R-87 só existem em dados de teste,
  porque a produção nunca rodou.

## O que NÃO muda
- Cadastro novo, sem linha anterior.
- Login, sessões e consulta de pedido com código.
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
- **Confirmação e redefinição de senha ao mesmo tempo:**
  - as duas rodam numa transação que lê a linha;
  - quem confirmar primeiro marca o e-mail como comprovado, e a outra não reaplica nada (código pendente invalidado);
  - os dois caminhos apagam os mesmos campos.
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

