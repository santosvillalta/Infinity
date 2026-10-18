# Manual do dono sem "em breve" — conferência frase por frase (18/10/2026)

Só documentação. Base: `main` `afc7fb1`, branch `claude/manual-sem-em-breve`; na rodada 2 a `main` `e8c829f` (com o #64 e o #83) foi mesclada.
Arquivos tocados: `docs/07-lancamento/MANUAL_DO_DONO.md`, `docs/README.md` (a linha do Manual) e `docs/07-lancamento/PLANO_DE_EMERGENCIA.md` (alguns
trechos que ainda esperavam o "PR de alertas" ou mandavam derrubar as sessões antes de desativar). Nenhum código, schema, migration, RISK_REGISTER ou dado.

## Rodada 1 — trechos que diziam "em breve" (antes) e o que virou (depois)
| Onde estava | O que dizia | Agora |
|---|---|---|
| Abertura | "o que ainda não entrou fica marcado em breve"; "o menu está sendo reorganizado" | tabela "Onde fica cada coisa no painel" (os 8 grupos do menu) |
| Cap. 2, passo 4 | e-mail "Pedido enviado": "em breve vira está a caminho…" (#68) | o que o e-mail "Pedido N enviado: está a caminho" diz de verdade; regra de texto da transportadora/serviço/código (passo 3) |
| Cap. 8 (item "Dados da empresa") | contatos "em breve" no rodapé dos e-mails (#68) | quais e-mails levam e quais **não** levam o WhatsApp/e-mail da empresa (R-121) |
| Cap. 8 (item "Em breve") | 2FA no painel, sessão que expira, senha de novo, alertas por e-mail, plano de emergência | 8.1 a 8.6: entrar com código do celular (#69), ações que pedem o código, celular perdido, alertas (#70), emergência (#72) |
| Rodapé do Manual | "segurança e emergência (em breve, capítulo 8)" e "relatórios financeiros" como futuros | removidos; capítulo 11 (faturamento e lucro, #77); cap. 6 ganha "Falar com o cliente" na pós-venda (#79) |
| Novo, cap. 12 | — | aviso de venda por e-mail (#64) |

Já estavam no Manual e foram só conferidos: backup fora do PC (#81, cap. 10). Corrigido de passagem: o cap. 7 dizia "Bloqueado" onde a tela Status da loja mostra
"Falta configurar" (`config/labels.ts`).

Rodada 1: autorrevisão com Opus (agente independente, só leitura), ~135 frases; 22 achados (7 erros ou promessas fortes demais, 9 parciais, 6 de clareza), todos corrigidos.

## Rodada 2 — correção obrigatória da revisão independente do #86
Comentário do Revisor: https://github.com/santosvillalta/Infinity/pull/86#issuecomment-6246109190 (A-1 a A-4, N-5, médias e baixas). O #64 entrou na `main`, então o
capítulo 12 perdeu a marca "depende do PR #64" (abertura, índice, 8.5, README), e "avisos por e-mail para a loja" entrou na lista do 8.2.

| Achado do Revisor | Correção no Manual (conferida no código) |
|---|---|
| **A-1** estorno do Checkout Pro | cap. 3 e cap. 4 passo 6: achar o pagamento pela ref `INFS-…` ou pelo número da cobrança; botão **"Verificar no Mercado Pago"** (bloco "Pagamento pelo Mercado Pago"); linha "Estorno de R$ … feito no Mercado Pago"; cancelamento aprovado não conclui sozinho e **concluir antes libera a expedição**; o site **não manda e-mail de estorno** nesse caminho; antes de estornar de novo, ver os estornos no próprio Mercado Pago |
| **A-2** nenhum estorno gera alerta | cap. 3, 8.2 e 8.5: todo estorno é feito no painel do Mercado Pago e nenhum gera alerta; as 4 ações de dinheiro "hoje não aparecem"; proteger o login do Mercado Pago, avisos do próprio MP e conferência semanal |
| **A-3** "Redefinir 2 etapas" | 8.4: confirmar a identidade por um canal já conhecido antes (golpe do "perdi o celular"); a redefinição não troca a senha; na dúvida, gerar nova senha antes |
| **A-4** o que o alerta NÃO cobre | 8.5: preço, promoção, kit, faixas e tabela de frete, frete grátis, políticas, orçamento, "Falar com o cliente" e "Liberar códigos" não alertam; worker parado por mais de 2 h perde o que veio antes |
| **N-5** "pago sem estoque" | cap. 1, 9 e 12: aparece em **Pedidos** (aviso vermelho/filtro "exigem ação"), no topo do pedido e no **Status da loja**, não no Centro de atenção |
| Médias | tabela de papéis (a tela "Novo usuário" descreve dois papéis errado); lista dos textos do topo do pedido; "Trocar de celular" gasta 2 códigos e o QR vale 15 min; desativar antes (tirar o papel não encerra a sessão); aviso "esperado, mas confira"; efeito da troca de `APP_ENCRYPTION_KEY`; golpe pelo "Falar com o cliente"; ressalvas do cap. 11; sessões só da própria conta; nomes de botão verificados na tela |
| Baixas | e-mail "enviado" não é reenviado ao corrigir o código; "Em preparação" visível ao cliente; `restore-owner` pede o e-mail de novo; plano de emergência §2 (ordem desativar → derrubar) e §3.1a |

Limitação conhecida: nem todo nome de botão do Manual foi confrontado com o texto visível (o aviso no início diz que o nome em negrito é o da ação e o botão pode ser mais curto).

Segunda conferência com Opus (só o delta da rodada 2): ~93 frases, 82 OK, 11 achados (1 média-alta, 2 médias, 8 baixas), **todos corrigidos**:
P1 "a Infinity não vê o estorno" (vê depois, sem saber quem fez e sem alerta); P2 pedido não pago mostra "Aguardar pagamento" e "Criação não confirmada"; P3 "Despachar — prazo vencido"
só na Operação de hoje; P4 aviso vermelho × amarelo na lista de Pedidos e cobrança retida/disputa só no topo do pedido; P5 o estorno aparece na parte "Pagamento" do pedido;
P6 pedido que não pode ser cancelado fica parado; P7 estorno do Mercado Pago não aparece nem no `ops:security-audit`; P8 o aviso de aparelho novo também traz o IP; P9 "abriu a conversa",
não "o aviso"; P10 plano §3.1a alinhado; P11 Atendimento pode "Alocar estoque agora".

## Provas rodadas
- Âncoras internas do Manual: todas batem com um título.
- `check-links` da documentação: OK.
- Sonda `link-style` (`src/components/__tests__/link-style.test.ts`): 13 de 13.
- `tsc --noEmit`: limpo (nenhum código mudou).
- Busca de caminho local do PC em `docs/evidence` e nos arquivos tocados: nenhum (a rodada 2 achou um no log `docs/evidence/aviso-venda/after-n1-stepup.log`, vindo do #64, e trocou só o texto do caminho por um marcador).
- Nenhum "em breve", "quando ficar pronto", placeholder ou "depende do PR" restante no Manual.

## Fora do escopo (para a coordenação)
- A tela **Usuários** mostra "2 etapas pendente (obrigatória)" só para administrador; para financeiro, estoque e atendimento sem 2FA mostra "Sem 2 etapas" em tom neutro,
  embora o 2FA seja obrigatório para os quatro papéis. O Manual (8.1) está certo; é a tela que pode confundir.
- A tela **Novo usuário** descreve o Financeiro como "(leitura)" e o Atendimento com "estornos" (`ROLE_LABELS`, `src/modules/users/users.service.ts`): o contrário do que `config/roles.ts` permite.
- `docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md` diz que a prontidão cobra o worker (não cobra) e o plano de emergência diz que o alerta "nunca traz link de login" (traz um botão para o painel).
- A tela do pedido (Checkout Pro) não avisa que o site não manda e-mail de estorno.
- Rollback: reverter o commit (só texto).

## Rodada 3 — 4 médias e baixas da conferência do delta do #86 (PR `claude/manual-medias`, a partir da `main` `ab48b28`)
Comentário do Revisor: https://github.com/santosvillalta/Infinity/pull/86#issuecomment-6248754633. Só texto; o capítulo 7 não foi tocado (o #88 mexe nele).

| Achado | Correção no Manual (conferida no código) |
|---|---|
| **M-1** cobrança retida e disputa "só" no topo e no e-mail | também aparecem no **Status da loja**, item "Checkout Pro sem pendências" (`checkoutProPendingCheck` em `readiness.ts`: criação não confirmada, cobrança retida e em disputa, inclusive retida sem pedido) |
| **M-2** e-mail "dinheiro em dúvida" | chega como "Alerta de segurança: atenção no dinheiro (pagamento ou webhook)", traz só contagens por tipo (não diz qual pedido) e o botão "Abrir o Centro de atenção" leva a uma tela que não mostra pagamento (`alert-email.ts`): abrir Status da loja e Pedidos |
| **M-3** aviso amarelo de Pedidos | não acende no Checkout Pro (conta `payments.creation_status` e o ledger de estorno da Infinity, não a sessão do Checkout Pro) |
| **M-4** linha "Estorno de R$ … feito no Mercado Pago" | olhar a situação **concluído**; em processamento, recusado ou cancelado o dinheiro ainda não voltou (`observed-refunds.tsx`) |
| Baixas | cancelar pedido não pago: a recusa é pela "Criação não confirmada" (a reserva vence no prazo normal); Atendimento decide o Pós-venda, inclusive "Marcar cancelamento como concluído" (libera a expedição); 8.6: tirar o papel de administrador antes de reativar; bloqueio a cada 5 erros (15, 30, 60 min) e "Trocar de celular" gasta 2 códigos; aparelho desconhecido na própria conta: também "Trocar de celular" |

Provas: âncoras, `check-links`, `link-style` 13/13 e `tsc --noEmit` limpos; nenhum caminho local do PC nos arquivos do PR (varredura feita antes do push).
