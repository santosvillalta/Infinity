---
name: infinity-ux
description: Checklist de experiência do usuário (UX) da loja Infinity e do painel. Use ao projetar ou alterar tela, texto, formulário, erro, busca, orçamento, checkout ou fluxo de compra, e na revisão de PR que mude interface. Pergunta-mestra - uma pessoa comum, no celular, faz o que veio fazer sem pensar, sem se perder e sem medo? Complementa infinity-visual-accessibility-review (aparência, contraste, teclado) e não a substitui.
---

# infinity-ux

Checklist de **experiência do usuário** para a loja (cliente) e o painel (equipe). Serve ao **autor**, antes de
escrever a tela, e ao **revisor**, junto com [infinity-reviewer](../infinity-reviewer/SKILL.md).

**Pergunta-mestra:** uma pessoa comum, no celular, consegue fazer o que veio fazer sem pensar, sem se perder e sem
ficar com medo de errar ou de ser enganada?

## 0. Limites e como esta skill se encaixa

- **Não duplica.** Contraste, foco, teclado, leitor de tela, alvo de toque, reflow e zoom ficam em
  [infinity-visual-accessibility-review](../infinity-visual-accessibility-review/SKILL.md) (WCAG 2.2 A/AA).
  O checklist do painel por tela (≤ 6 campos, defaults, erro em português simples, sem ID digitado, uma ação principal)
  é de [06-PRINCIPIOS-UX.md](../../../docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md); aqui ele é só **referenciado**.
  Invariante: desktop e mobile valem igual, e nada essencial depende de hover
  ([project-invariants §10](../infinity-reviewer/references/project-invariants.md)).
- **UX nunca vence segurança, dinheiro nem texto legal.** Uma mensagem "mais útil" que revele se um e-mail tem conta é
  achado de segurança ([infinity-security-review](../infinity-security-review/SKILL.md)). Tela que prometa pagamento,
  estoque, envio ou estorno sem suporte do service é achado de
  [infinity-financial-review](../infinity-financial-review/SKILL.md). Texto de privacidade, trocas e do aviso de
  estatística (LGPD, R-08) só muda de **posição e tamanho**, nunca de conteúdo, sem decisão do dono.
- **Mudança de tela exige o "sim" visual do dono** (capturas antes/depois, desktop e celular, claro e escuro).
  Aprovação técnica não substitui. Alterações visuais em checkpoints pequenos.
- **Dado comercial real não muda para preencher layout.** Placeholder fica identificado e fora do banco.
- Esta skill não implementa nem roda build/E2E/banco; aponta o que falta e o que provar.

## 1. Como usar

1. **Autor:** antes de escrever, diga em uma linha quem usa a tela, o que veio fazer e qual é a **única** ação
   principal. Percorra §2 (loja) ou §3 (painel) e anote no PR o que não se aplica e por quê.
2. **Revisor:** para cada item, classifique como em infinity-reviewer §5 (bug confirmado, risco plausível, limitação,
   sugestão estética opcional). Preferência estética não é bug. Estado não observado é "não verificado", nunca "testado".
3. **Se o texto do PR disser "UX" mas o diff mexe em regra de preço, frete, estoque ou pagamento**, a mudança deixou de
   ser UX: carregue as skills de dinheiro e `infinity-secure-change`.

## 2. Loja (cliente, conta, checkout)

### 2.1 Compra curta e clara
- [ ] **Uma ação principal por tela**, com cara de principal. As outras (voltar, continuar comprando) são secundárias,
      mas **parecem link ou botão**.
- [ ] Poucos passos, nenhum pedido de dado que o sistema já tem ou pode determinar (CEP já digitado, endereço da conta).
- [ ] O cliente vê **frete, prazo e total antes** de digitar dados de pagamento. Cupom e frete mudam o total na hora.
- [ ] **Nada flutuante cobre ação ou ajuda** (botão do WhatsApp, aviso de estatística, barra fixa) em 375 px, com
      teclado aberto e com menu aberto.
- [ ] Botão desativado **parece desativado** (e, quando possível, diz por quê). Botão ativo nunca parece desativado.
- [ ] Estados vazios (carrinho, categoria, pedidos) dizem o que fazer a seguir e têm caminho de volta. Título e
      subtítulo não repetem a mesma frase. Não mostrar "Filtros" para zero produtos.

### 2.2 Celular primeiro, sem hover
- [ ] Projete e revise o **celular (375 px) primeiro**; o computador amplia. Barra fixa de compra visível sem rolar,
      quando o produto é comprável.
- [ ] Nada essencial só no hover ou só em clique direito. Dica/tooltip tem equivalente em texto visível ou toque.
- [ ] Fileira de abas ou carrossel **mostra que rola** e leva à aba ativa. Tabela que vira cartão no celular.
- [ ] Texto longo, e-mail e nome grande não estouram nem quebram no meio de palavra ("e-/mail", "exemplo.co / m").

### 2.3 Textos e números em português de gente
- [ ] Português do Brasil simples, sem jargão técnico, sem código interno e sem inglês solto
      ("Estorno concluído", nunca `refund.succeeded`; "pedido entregue", nunca `order.status.delivered`).
- [ ] **Plural certo**: "1 pedido", "2 pedidos"; nunca "pedido(s)", "item(ns)", "sessão(ões)". Use o formatador único
      (`src/lib/pt-format.ts`: `num`, `plural`, `pct`) em vez de criar outro.
- [ ] **Vírgula decimal e ponto de milhar**: "62,2%", "R$ 49,75", "43.000". Datas no formato brasileiro.
- [ ] Rótulo e botão dizem **o que acontece** ("Continuar para o checkout", "Solicitar avaliação"), não "Enviar" ou "OK".
- [ ] Página sem texto cadastrado não mostra "em elaboração" ao cliente em produção (Trocas, Privacidade, Envio,
      Garantia, Termos: conferir **antes** do lançamento; é conteúdo do dono em Painel → Políticas).

### 2.4 Erros que ajudam
- [ ] O erro aparece **perto do botão que o causou** e do campo, diz **o que fazer**, mantém o que a pessoa digitou e
      leva o foco ao primeiro campo com problema (padrão em `UIUX_ERRO_FORMULARIO_A_VISTA.md`; peças em
      `src/components/store/guided-form.tsx`).
- [ ] **Sem conexão ou resposta perdida:** "seus dados continuam aqui, tente de novo". Nunca "falhou" para um resultado
      desconhecido de cobrança ou envio; o botão não permite 2ª tentativa que duplique.
- [ ] Erro de **login, cadastro e recuperação** usa mensagem **neutra** (igual para conta existente e inexistente).
      "Útil" não significa "revela". Em caso de dúvida, o lado seguro vence.
- [ ] Clique duplo e reenvio não duplicam pedido, solicitação ou mensagem (botão trava durante o envio; mesma chave).
- [ ] Link vencido ou 404 têm ícone, explicação em uma frase e botão de volta; 404 tem cabeçalho e rodapé da loja.

### 2.5 Confiança no checkout
- [ ] Nada promete **"pago"**, **"em estoque"**, **"reservado"**, **"enviado"** ou **"estornado"** sem o service confirmar.
      Pagamento em análise ou desconhecido diz isso, não "aprovado" nem "recusado".
- [ ] Prazos exibidos (reserva do pedido, validade do Pix, entrega) vêm da **configuração/service**, nunca de texto fixo.
- [ ] Como **cancelar, trocar e devolver** (direito de arrependimento, CDC art. 49) está claro e alcançável pelo site,
      inclusive para quem comprou **sem conta**.
- [ ] Sinais de confiança são verdadeiros: "Compra segura", selos e logos só se existirem de fato; nunca depoimento,
      avaliação, contagem de vendas ou "últimas unidades" inventados.
- [ ] Pedido de dado pessoal explica para quê, no ponto do pedido; coletar o mínimo.

### 2.6 Busca
- [ ] **Sem resultado** nunca é página em branco: diz o que foi buscado, sugere termos próximos ou categorias, oferece
      limpar filtros e o caminho para falar com a loja (WhatsApp/orçamento). Dado de busca sem resultado já é registrado
      para o painel ("Buscas sem resultado"): a tela e o painel contam a mesma história.
- [ ] Erro da busca (serviço fora, termo inválido ou longo demais) mostra mensagem simples e **mantém o termo digitado**;
      não mostra erro técnico nem página de erro geral.
- [ ] Digitação com erro, acento, caixa e sinônimo funcionam (a busca normaliza); um termo que o cliente claramente usa
      e não acha vira insumo para alias no painel.
- [ ] Sugestões (combobox) funcionam por toque e teclado, não cobrem o resultado e não pedem login.
- [ ] A busca nunca expõe produto fora da loja (inativo, sem preço) nem dado de admin.

### 2.7 Orçamento e manutenção fáceis
- [ ] O cliente entende **em uma frase** o que é o orçamento, quanto demora para ter retorno e o que vem depois.
- [ ] Etapas curtas, com **progresso visível** ("Etapa 2 de 3"), botão "Voltar" que **não perde** o que foi digitado, e
      pergunta só o necessário; o resto fica opcional e marcado como opcional.
- [ ] Anexo de foto: formatos e tamanho dizem-se antes, e o erro diz qual arquivo falhou e por quê.
- [ ] Na revisão final, o resumo mostra tudo o que será enviado antes do botão; depois do envio há **confirmação clara**
      com número/consulta e o próximo passo (consulta de orçamento por código).
- [ ] O prazo de retorno exibido é o que a equipe consegue cumprir (ver §4); sem prazo confirmado, dizer "retornaremos
      pelo contato informado" é melhor que prometer horas.

### 2.8 Velocidade que o cliente sente
- [ ] O clique tem **retorno imediato** (botão muda para "Enviando…", trava contra duplo clique). Operação demorada tem
      estado de carregamento; nunca tela congelada.
- [ ] Imagem tem tamanho reservado (a página não "pula" quando carrega); foto que falha cai na ilustração da peça
      (`safe-img.tsx`), nunca no ícone de imagem quebrada.
- [ ] Nada lento bloqueia a primeira tela (script de terceiros, vídeo, fonte). O que não é essencial carrega depois.
- [ ] Referência pública de "bom" (Core Web Vitals): LCP até 2,5 s, INP até 200 ms, CLS até 0,1. Medir só com evidência
      fornecida ou do CI; **não** estimar velocidade pela aparência nem rodar Lighthouse nesta revisão.

## 3. Painel (equipe)

A equipe é leiga e trabalha com pressa. Além do checklist de 6 itens do 06-PRINCIPIOS-UX:

- [ ] **Sem código de programador**: histórico, status, importação e integrações em português ("Estorno concluído",
      "Aguardando confirmação"), nunca `pending_confirmation`, `NEEDS_REVIEW`, `NODE_ENV`, `CTR`, "alias", "R-06" na tela.
- [ ] **O aviso certo, uma vez.** A caixa de impacto não se repete 2 a 4 vezes na mesma tela; ação **irreversível**
      continua aberta e clara. O aviso do código do autenticador aparece uma vez por tela.
- [ ] **Próxima ação à vista**: o pedido, o orçamento e o atendimento mostram o que fazer agora, no topo, e o que está
      atrasado ou parado sem a equipe precisar procurar.
- [ ] **Tabela no celular vira cartão** legível; campo da ação principal (ex.: "Novo custo") nunca fica espremido ou cortado.
- [ ] **Ação perigosa parece perigosa** (cor própria, confirmação, texto que diz o efeito), separada das ações comuns.
- [ ] Número de dinheiro é sempre o do service: a tela formata, não calcula nem arredonda por conta própria.
- [ ] 404 e erro do painel ficam **dentro do painel**, com menu e caminho de volta.
- [ ] Ícones e cores seguem o padrão do painel (ícones desenhados, tons do painel; nada de ✕ ! ✓ como caractere nem
      azul/âmbar "cru" do Tailwind em tela nova).

## 4. Se um dia houver avaliação de itens, perguntas públicas ou chat público

**Hoje a loja não tem nada disso** (só atendimento privado, orçamento e busca). Quando for pedido, é **funcionalidade nova
de risco alto** e precisa de documento de desenho, análise de impacto, rollback e revisão de segurança próprios
(`infinity-secure-change`, `infinity-security-review`). Guardrails para esse desenho:

- [ ] **Só quem comprou avalia** (pedido pago/entregue do próprio cliente, uma por item); pergunta pode ser de qualquer
      visitante, mas com limite de envio e antispam.
- [ ] **Nunca avaliação, nota ou pergunta inventada**, nem de exemplo no banco ou na vitrine (placeholder fica fora do
      banco). Nota média só com avaliações reais. Avaliação falsa ou incentivada sem aviso é propaganda enganosa (CDC).
- [ ] **Moderação antes de publicar**, com critério escrito (ofensa, spam, dado pessoal, concorrente) e **resposta do
      lojista** visível; crítica negativa verdadeira **não é apagada** por desagradar.
- [ ] **Sem dado pessoal exposto**: só primeiro nome ou apelido; nunca e-mail, telefone, endereço ou número de pedido.
      Tudo o que o visitante digita é tratado como não confiável (XSS, link, imagem); texto sempre escapado.
- [ ] LGPD: o cliente pode **apagar ou anonimizar** o que escreveu; o fluxo de exclusão da conta (R-08) cobre esse dado.
- [ ] Pergunta pública respondida pela equipe **não promete** estoque, prazo ou preço fora do que o service mostra.
- [ ] Estado vazio honesto ("Ainda sem avaliações"), nunca cinco estrelas por padrão. Ordenação e cálculo da média
      explicados e iguais em lista, produto e dados estruturados (SEO).

## 5. Falhas reais que esta skill existe para não repetir

Todas vieram da auditoria de design de 24/10/2026 (Visual 3). Descrição de telas, sem dado de cliente.

| O que aconteceu | Regra |
|---|---|
| No carrinho, no celular, o botão verde do WhatsApp **cobriu** "Continuar para o checkout" | §2.1: nada flutuante cobre ação |
| O aviso de estatística cobria o botão "Entrar" e ocupava ~1/5 da tela | §2.1; só posição/tamanho, nunca o texto (LGPD) |
| No tema escuro, as bolinhas de escolha ficavam brancas, parecendo todas marcadas | acessibilidade + §2.1 (estado claro) |
| Na conta pelo celular, a aba ativa ficava fora da tela | §2.2 |
| "Excluir minha conta" tinha o mesmo botão preto das ações normais; botão desativado parecia clicável | §2.1 e §3 (perigo parece perigo) |
| "pedido(s)", "sessão(ões)", "62.2%", "43000" em ~35 telas do painel | §2.3 |
| Histórico do pedido mostrava `refund.succeeded` | §3 |
| Campo "Novo custo" espremido (a ação principal da tela) | §3 |
| Caixa "Sensível · Reversível" repetida 2 a 4 vezes por tela, uma tela inteira no celular antes do 1º campo | §3 |
| Erro de envio aparecia no topo do formulário, longe do botão; o cliente achava que "só atualizou" | §2.4 |
| Páginas institucionais mostravam "em elaboração" quando o dono não preencheu o texto | §2.3 |
| 404 do painel era a tela da loja, sem caminho de volta | §3 |

## 6. Evidência e entrega

- **Autor:** no PR, liste telas afetadas, o que cada bloco aplicável de §2/§3 exigiu e o que **não** foi verificado.
  Capturas antes/depois em 375 px e 1280 px, claro e escuro, estado normal e de erro.
- **Revisor:** matriz curta por tela (celular, computador, erro/vazio, escuro) com **verificado / revisão estática / não
  verificado**; achados no formato de infinity-reviewer §5; decisão única de §6 do mesmo documento.
- Encerre pedindo o "sim" visual do dono por item. Não declare aprovada a experiência só com CI verde.
