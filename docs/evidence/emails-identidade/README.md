# Evidência — e-mails com a identidade da Infinity (15–16/10/2026)

Doc: [`EMAILS_IDENTIDADE_VISUAL.md`](../../03-funcionalidades/EMAILS_IDENTIDADE_VISUAL.md).

| Arquivo | O que prova |
|---|---|
| `before.log` | ANTES do código do layout: `email-layout.test.ts` e `email-brand-catalog.test.ts` não carregam (o layout não existe); `templates.test.ts` falha por comportamento (marca/escuro/600 px não existem na API antiga; o botão de endereço de fora ainda sai); `fiscal-notice.test.ts` passa (ajustado só ao HTML novo). |
| `before-timing.log` | ANTES da correção do envio do código: o envio do código de acesso/segurança (`void …` em `customer-auth.service`) esperava a leitura de Empresa antes de chamar o remetente; os testes que leem o código logo após a emissão falhavam (`quote-admin-flow` 5, `r104` 1; antes, intermitente: `sec01-quote-access` 3, `quote-email-lookup` 1). O teste novo "chama o remetente na mesma volta" falha em 8 casos. |
| `before-review.log` | ANTES das correções da **revisão independente** (SHA `2a2eecd`): 8 falhas em `email-layout.test.ts` (o `extra` de HTML cru ainda passa link externo/pixel; `wa.me` de outro número vira link; endereço com `\` e e-mail com `?` passam; botão descartado sem aviso; foto de origem S3 e "R$ x cada" não existem), 1 em `email-brand-catalog.test.ts` ("senha alterada" sem canal de ajuda) e 1 em `admin-action-impact.test.ts` (painel de impacto de "Dados da empresa" não cita os e-mails). `email-single-layout.test.ts` passa já antes: é a trava do futuro. |
| `before-merge-61.log` | ANTES da migração do lembrete (#61) e da retirada dos contatos de Empresa dos e-mails de estorno (decisão do dono, 16/10; R-121), com a `main` (#61) mergeada: o catálogo falha em `order_refunded` (rodapé com WhatsApp/e-mail), o lembrete ainda é HTML crua (sem faixa RGB, sem botão), `r121-refund-emails-contacts` falha em 2 de 3 e `payment-reminder` (banco) em 1 de 16. |
| `before-textos.log` | ANTES dos textos explicativos (pedido do dono, 16/10): `email-texts.test.ts` — frases-chave por e-mail e travas de que nada é inventado (números do config, links só do site, sem telefone no corpo, sem pedir senha/código) — 16 de 16 falham contra o código do #68 com a `main` (#62) mergeada. |
| `before-n1-n8.log` | ANTES da correção da conferência do delta `cf054e2` (N-1 e N-8): `store.company` sem `risk` (a tela compacta da Empresa não mostrava o aviso), "Pedido N cancelado" ainda com contatos (unitário e banco). |
| `after-unit.log` | DEPOIS dos textos explicativos + merge da `main` (#62): 11 suítes unitárias, arquivo a arquivo — **textos 16** (novo), layout 33, catálogo 23, um-layout-só 3, templates 4, "Falar com o cliente" 8, nota fiscal 4, aviso de orçamento 11, caixa de saída 3, lembrete 15, painel de impacto 38. |
| `after-db.log` | DEPOIS: 23 suítes de banco que enviam e-mail ou leem o código do e-mail (banco de teste próprio, um arquivo por vez, `--testTimeout=30000 --hookTimeout=60000`), todas verdes — inclui as do #62 (`staff-conversation*`, depois do `prisma migrate deploy` da migration dele no banco de teste), `orders`, `payment-reminder`, `r121-refund-emails-contacts` e as que leem o código logo após a emissão. |
| `before-revisao-17-10.log` | ANTES das correções da revisão independente de 17/10 (M-1, M-2, M-3 sobre `264a95f`): isca de golpe na transportadora/serviço/código vai no e-mail 03 e é aceita no cadastro; o 05 promete "outros e-mails sobre o estorno" (e a devolução resolvida, "outro aviso"); 05, 06 e reembolso levam à página de Atendimento (que mostra o WhatsApp de Empresa). `carrier-text` não carrega (não existe). |
| `after-revisao-17-10.log` | DEPOIS: `carrier-text` 45, `email-texts` 17, layout 33, um-layout-só 3, catálogo 23, templates 4, R-121 (banco, com o envio real) 4, pedidos (banco, com o cadastro da Expedição) 14. `typecheck` e `eslint` limpos. |

## O que o catálogo garante (para cada um dos 29 e-mails da pasta de capturas)
- layout da marca (faixa RGB, nome da loja em texto, escuro, ~600 px), versão texto sem tag nem entidade;
- as frases de antes continuam (assunto e corpo): nada do que o e-mail diz mudou — **exceto** a linha "Atendimento: <link do site>" que o
  e-mail "senha alterada" ganhou na revisão (B-5, precisa do "sim" do dono);
- nenhum link fora do site (exceto o WhatsApp DA LOJA e o e-mail de Empresa, validados), tudo escapado, sem "undefined";
- código de acesso em destaque e FORA do assunto (os testes E2E leem o código do texto com `\b(\d{6})\b`: segue funcionando);
- código de acesso e e-mails de segurança: remetente chamado na mesma volta, sem ler configurações, sem contatos no rodapé.
- **estorno sem contatos de Empresa (R-121, decisão do dono 16/10):** "Pedido N estornado", "reembolso iniciado" e "reembolso concluído" saem só com a marca;
  o pagamento aprovado do mesmo pedido continua levando os contatos (teste de banco `r121-refund-emails-contacts`).
- **lembrete de pagamento (#61) no layout:** mesmo assunto e mesmas frases na mesma ordem; o endereço vira o botão "Pagar pedido".

## Também rodado
- `pnpm typecheck` e `eslint` sem erro nos arquivos tocados; `next build` compilou e validou tipos na rodada anterior (o `EPERM` de
  symlink do "standalone" é esperado no Windows). **Não rodado nesta rodada** (PC sobrecarregado, pedido da coordenação): build e E2E.
- Capturas (computador/celular, claro/escuro, 27 e-mails) em `coordenacao\capturas\emails\` — fora do repositório, com `LEIA-ME.md`;
  nesta rodada só o `13-senha-alterada` mudou de aparência (texto comparado).
- **Não rodado localmente:** a suíte E2E (Playwright) e o CI completo — o CI do PR é quem roda. Falhas locais conhecidas do ambiente Windows
  em `ops.test.ts` (`zip` ausente; guarda dos scripts por CRLF) são anteriores e não vêm deste PR.

Refazer as capturas: subir o servidor com `EMAIL_TRANSPORT=outbox`, `pnpm tsx scripts/dev/email-previews.ts <indice.json>` e
`node scripts/dev/email-screenshots.mjs <indice.json> <url> <pasta>`.
