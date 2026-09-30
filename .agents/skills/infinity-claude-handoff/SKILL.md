---
name: infinity-claude-handoff
description: Use after an Infinity code review determines that Claude Code must implement corrections or the next approved stage. Converts verified review findings into a complete implementation prompt for Claude Code without changing repository files.
---

# infinity-claude-handoff

Transforma uma revisão concluída (`infinity-reviewer`, e `infinity-financial-review` quando houver) em uma
**especificação de implementação** para Claude Code. O Codex só **escreve o prompt** na resposta ao usuário, sob o
título `CLAUDE HANDOFF` / `PROMPT PARA CLAUDE CODE` (ver `AGENTS.md` §2.2); não cria arquivo, não edita, não
commita e **nunca publica o handoff no GitHub** (comentário, review, issue ou PR) — ver `AGENTS.md` §2.

Modelo completo: [`references/handoff-template.md`](references/handoff-template.md).

## 1. Triagem antes de escrever

Separe explicitamente:

- **FATOS COMPROVADOS** — com SHA, arquivo e linha, teste ou log de CI;
- **HIPÓTESES** — o que falta para confirmar;
- **RISCO RESIDUAL** — o que continuará aberto após a correção;
- **COISAS JÁ CORRETAS** — para Claude não "consertar" o que funciona;
- **COISAS QUE PRECISAM MUDAR**;
- **COISAS QUE NÃO PODEM MUDAR** — invariantes, contratos, histórico, dados reais.

Hipótese não vira ordem de correção: vira pedido de teste que a confirme ou descarte.

## 2. Qualidade do prompt

- Proibido reduzir a "corrija os achados". Cada problema precisa de causa, cenário, comportamento esperado e teste.
- **O melhor prompt não é o maior; é o que remove ambiguidade.** Omita seções irrelevantes.
- Diga o que é decisão já tomada (não re-litigar) e o que Claude deve decidir e justificar.

## 3. Efeitos de segunda ordem

Antes de entregar, pergunte: *se corrigirmos X, o que pode quebrar em* Payment? Refund? Order? Reservation?
Inventory? Shipment? Cancellation? Return? Fiscal? Customer? Admin? Webhook? Jobs? Audit? Cache? Migration?
Rollback? — e inclua no prompt **somente** as superfícies relevantes, com o motivo.

## 4. Testes

Para bugs importantes, peça:

- caso que reproduz o bug (e que falha no código atual);
- happy path;
- negative path;
- concurrency path, se relevante;
- historical-data path, se relevante;
- provider failure, se relevante.

Depois, a regressão completa apropriada (typecheck, lint, Vitest, build, E2E conforme a superfície).

**Proibido recomendar**: skip novo; asserção removida para passar; `|| true`; `continue-on-error`; retry arbitrário;
timeout aumentado sem causa.

## 5. Status documental

O prompt exige que a documentação use o estado verdadeiro: IMPLEMENTADO · VALIDADO LOCALMENTE · CI PENDENTE ·
VALIDADO EM CI · RESOLVIDO. **Nunca RESOLVIDO sem evidência adequada** (CI verde no SHA, merge humano e critério de
fechamento do risco).

## 6. Git e CI

Preserve o histórico. Quando aplicável:

```
branch → implementação → testes locais → commit → push → PR → CI → relatório → parar
```

Nada de force-push, rebase de branch alheia, reescrita de histórico já revisado. **Nunca instruir merge
automático.**

## 7. Relatório exigido de Claude

Quando houver alteração de código, peça a classificação das áreas:

- **MODIFICADA**
- **IMPACTADA INDIRETAMENTE**
- **TESTADA SEM ALTERAÇÃO**
- **NÃO TOCADA**
- **REQUER REVISÃO**

## 8. Revisão visual

Se a UI mudar, exija **LINKS PARA REVISÃO VISUAL** com: URL real, porta real, área (Cliente/Loja/Admin), o que
observar, cenário, credencial fictícia sem revelar segredo, desktop e mobile. **Nunca inventar URL.**
Mudança só de backend: escrever **SEM PÁGINA VISUAL DIRETA**.

## 9. Regra de parada

Todo prompt termina dizendo exatamente onde Claude para. Exemplo:

> Quando o CI estiver verde, entregue o relatório final e pare. Não inicie o próximo estágio. Não faça merge.
