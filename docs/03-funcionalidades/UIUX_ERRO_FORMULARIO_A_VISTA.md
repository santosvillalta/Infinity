# Erro ao enviar fica à vista (manutenção e orçamento)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Bug relatado pelo dono na demonstração (12/10/2026; PC, Chrome, tela larga). Branch `claude/uiux-form-error-visible`,
> base `main` `f40dc78`. Escrito ANTES do código; precisa do "sim" do dono (capturas antes/depois com a coordenação).

## 1. O problema
No assistente de manutenção (`/manutencao`), na etapa 4, o dono clicou "Solicitar avaliação": a página "deu uma
atualizada", não saiu dali e nenhuma solicitação foi criada. Com os mesmos dados e um contato válido, o envio funciona.

Causa (`maintenance-wizard.tsx`): quando o envio é barrado, o motivo aparece **fora da tela de quem está no botão**:
- **contato com erro** (ex.: telefone sem DDD): o envio só para, e o erro aparece ao lado do campo, no alto da etapa. Nada
  muda perto do botão; o foco fica no botão;
- **erro do servidor** que mantém a etapa (origem não permitida, muitas solicitações seguidas, dado recusado, envio
  anti-robô) ou **falta de conexão**: o aviso aparece no topo do formulário, também longe do botão e sem foco.

O pedido de orçamento (`/orcamento`) tem o mesmo padrão na revisão (etapa 3): um erro no envio aparecia só no topo. A etapa
1 da manutenção também: "Continuar" sem nada marcado põe o aviso no topo, longe do botão no celular.

**Já estão certos e não mudam:**
- o checkout leva o foco ao primeiro campo inválido e ao aviso geral, e a mensagem do frete fica logo acima do
  "Continuar";
- entrar e criar conta levam o foco ao campo com erro;
- nas etapas 1 e 2 do orçamento, "Continuar" já leva o foco ao campo com erro.

## 2. O que muda (só interface)
- **Peças compartilhadas** (`src/components/store/guided-form.tsx`, as mesmas dos dois fluxos guiados):
  - `revealFirstError`: depois de renderizar o erro, rola até o centro da tela e põe o foco no 1º campo inválido
    (`aria-invalid`). Se nenhum campo estiver inválido, faz isso com o aviso geral (`data-form-error`). O leitor de tela lê
    o erro associado ao campo. Sem animação para quem pede menos movimento.
  - `SubmitFeedback`: junto do botão de enviar, mostra o próprio erro geral, como alerta que recebe o foco. Com campos
    inválidos, mostra o aviso curto **"Confira os campos destacados acima."**, que some quando os campos são corrigidos.
- **Manutenção:**
  - etapa 4: contato com erro → o foco vai ao 1º campo com erro, e o aviso curto aparece junto do botão;
  - etapa 4: erro do servidor ou sem conexão → o aviso aparece junto do botão, com foco (o botão continua à vista);
  - etapa 1: "Continuar" sem nada marcado → leva até o aviso, com foco.
- **Orçamento:**
  - revisão: erro do servidor ou sem conexão → o aviso aparece junto do botão, com foco;
  - ao enviar com item ou contato inválido, volta à etapa com o foco no campo com erro, e não no título da etapa.
- **Nada muda** em validação, mensagens, envio, servidor, chave de idempotência, botão travado durante o envio ou dados
  enviados.

## 3. Falhas e cenários
| Cenário | Como fica |
|---|---|
| Clique duplo / reenvio | Igual: o botão fica travado enquanto envia; o reenvio usa a mesma chave (não duplica) |
| Resposta perdida / sem conexão | O aviso "seus dados continuam aqui — tente de novo" aparece junto do botão |
| Servidor recusa (403, 429, dado inválido) | O motivo aparece junto do botão. Se o erro é de outra etapa, o fluxo volta a ela, como antes |
| Contato inválido | Foco e rolagem até o campo; aviso curto junto do botão |
| Leitor de tela / teclado | O foco vai ao campo, cujo erro está associado, ou ao alerta. O alerta é anunciado |
| Pouco movimento (`prefers-reduced-motion`) | Rolagem sem animação |
| Celular | Mesmo comportamento; o aviso fica logo acima do botão (os botões empilham) |

## 4. Rollback
Reverter o PR. Não há migration, dado, configuração nem mudança de servidor.

## 5. Testes (escritos antes)
- **E2E** em tela larga (1920×1080) e celular (390×844):
  - `tests/e2e/manutencao.spec.ts`: telefone sem DDD (foco no campo e aviso junto do botão), erro do servidor (aviso
    junto do botão, com foco) e etapa 1 sem nada marcado;
  - `tests/e2e/orcamento-solicitar.spec.ts`: falha no envio (aviso junto do botão, com foco).

  Os envios são interceptados ou cortados no navegador, então nada é gravado.
- **Unidade:** `src/components/store/__tests__/guided-form-feedback.test.ts` (`revealFirstError` e `SubmitFeedback`).
- **Evidência:** `docs/evidence/erro-formulario/`.
