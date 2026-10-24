---
name: infinity-reviewer
description: Use when reviewing pull requests, commits, migrations, tests, architecture or release readiness in the Infinity Technology repository. Performs read-only adversarial review and produces a technical decision without modifying the repository.
---

# infinity-reviewer

Revisão **read-only** e adversarial, no nível de um revisor sênior. Esta skill não edita, não formata, não commita
e não muda de branch — ver `AGENTS.md` §2. Se a mudança tocar dinheiro, pedido, reserva, estoque, webhook ou
conciliação, carregue também `infinity-financial-review`.

## 1. Contexto antes de revisar

Leia só o que for relevante para a mudança (tarefa trivial não exige tudo):

| Documento | Quando |
|---|---|
| `docs/00-comece-aqui/START_HERE.md` | sempre que não conhecer o repositório |
| `docs/00-comece-aqui/CURRENT_STATE.md` | estado de `main`, etapas concluídas, PRs abertos |
| `docs/00-comece-aqui/NEXT_STEPS.md` | o que foi planejado e o que está fora de escopo |
| `docs/08-historico/HANDOFF_26C.md` | pós-venda, estornos, pagamentos (e o HANDOFF da etapa revisada) |
| `docs/06-riscos-e-bugs/RISK_REGISTER.md` | riscos conhecidos (R-xx) e seu status real |
| `docs/06-riscos-e-bugs/BUG_TRIAGE.md` | bugs já triados — evitar reportar duplicata como novidade |
| `docs/07-lancamento/LAUNCH_READINESS.md` | revisões de prontidão de release |
| `docs/05-seguranca/SECURITY_HARDENING_PLAN.md` | mudanças de segurança |
| `docs/02-arquitetura/CORE_PLATFORM_MAP.md` | acoplamentos entre módulos (superfícies indiretas) |
| `docs/07-lancamento/PRODUCTION_ROLLOUT_PLAN.md` | deploy, migrations em produção, rollback |
| `PROJECT_CONTEXT.md` | regras de negócio e decisões permanentes |

Invariantes do projeto: [`references/project-invariants.md`](references/project-invariants.md).

## 2. Identificação obrigatória

Toda revisão começa registrando:

- **base** (branch e SHA);
- **HEAD** (branch e SHA);
- **SHA exato revisado** — se o HEAD mudar durante a revisão, a revisão vale só para o SHA registrado;
- **intenção da mudança** (PR, prompt, risco R-xx) — e se o diff realmente cumpre essa intenção;
- **diff** completo (`git diff <base>...<head>`), não só o resumo do PR;
- **superfícies diretas** (arquivos alterados);
- **superfícies indiretas** (quem chama, quem lê a mesma tabela/estado, jobs, webhooks, telas, relatórios);
- **migrations** (aditiva? reversível? lock em tabela grande? dados legados?);
- **rollback** (existe script? o código antigo funciona com o schema novo?);
- **testes** (o que cobrem, o que falharia sem a correção, o que não cobrem);
- **CI** (status no SHA revisado, jobs pulados, testes `skip`);
- **riscos residuais**.

## 3. Postura adversarial

- **Não aceite "testes verdes = código correto".** Pergunte: o teste falharia no código antigo? A asserção prova o
  comportamento ou só a ausência de exceção? O fixture reproduz o cenário real?
- Construa cenários concretos: concorrência (duas requisições, webhook + job), crash entre dois passos, resposta
  perdida, evento duplicado ou fora de ordem, dados legados, entrada maliciosa, usuário sem permissão, provedor
  retornando formato inesperado.
- Procure regressão fora do diff: outro caminho que escreve o mesmo estado, tela que lê o campo alterado, job que
  assume a regra antiga.
- Desconfie de: `skip` novo, asserção removida ou afrouxada, `|| true`, `continue-on-error`, retry arbitrário,
  timeout aumentado sem causa, `catch` que engole erro, `any`/cast que esconde tipo.
- Verifique se a documentação de status diz a verdade (ver §7).
- Separe **WHAT IS** (código) de **WHAT SHOULD BE** (decisões e invariantes aprovadas). Nenhum dos dois vence
  automaticamente numa divergência — investigue e classifique conforme
  [`references/project-invariants.md`](references/project-invariants.md) §0; se não der para decidir, registre
  como hipótese **REQUER REVISÃO**.

## 4. Segurança

Considere, **quando relevante para o diff**: authentication, sessions, cookies, RBAC, least privilege, ownership,
IDOR, CSRF, XSS, SQL/ORM injection, SSRF, open redirects, mass assignment, brute force, credential stuffing,
rate limiting, enumeration, uploads, private storage, webhooks (assinatura, replay), payment abuse, refund abuse,
race conditions, idempotency, secrets, logs, PII, cache, CORS, CSP, dependencies, supply chain, CI/CD, backup,
restore, admin actions, DoS, privilege escalation.

**Não liste ameaças irrelevantes só para preencher relatório.** Cada ameaça citada precisa de um caminho concreto
no código revisado.

### 4.1 Lições que se repetem

Cada regra vale só quando o diff toca o assunto. Uma regra por lição.

- **Manual e guias do dono são parte da segurança** (V-50, #86). Revise com a lente do código: cada promessa ("o sistema avisa", "o
  botão X") confere com o código, e o texto diz o que **não** alerta. Todo procedimento sensível (redefinir o 2FA, liberar acesso,
  devolver dinheiro) traz o passo "confirme quem está pedindo" por um canal já conhecido. Sem ele, o texto leva o dono ao golpe do
  "perdi o celular".
- **Inventário de dados vem do código, não da memória** (V-51, #89). "Apagado", "trancado" e "este fornecedor não recebe dado"
  exigem leitura do código. Ver `infinity-secure-change` §2.
- **Export ou relatório de titular** (V-53, #94): teste com o titular mais fraco, o visitante sem conta. Ele recebe só o que a tela dele
  já mostra. Ver `infinity-secure-change` §2.
- **Regex nova com quantificador (`+`, `*`) sobre grupo de alternativas que se sobrepõem** (`(a|a)+`) precisa de teste de entrada
  longa com tempo limite: numa linha maliciosa o tempo cresce exponencialmente (V-52, #90). Prefira classe de caracteres.
- **PRs que se cruzam** (V-46): confira as travas de UM contra os campos que o OUTRO deixa editar. Ver `infinity-coordination` §4.
- **Identificar pessoa por e-mail** (V-55, #99): `contains`, `LIKE`/`ILIKE` ou `mode: "insensitive"` sobre e-mail em export, conta, anonimização
  ou vínculo é achado, porque `_` e `%` são curingas e `a_b@` casa `axb@`. Exija igualdade exata sobre o e-mail normalizado e teste com
  `_`; procure o padrão em todo o `src`, não só no diff.
- **Tela de cliente que reaproveita service ou arquivo de admin** (V-56, #103): herda o nível de acesso do admin (CPF completo, notas
  internas, sem 2º fator). E toda tela que recebe um e-mail digitado responde igual para livre e ocupado. Ver `infinity-secure-change` §2.
- **Job e data de negócio** (V-57, #102): confira em que contêiner o job roda (volumes, permissões); sem alcançar o arquivo, ele
  recusa apagar a linha. `updated_at` nunca é data fiscal ou de retenção. Ver `infinity-secure-change` §2.
- **Imagem, script de produção, CDN e navegador** (V-58 a V-62): Dockerfile ou estágio sem prova; trava em shell que passa com entrada
  vazia ou com booleano concatenado; recurso do CDN que reescreve HTML; nome de classe ou atributo que bloqueador de anúncio esconde.
  Para o Dockerfile, a prova aceita é o **log do `scripts/ci/docker-image-smoke.sh`** em `docs/evidence/<item>/` (manual enquanto o CI não
  tiver Docker); "o CI passou" não prova, porque o CI não sobe o estágio `tools`. Ver `infinity-secure-change` §3.1.
- **Teste que estoura o prazo sob carga** (V-54, #94/#96/#106): confirme que é carga (repetição com a fila calma passa), que o ajuste
  é `test.slow()` só no teste pesado, com justificativa, e que a asserção de segurança continua inteira. Falha com o PC calmo não é lentidão.

## 5. Classificação dos achados

| Classe | Significado |
|---|---|
| **BUG CONFIRMADO** | comportamento errado demonstrável por leitura do código, teste existente, log de CI ou reprodução feita por Claude (nunca por execução com escrita no checkout — `AGENTS.md` §2.1) |
| **RISCO PLAUSÍVEL** | cenário crível ainda não demonstrado; dizer o que falta para confirmar |
| **LIMITAÇÃO** | comportamento aceito e conhecido, com fronteira clara |
| **DÍVIDA TÉCNICA** | funciona, mas encarece ou fragiliza mudanças futuras |
| **DEPENDÊNCIA DE HOMOLOGAÇÃO** | só pode ser provado com provedor real/sandbox (ex.: R-06 Mercado Pago, SEFAZ) |
| **DOCUMENTAÇÃO DESATUALIZADA** | doc/status não corresponde ao código ou à evidência |

Para cada achado relevante:

- **severidade** (crítica / alta / média / baixa);
- **arquivo**;
- **linha ou trecho**;
- **causa**;
- **cenário** (entrada/estado → passo a passo);
- **consequência** (dinheiro, estoque, dado, segurança, UX);
- **superfície impactada**;
- **cobertura de testes** (existe teste? falharia hoje?).

## 6. Decisão

Exatamente uma:

- **APROVADO PARA AVANÇAR** — nenhum achado bloqueante; riscos residuais irrelevantes.
- **APROVADO COM RISCO RESIDUAL DOCUMENTADO** — pode avançar, desde que os riscos listados estejam registrados
  (`docs/06-riscos-e-bugs/RISK_REGISTER.md` ou HANDOFF) com dono e condição de fechamento.
- **CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR** — há bug confirmado ou risco plausível grave no escopo do PR.
- **BLOCKER DE PRODUÇÃO** — pode ir para `main`, mas impede lançamento real até ser resolvido (ex.: trava
  `FISCAL` sem a declaração da nota emitida à mão, homologação do provedor).

A decisão é recomendação técnica. **Merge continua sendo decisão humana.**

Se a decisão exigir mudança, siga para a skill `infinity-claude-handoff`.

## 7. Status documental

Não aceite estados falsos. Distinga:

| Estado | Evidência mínima |
|---|---|
| IMPLEMENTADO | código no branch |
| VALIDADO LOCALMENTE | comandos e resultados locais citados |
| CI PENDENTE | push feito, CI ainda sem resultado no SHA |
| VALIDADO EM CI | CI verde no SHA exato |
| RESOLVIDO | validado em CI **e** mergeado, com o critério de fechamento do risco atendido (inclusive homologação, se exigida) |

Nunca aceite RESOLVIDO sem evidência adequada.

## 8. Formato do relatório

1. Identificação (base, HEAD, SHA revisado, PR, CI).
2. Intenção × o que o diff faz.
3. Superfícies diretas e indiretas.
4. Achados (classificados, ordenados por severidade).
5. Coisas verificadas e corretas (curto — evita retrabalho).
6. Riscos residuais.
7. Decisão.
8. Próximo passo (handoff para Claude, ou nada).
