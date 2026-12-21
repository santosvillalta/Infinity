# Nada cobrindo a tela no celular (WhatsApp e aviso de estatística) — lote L1

> [Índice da documentação](../README.md) › **Funcionalidades**

> Lote **L1** da auditoria de design de 24/10/2026 (Visual 3; relatório fora do repositório, com a coordenação). O dono aprovou o
> lote ao ver a prévia. Branch `claude/visual3-l1-flutuantes`, base `main` `e92c969`. Escrito ANTES do código. Precisa do "sim" do
> dono nas capturas antes/depois (computador e celular, claro e escuro), registrado no PR pela coordenação.

> **06/12/2026 (Arq 44):** o botão redondo continua como descrito aqui; ganhou, ao lado, um balão separado de compra em quantidade (`.st-wa-note`), que segue as mesmas regras de empilhamento (**08/12/2026, Arq 48: na página do produto o balão não abre em tela nenhuma; o botão redondo continua**). O rodapé do celular agora reserva o espaço no bloco `.st-footer-main` (o 1º filho passou a ser a faixa de quantidade). Ver [`COMPRA_EM_QUANTIDADE.md`](COMPRA_EM_QUANTIDADE.md).

## 1. O problema (visto nas capturas da `main`)
- **Carrinho, celular:** o botão verde "WhatsApp" (fixo no canto) fica **em cima do botão "Continuar para o checkout"**. É o
  passo mais importante da compra.
- **Checkout, celular:** o mesmo botão cobre o texto de ajuda dos campos e os links do rodapé ("Envio", "Atendimento").
- **Contraste do botão:** texto branco sobre o verde `green-600` (#00a63e) = **3,2:1**, abaixo do mínimo de 4,5:1 para texto
  (WCAG 1.4.3). É o único erro de contraste do axe-core em **todas** as telas da loja.
- **Aviso de estatística (1ª visita), celular:** é um cartão de três linhas que flutua a 80 px do rodapé (acima do WhatsApp). Cobre o botão
  "Entrar" em `/entrar`, os campos de "Nova conversa" e, com o menu aberto, a lista de categorias.
- **Rodapé, celular:** o botão do WhatsApp fica em cima dos últimos links do rodapé ("Trocas e devoluções").

## 2. O que muda (só aparência e posição; nenhuma regra, texto legal ou dado)
1. **Botão do WhatsApp** (`src/components/store/whatsapp-fab.tsx`):
   - **(07/12/2026: o ícone agora é o logo do WhatsApp — `WhatsAppIcon`, ver `COMPRA_EM_QUANTIDADE.md`; o texto abaixo descreve o balão genérico da época do lote.)**
   - vira um **botão redondo de 56 px com o ícone de balão** (mesmo ícone `MessageCircle` usado em "Falar no WhatsApp" do
     produto);
   - o nome acessível continua "Falar no WhatsApp";
   - o verde fica mais escuro, **#0d7f3f**: ícone branco 5,1:1; contra o fundo claro da loja 4,7:1 e contra o escuro 3,7:1 (≥ 3:1, WCAG 1.4.11);
   - ganha um anel de foco visível.
2. **O WhatsApp sai também do carrinho e do checkout** (`/carrinho`, `/checkout`), como já acontece em orçamento e manutenção.
   Nessas telas a ajuda continua à mão: no carrinho, "Precisa de ajuda para identificar uma peça?"; no checkout, o rodapé com
   "Atendimento" (abre em nova aba). Nas outras páginas o botão continua igual em comportamento.
3. **Aviso de estatística no celular** (`src/components/store/stats-notice.tsx` + `globals.css`):
   - vira **faixa colada no rodapé**, na largura toda e com cantos de cima arredondados;
   - o texto fica um pouco menor, com os dois botões lado a lado, ainda com **44 px de altura**;
   - o **texto, os botões, o link da política e o funcionamento (formulário sem JavaScript) não mudam** (LGPD, R-08 §12, D-7);
   - enquanto a faixa está aberta, a página ganha espaço embaixo, para o último conteúdo poder subir acima dela;
   - **some enquanto o menu do celular está aberto** e volta ao fechar (a escolha não muda);
   - no computador fica igual (cartão no canto esquerdo). Desde 21/12/2026 (Arq 49), na **página do produto**, em tablet e computador, o botão do
     WhatsApp também fica à esquerda, para não encostar na caixa de compra. Com o cartão aberto, ele sobe e fica acima do cartão (`.st-wa-left`).
4. **Ordem de baixo para cima no celular:**
   - barra fixa de compra (só no produto), depois a faixa de estatística, depois o botão do WhatsApp;
   - **nenhum cobre o outro**;
   - antes a ordem era barra, WhatsApp, faixa.
5. **Rodapé no celular:** quando o botão do WhatsApp existe, o rodapé ganha espaço embaixo, para os últimos links não ficarem atrás
   dele.

**Não muda:**
- quem vê a faixa (1ª visita, sem Sec-GPC/DNT);
- o cookie e a escolha;
- o link do WhatsApp (número de Empresa);
- a barra fixa de compra;
- o computador, a não ser a cor e o formato do botão do WhatsApp.

## 3. Impacto
- **Loja (cliente):** todas as páginas com o botão do WhatsApp ou a faixa de estatística. Painel: nenhum.
- **Testes:**
  - `whatsapp-fab.test.ts`: carrinho e checkout passam a esconder o botão;
  - `stats-notice.test.ts`: posição nova no celular;
  - `lgpd-estatistica.spec.ts` (E2E): a regra continua sendo "**nada se sobrepõe**", mas a ordem esperada muda. Antes o teste exigia a faixa acima do WhatsApp; agora o WhatsApp fica
    acima da faixa. A barra de compra continua embaixo de tudo;
  - teste novo `botoes-flutuantes.test.ts`: lê o CSS e o componente (contraste do verde calculado, rotas escondidas, faixa
    some com o menu aberto).
- **Segurança e dados:** nada. Sem rota, sem service, sem banco. Nenhum nome de classe com cara de anúncio (V-62): `st-wa`,
  `st-stats`.

## 4. Cenários de falha
| Falha | Efeito | Como notar |
|---|---|---|
| A faixa e o WhatsApp se sobrepõem em alguma tela de celular | um botão cobre o outro | E2E `lgpd-estatistica` (celular, home e produto) e capturas |
| A faixa não some com o menu aberto | volta o problema de hoje (cobre as categorias) | captura do menu aberto |
| O botão redondo perde o nome acessível | leitor de tela anuncia só "link" | teste lê `aria-label="Falar no WhatsApp"` |
| Alguém precisa do WhatsApp no carrinho ou no checkout | não há o atalho flutuante nessas duas telas | a ajuda continua na página (seção 2) e o botão volta ao sair delas; reverter é uma linha (`HIDDEN_ON`) |

## 5. Rollback
Reverter o PR. Muda só aparência (CSS, um componente e um texto de teste), sem dado, migration ou configuração.
