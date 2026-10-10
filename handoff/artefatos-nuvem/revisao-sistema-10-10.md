# Revisão do sistema inteiro — `main` `a401ea6` (10/10/2026)

Três revisores independentes, em paralelo, cada um com testes temporários próprios (nada foi enviado ao repositório).
Base: `main` `a401ea6`, CI verde (run 136).

| Área | Veredito |
|---|---|
| Pagamento ponta a ponta | **APROVADO COM RISCO RESIDUAL DOCUMENTADO** — condição: registrar os achados no RISK_REGISTER |
| Acesso e dados pessoais | **BLOQUEIO DE PRODUÇÃO** (a `main` pode ficar; o lançamento espera A1 e A2) |
| Prontidão e produção | **BLOQUEIO DE PRODUÇÃO** ("não pronto para produção" está certo, mas incompleto) |

Confirmado correto pelos revisores: nenhum caminho marca pedido como pago sem consulta da cobrança por id; resultado
desconhecido nunca vira "falhou"; nenhum dinheiro liberado sem prova; nenhum caminho de cobrança paralelo; R-71, SEC-01/01B,
R-72, R-33/R-57 e R-73 corretos no código; as 37 migrations aplicam em banco novo e os 22 rollbacks em cadeia devolvem o
schema idêntico; o painel inteiro passa por `runAdminAction`/`currentUser`.

## Achados novos — o que importa antes do lançamento

### Prontidão e produção
| # | Sev. | Achado | Correção | Precisa de decisão? |
|---|---|---|---|---|
| P1 | **ALTA** | A verificação de prontidão (`pnpm ops:readiness`, o "portão de go-live") pode dizer **PRONTO** sem fiscal (R-39), backup (R-04) e alertas (R-23) — não há checagem para eles | checagem `FISCAL` sempre BLOQUEADA até o Stage 27; backup e alertas como gates declarados por data (como `MP_HOMOLOGATED_AT`) | não |
| P2 | MÉDIA | Com `APP_ENV`/`NODE_ENV` errados (ex.: `staging-demo`, ou `NODE_ENV=development` do `.env.example`), a prontidão e o worker rodam como "não produção"; o **Checkout Pro aceita `homologation` num servidor de produção** (venda real sem os contratos K1/K6 provados); scripts de demonstração que mexem em preço/estoque só são barrados por `NODE_ENV` | prontidão bloqueia identidade de runtime errada; Checkout Pro recusa `homologation` em produção; scripts exigem banco `_test` | não |
| P3 | MÉDIA | O app sobe em produção com **segredo público** (`AUTH_SECRET` de exemplo do repositório; `APP_ENCRYPTION_KEY="x"`) → sessões e permissões assinadas forjáveis | na subida (mesmo gancho do R-52), recusar segredo curto ou conhecido e chave que não tenha 32 bytes | não |
| P4 | MÉDIA | Religar a cobrança direta é só **aviso** na prontidão (volta o R-42) | BLOQUEADO em produção | não |
| P5–P9 | BAIXA | CSP fixada no build sem o S3; backup não roda na topologia de produção (sem `pg_dump`); ordem de subida no compose; trava do worker pode soltar com MP lento; CI sem `docker build`/links/deriva; **`banco.md` manda corrigir deriva com `db:migrate:dev`, que derrubaria a busca (`search_vector`) e índices** | ver relatório | não |

### Acesso e dados pessoais
| # | Sev. | Achado | Correção | Precisa de decisão? |
|---|---|---|---|---|
| A1 | MÉDIA | **Checkout sem login com o e-mail de uma conta confirmada altera a conta dela**: troca nome e telefone, salva o endereço de quem comprou como padrão, o pedido aparece em "Minha conta" da vítima e ela consegue pagar (a mercadoria iria para o endereço do outro). Variante acidental: e-mail digitado errado expõe o endereço de quem errou | checkout sem login nunca altera dados de um cliente existente (os dados ficam só no pedido) | **sim** — como mostrar, na conta, um pedido feito sem login |
| A2 | MÉDIA | **Sem teto acumulado de tentativas de código por e-mail**: cada login emite código novo; em 15 min, 31 códigos e 150 palpites. Em dias, alguém assume a conta (≈35% em 30 dias num e-mail sem cadastro) e passa a ver o histórico | teto durável de tentativas erradas por e-mail e finalidade em 24 h; não emitir código novo se houver um recente; teto diário de e-mails | **sim** — o teto pode travar temporariamente o dono legítimo |
| A3 | BAIXA | Enumeração por tempo de resposta (consulta de pedido, "esqueci a senha", cadastro) — o orçamento já foi corrigido assim | responder antes e emitir em segundo plano | não |
| A4 | BAIXA | "Sair" não apaga as permissões de pedido (computador compartilhado vê o pedido por até 90 dias) | logout apaga; checkout logado não emite a permissão | não |

### Pagamento
| # | Sev. | Achado | Correção | Precisa de decisão? |
|---|---|---|---|---|
| G1 | MÉDIA | **A página convida a pagar de novo com uma cobrança já em andamento** (Pix pendente, cartão em análise, valor retido): mostra "Continuar no Mercado Pago… é o mesmo pagamento, não gera outro" → cobrança em dobro possível; estorno só no painel do MP | não entregar o link enquanto houver cobrança pendente/aprovada/retida; texto "se já pagou, não pague de novo" + "Verificar agora" (mudança de texto: aprovação visual sua) | só a visual |
| G2 | BAIXA | Corrida entre cancelar o pedido e abrir o Checkout Pro → link pagável em pedido cancelado | reler as sessões sob a trava do pedido | não |
| G3 | MÉDIA (operação) | **Sessão vencida (cliente demorou > 30 min) ou desconhecida deixa o pedido sem saída**: não há link novo nem registro de pagamento manual — a documentação manda "registrar no pedido", o que não existe; sessão desconhecida impede cancelar o pedido para sempre | documentar o procedimento real (cancelar e refazer); decidir uma ação humana com prova | **sim** — se haverá ação humana (ex.: "conferir pagamento pelo número no MP") |
| G4 | BAIXA | Notificação do MP consumida (200) quando o gateway está indisponível → o MP não reenvia | responder 500 sem marcar processada | não |
| G5 | BAIXA (latente) | Kit em pedido de orçamento reserva o kit, não os componentes (hoje não ocorre: kits sem composição) | mesma expansão do checkout | não |

Documentação com status errado (vai no PR de registro): `CHECKOUT_PRO.md` manda estornar pelo painel do pedido (o servidor
recusa); R-06 fala em cartão desligado e boleto; R-40 só vale para a cobrança direta; R-37 diverge entre RISK_REGISTER e
CURRENT_STATE; LAUNCH_READINESS (contagens, "7 jobs"); PROJECT_CONTEXT (36 verificações, APP_ENV isentos); R-54/R-55/R-16.

## Proposta de ordem
1. **Agora (sem decisão):** PR de documentação registrando todos os achados (R-83 em diante) e corrigindo os status errados
   — inclusive o aviso perigoso do `banco.md`.
2. **Bloqueios de produção, código (sem decisão):** P1 (fiscal/backup/alertas na prontidão), P3 (segredos na subida), P2
   (Checkout Pro recusa `homologation` em produção; scripts exigem `_test`), P4.
3. **Com decisão sua:** A1, A2, G3; G1 com aprovação visual.
4. **Baixos:** G2, G4, A3, A4, G5, P5–P9.
Tudo que toca acesso, dados pessoais, checkout ou pagamento segue o rito do `CLAUDE.md` (análise e rollback antes, teste que
falha antes, revisão independente).
