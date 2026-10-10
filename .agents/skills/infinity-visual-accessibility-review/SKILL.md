---
name: infinity-visual-accessibility-review
description: Review Infinity storefront, customer account and admin UI changes for visual regressions, responsive behavior and accessibility. Use alongside infinity-reviewer for UI reviews and visual checkpoints; produces read-only findings and a Claude handoff, without implementing or approving the owner's visual checkpoint.
---

# infinity-visual-accessibility-review

Complemento de [infinity-reviewer](../infinity-reviewer/SKILL.md) para revisão de interface.
As permissões continuam em [AGENTS.md](../../../AGENTS.md): esta skill não autoriza escrita, testes que
gerem artefatos, operações comerciais nem publicação automática de achados no GitHub.
Preserve Claude implementa → Codex revisa → usuário aprova o visual → Claude corrige.

## Contexto e evidência

Leia os componentes e estilos alterados, seus consumidores e as decisões visuais pertinentes em
[06-PRINCIPIOS-UX.md](../../../docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md). Preserve os tokens e padrões existentes;
não transforme preferência estética em bug nem proponha redesign fora do pedido.

Registre base/HEAD exatos, rotas, estado da tela, origem da evidência e dimensões em CSS pixels.
Capturas, DOM e resultados de CI podem corresponder a outro SHA: declare essa diferença.
Código mostra a implementação; decisões aprovadas mostram a intenção. Investigue divergências conforme
infinity-reviewer, sem precedência automática.

Prefira capturas fornecidas e evidências existentes. Inspeção interativa só quando autorizada e compatível
com read-only; uma navegação pode escrever sessão, analytics ou outros dados. Não envie formulários,
faça login, crie pedido, aceite orçamento ou acione pagamento para obter uma captura.
Se não houver evidência segura da interface, revise o código e registre o comportamento visual como
não verificado. Não inicie servidores, prepare fixtures ou execute Playwright/Lighthouse/axe com escrita;
peça essas evidências ao Claude no handoff.

## Revisão proporcional à mudança

- **Desktop e mobile:** conferir reflow, cortes, sobreposição, menus, tabelas, modais, elementos fixos e
  ações essenciais. Nada essencial depende de hover. Comparar estados e conteúdo equivalentes; distinguir
  viewport estreito de dispositivo real. Incluir textos longos e zoom quando a superfície justificar.
- **Teclado e semântica:** nome acessível de controles, labels associados, ordem e visibilidade de foco,
  foco não oculto, abertura/fechamento de diálogos e retorno do foco. Código e screenshot não provam
  funcionamento por teclado ou leitor de tela: indicar o que exige evidência específica.
- **Leitura e interação:** contraste, significado além de cor, alternativas de imagens, tamanho e
  espaçamento de alvos, orientação e movimento reduzido quando pertinente. Não estimar contraste pela
  aparência: usar cores efetivamente renderizadas, fundo/opacidade/estado e cálculo documentado.
- **Formulários e estados:** instruções, obrigatoriedade, erro associado ao campo, recuperação, mensagens
  de status acessíveis, loading, vazio, sucesso, falha e permissão negada. Avaliar estados existentes ou
  evidências fornecidas; não provocá-los com mutações.
- **Verdade de domínio:** mensagem não promete pagamento aprovado, estoque ou envio sem suporte no
  serviço. Se o problema envolver dinheiro, pedido ou estoque, carregar também
  [infinity-financial-review](../infinity-financial-review/SKILL.md); correção de domínio não vira remendo de UI.

Use [WCAG 2.2, critérios A/AA](https://www.w3.org/WAI/WCAG22/quickref/) como referência técnica,
citando o critério aplicável e suas exceções. Por exemplo, distinguir o mínimo de alvo de 24 CSS pixels
(2.5.8, com exceções) da recomendação de conforto de 44 pixels; não apresentar recomendação como
requisito AA. Esta revisão parcial não certifica conformidade WCAG integral.

## Relatório e parada

Reutilize classes, severidades e decisão de infinity-reviewer. Para cada achado, informe arquivo/linha
quando verificável, rota/viewport/estado, causa, efeito para o usuário, evidência e validação esperada.
Separe bug confirmado, risco plausível, limitação de evidência e sugestão estética opcional.
Não declare estados não observados como testados nem encerre riscos apenas com screenshot ou CI verde.

Inclua uma matriz curta por superfície: desktop, mobile, teclado/assistiva e estados relevantes,
marcando verificado, revisão estática ou não verificado. Se houver URL, informar host/porta reais e origem
da evidência; confirmar resposta somente por acesso seguro autorizado ou evidência identificada.
Nunca inventar link ativo nem expor credenciais/PII.

Quando precisar de correção, usar [infinity-claude-handoff](../infinity-claude-handoff/SKILL.md) somente
na resposta ao usuário, com reprodução, comportamento esperado e evidências a produzir.
A aprovação visual é do usuário; aprovação técnica não a substitui. Entregar a revisão e parar,
sem implementar, publicar, fazer merge ou iniciar a próxima etapa.
