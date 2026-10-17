# Evidência — alertas de segurança por e-mail ao dono (R-23, 15–16/10/2026)

Doc: [`ALERTAS_SEGURANCA_EMAIL.md`](../../05-seguranca/ALERTAS_SEGURANCA_EMAIL.md).

| Arquivo | O que prova |
|---|---|
| `before.log` | ANTES da implementação (1ª rodada): as três suítes (regras, e-mail, banco) não carregam — os módulos não existem. |
| `before-round2.log` | ANTES da 2ª rodada (campo próprio `notifications.alerts_email` e eventos `auth.mfa.*` do 2FA): regras (2 falhas), e-mail (3), painel de impacto (1), banco da varredura (3: destino próprio, troca avisa novo+anterior, 2FA) e o serviço do campo (não carrega). |
| `after-unit.log` | DEPOIS: regras 18, e-mail 16, layout 33, catálogo 22, um-layout-só 3, painel de impacto 38 — arquivo a arquivo. |
| `after-db.log` | DEPOIS: banco — alertas 18, campo da tela Empresa 5, prontidão (`production-blockers` 13), atendimento (`stage26` 24 + `stage26a` 10), pedidos 13; `ops.test.ts` 15/17 (as 2 falhas são do AMBIENTE Windows local, anteriores ao PR: comando `zip` ausente e a guarda de scripts por CRLF; passam no CI Linux; o teste "jobs cadastrados", que inclui `security-alerts`, passa). |

## Revisão independente de 17/10/2026 (sobre `3409a86`)
| Arquivo | O que prova |
|---|---|
| `before-revisao-17-10.log` | ANTES: os testes novos falham no código atual — regras (5: store.name, ações novas do dinheiro e do 2FA, 2 erros do código do 2FA, "salvar sem mudar"), e-mail (7: máscara igual × valor diferente, nome da loja, domínio digitado, nome com quebra de linha e direção de texto, "ou mais", textos novos do 2FA, ordem da instrução), banco (7: o destino efetivo anterior, a limpeza do destino, o e-mail de avisos esvaziado, a falha definitiva que gasta a janela, a enxurrada que esconde a troca de papéis, nome da loja, 2FA e usuário desativado) e a tela/prontidão (2: esvaziar o único destino, prontidão BLOQUEADA em produção). |
| `after-revisao-17-10.log` | DEPOIS: regras 22, e-mail 24, banco da varredura 27, tela Empresa 7, painel de impacto 39, prontidão (`production-blockers` 15, `ops` 15/17 — as 2 falhas são do Windows), lembrete e vizinhas. `typecheck` e `eslint` limpos. |

## O que os testes garantem
- **Regras:** limiares exatos (4 falhas não alertam, 5 sim; estorno de R$ 999,99 não, R$ 1.000,00 sim; 2 estornos em 60 min não, 3 sim), janela de 15 min, agrupamento (5.000 falhas → UM grupo), janela por tipo, histórico de mais de 2 h não dispara, valor/ação estranha nunca derruba.
- **E-mail:** máscaras (IP `203.0.113.*`, conta `d***@…`, WhatsApp `(11) 9****-2222`, endereço 8 letras), nada de senha/hash/token/código/segredo/user-agent/IP completo/e-mail de cliente, tudo escapado, link só do próprio site, nunca lança.
- **Banco (serviços reais, remetente falso):** uma vez só (varredura repetida e três varreduras ao mesmo tempo → 1 aviso), sem destino nada sai, destino próprio × queda para o e-mail de avisos de venda, troca do destino → vai ao NOVO e ao ANTERIOR, enxurrada (400 → 1 e-mail com a contagem; o que vier na janela espera), provedor fora → `failed` + reenvio, a varredura **não escreve** em auditoria/usuários/pedidos/configurações, campos proibidos plantados na auditoria nunca chegam ao e-mail, linha de auditoria com lixo não derruba.
- **Campo da tela Empresa:** só `settings.write`; e-mail simples (recusa `?bcc=`, vírgula, espaço, grande); vazio permitido; cria a chave se faltar; audita; repetir não grava.
- **Painel de impacto:** a action nova está registrada, com texto e risco.

## Também rodado
- `typecheck` e `eslint` limpos. Fluxo real na tela (servidor local, conta de TESTE, banco de teste próprio): salvar → "Salvo", o selo vira "Ligado", a auditoria `setting.updated` grava antes/depois, esvaziar volta, e-mail inválido é recusado com mensagem; sem erro no console nem no servidor.
- **Não rodado:** build de produção, E2E e CI completo (pedido da coordenação: PC sobrecarregado; o CI do PR roda).

## Junção com o #68 (16/10/2026, sobre `264a95f`)
| Arquivo | O que prova |
|---|---|
| `before-rebase-contatos.log` | ANTES: com WhatsApp e e-mail de Empresa configurados, o alerta (todos os 7 tipos) herdava o rodapé do layout novo e imprimia o número/e-mail — 2 testes novos falham (unitário e banco). |
| `after-rebase.log` | DEPOIS: alertas (e-mail 17, regras 18, banco 19, campo Empresa 5), painel de impacto 39, lembrete de pagamento 16, R-121 4, atendimento/"Falar com o cliente" 18, orçamento 8, bloqueios de produção 15; `ops.test.ts` 15/17 (2 falhas só do Windows). typecheck e eslint limpos. |

## Junção com a `main` `64a0c07` e M-7 (17/10/2026)
| Arquivo | O que prova |
|---|---|
| `before-m7-stepup.log` | ANTES: com o 2FA do #69 na `main`, o teste estático `admin-step-up.test.ts` (listas de chaves e de actions atualizadas) falha — `store.security_alerts` é chave `store.*` sem `stepUp` nem `stepUpExempt`. |
| `after-m7-stepup.log` | DEPOIS: `stepUp: true` + `await requireStepUp(u, fd, "store.security_alerts")` como primeira espera de `saveAlertsEmailAction` + `<StepUpField id="su-alertas">` na seção da tela Empresa: estático 12/12, impacto 39, link-style 13, alertas (regras 22, e-mail 24, banco 27, campo Empresa 7), portas laterais da reautenticação 7, `production-blockers` 15, `ops` 15/17 (2 falhas só do Windows). |

**E2E `admin-2fa` na tela Empresa (17/10/2026):** a tela Empresa passou a ter mais de um campo do código (Empresa, alertas #70 e, no #64, avisos de venda); o spec `admin-2fa.spec.ts` ("reautenticação: ação crítica (dados da Empresa)") passou a mirar o formulário dos dados da empresa (`form` que contém `#su-empresa`). Prova: `e2e-admin-2fa-seletor.log` (4/4, só este arquivo, servidor de desenvolvimento local; o CI roda a suíte completa).
