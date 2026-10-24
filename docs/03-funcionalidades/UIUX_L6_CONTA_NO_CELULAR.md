# Conta do cliente no celular — lote L6

> [Índice da documentação](../README.md) › **Funcionalidades**

> Lote **L6** da auditoria de design de 24/10/2026 (Visual 3). O dono aprovou "L6 se sobrar tempo". Branch `claude/visual3-l6-conta`,
> base `main` `e92c969`. Escrito ANTES do código. Precisa do "sim" do dono nas capturas antes/depois.

## 1. O problema
- **Abas da conta no celular** ("Visão geral, Meus pedidos, Atendimento, Meus dados, Segurança, Privacidade"):
  - são uma fileira que rola para o lado;
  - em "Meus dados", "Segurança" e "Privacidade" **a aba ativa fica fora da tela**: o cliente não vê onde está;
  - só o corte de "Aten…" sugere que a fileira rola.
- **"Quero excluir minha conta"** usa o **mesmo botão preto** das ações comuns. É uma ação séria, sem cor de perigo.
- **Botão desativado** ("Alterar senha", "Enviar os códigos" antes de preencher): cinza com letra branca. **Parece clicável.**

## 2. O que muda (só aparência; nenhuma ação, regra ou texto)
1. **`account-nav.tsx`:**
   - ao abrir a página, a fileira **rola sozinha até a aba ativa**, só na horizontal (a página não pula);
   - as bordas da fileira ganham um **degradê** que mostra que dá para rolar;
   - no computador fica igual (coluna).
2. **`auth-forms.tsx` (`SubmitButton`):**
   - ganha a opção **`danger`** (vermelho, texto branco 6:1);
   - o estado **desativado** fica **claramente desativado**: fundo suave, texto apagado e cursor de proibido, no lugar do "preto
     transparente";
   - vale para todos os botões de envio da conta. Enquanto envia, o botão continua mostrando a rodinha.
3. **`privacy-forms.tsx` (o botão continua no cartão "Excluir minha conta" que já existe; não há uma "zona de risco" separada — a cor de perigo é o que muda):** "Quero excluir minha conta" e "Excluir minha conta em 7 dias" usam `danger`. Os textos, os passos (código e
   palavra de confirmação) e os ids dos formulários **não mudam**.

**Revisão do #125:** a fileira de abas ganhou `relative` (o `offsetLeft` da aba é medido a partir dela), e o botão desativado não sobe
nem acende a linha RGB ao passar o mouse (`:not(:disabled)` no `globals.css`).

## 3. Impacto
- **Loja (conta):** as abas em todas as páginas da conta e os botões de envio das telas de conta, entrar e criar conta. Painel: nenhum.
- **Testes:**
  - novo `src/components/store/__tests__/l6-conta.test.ts`, que lê o código;
  - o E2E `lgpd-conta` procura o botão pelo texto, que não muda.

## 4. Cenários de falha
| Falha | Efeito | Como notar |
|---|---|---|
| A rolagem automática mexe na rolagem da página | a página pula ao abrir | uso `scrollTo` só da fileira (eixo horizontal), nunca `scrollIntoView` |
| Botão desativado fica com contraste baixo | texto ilegível | cores do tema: texto apagado sobre fundo suave ≥ 4,5:1 nos dois temas |

## 5. Rollback
Reverter o PR. Só aparência, sem dado, migration ou configuração.
