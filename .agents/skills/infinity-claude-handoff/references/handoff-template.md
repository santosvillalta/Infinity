# Modelo de handoff para Claude Code — Infinity Technology

> Referência da skill `infinity-claude-handoff`. Use as seções **aplicáveis**, nesta ordem. Seção sem conteúdo
> útil é omitida — não escreva "N/A" só para cumprir o modelo. O melhor prompt não é o maior: é o que remove
> ambiguidade.

```
TÍTULO
<Projeto · risco/etapa · objetivo em uma linha>

0. ESTADO ATUAL
<o que está em main, PRs abertos, o que foi aprovado e o que não foi>

1. CONTEXTO
<por que esta mudança existe; links para HANDOFF/RISK_REGISTER>

2. BASE / BRANCH / HEAD / PR / WIP
<base e SHA; branch a usar ou criar; HEAD revisado; PR; trabalho não commitado a preservar>

3. FATOS COMPROVADOS
<cada fato com evidência: arquivo:linha, teste, log de CI, SHA>

4. PROBLEMAS
<por problema: classe, severidade, arquivo/trecho, causa, cenário, consequência>

5. OBJETIVO
<comportamento final esperado, verificável>

6. INVARIANTES
<o que não pode mudar: regras de negócio, contratos, histórico, dados reais, travas de _test>

7. DOMÍNIOS IMPACTADOS
<Order, Payment, Refund, Return, Reservation, InventoryMovement, Shipment, FiscalDocument… só os relevantes>

8. EFEITOS DE SEGUNDA ORDEM
<"se corrigirmos X, pode quebrar Y porque Z" — só superfícies relevantes>

9. CENÁRIOS ADVERSARIAIS
<entrada/estado → resultado esperado>

10. SEGURANÇA
<RBAC, ownership, auditoria, rate limit, PII, segredos… só o aplicável>

11. CONCORRÊNCIA
<quem compete pelo mesmo estado; lock/constraint esperado>

12. IDEMPOTÊNCIA
<identidade da operação; o que acontece em retry/refresh/crash/webhook/reconciliação>

13. MIGRATION
<necessária ou não; aditiva; dados legados; lock; se "sem migration", dizer explicitamente>

14. ROLLBACK
<como voltar código e dados; compatibilidade código antigo × schema novo>

15. UX / ADMIN / CLIENTE
<mensagens, telas, estados vazios; desktop e mobile; nada essencial depende de hover>

16. TESTES DIRECIONADOS
<reprodução do bug (falha hoje), happy, negative, concorrência, dados históricos, falha do provedor>

17. REGRESSÃO
<typecheck, lint, Vitest, build, E2E — conforme a superfície>
<proibido: skip novo, asserção removida, || true, continue-on-error, retry arbitrário, timeout sem causa>

18. DOCUMENTAÇÃO
<quais docs atualizar e com qual status: IMPLEMENTADO / VALIDADO LOCALMENTE / CI PENDENTE / VALIDADO EM CI /
RESOLVIDO — nunca RESOLVIDO sem evidência>

19. GIT
<branch nova a partir de qual base; commits separados; sem force-push; sem reescrever histórico revisado>

20. PR
<abrir PR para main; título; o que o corpo deve conter>

21. CI
<aguardar o CI real no SHA final; se vermelho, investigar a causa raiz>

22. CRITÉRIOS DE ACEITE
<lista verificável; cada item ligado a teste ou evidência>

23. ÁREAS IMPACTADAS
<pedir no relatório: MODIFICADA / IMPACTADA INDIRETAMENTE / TESTADA SEM ALTERAÇÃO / NÃO TOCADA / REQUER REVISÃO>

24. LINKS PARA REVISÃO VISUAL (só se a UI mudar)
<URL e porta reais; Cliente/Loja/Admin; o que observar; cenário; credencial fictícia sem segredo;
desktop/mobile. Nunca inventar URL. Backend-only: "SEM PÁGINA VISUAL DIRETA">

25. RELATÓRIO FINAL
<o que Claude deve entregar: arquivos, diff, commits, PR, CI, testes, riscos, áreas impactadas>

26. REGRA DE PARADA
<ex.: "Quando o CI estiver verde, entregue o relatório final e pare. Não inicie o próximo estágio.
Não faça merge.">
```

## Checklist antes de entregar

- [ ] Fatos separados de hipóteses; hipóteses viram testes, não ordens.
- [ ] "Coisas já corretas" e "coisas que não podem mudar" explícitas.
- [ ] Efeitos de segunda ordem verificados para cada superfície relevante.
- [ ] Cada problema tem teste que falha no código atual.
- [ ] Nenhuma recomendação de skip, asserção removida, `|| true`, `continue-on-error`, retry ou timeout arbitrário.
- [ ] Status documental exigido corresponde à evidência possível.
- [ ] Sem instrução de merge, deploy ou force-push.
- [ ] Regra de parada explícita.
- [ ] Sem segredo, credencial real, PII ou conteúdo de `.env*` no prompt.
