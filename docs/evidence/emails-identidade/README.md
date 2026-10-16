# Evidência — e-mails com a identidade da Infinity (15/10/2026)

Doc: [`EMAILS_IDENTIDADE_VISUAL.md`](../../03-funcionalidades/EMAILS_IDENTIDADE_VISUAL.md).

| Arquivo | O que prova |
|---|---|
| `before.log` | ANTES do código do layout: `email-layout.test.ts` e `email-brand-catalog.test.ts` não carregam (o layout não existe); `templates.test.ts` falha por comportamento (marca/escuro/600 px não existem na API antiga; o botão de endereço de fora ainda sai); `fiscal-notice.test.ts` passa (ajustado só ao HTML novo). |
| `before-timing.log` | ANTES da correção do envio do código: achado da rodada de banco — o envio do código de acesso/segurança (`void …` em `customer-auth.service`) esperava a leitura de Empresa antes de chamar o remetente; os testes que leem o código logo após a emissão falhavam (`quote-admin-flow` 5, `r104` 1; antes, intermitente: `sec01-quote-access` 3, `quote-email-lookup` 1). O teste novo "chama o remetente na mesma volta" falha em 8 casos. |
| `after-unit.log` | DEPOIS (último ajuste do layout, com a `main` `2f7b49b` incorporada): suítes unitárias afetadas, arquivo a arquivo — layout 26, catálogo 22, templates 4, nota fiscal 4, aviso de orçamento 11, caixa de saída 3. |
| `after-db.log` | DEPOIS (código `e282a1b`): 26 suítes de banco que enviam e-mail ou leem o código do e-mail (banco de teste próprio, um arquivo por vez, `--testTimeout=30000 --hookTimeout=60000`), todas verdes — inclui as 4 que falharam antes da correção. |

## O que o catálogo garante (para cada um dos 27 e-mails da pasta de capturas)
- layout da marca (faixa RGB, nome da loja em texto, escuro, ~600 px), versão texto sem tag nem entidade;
- as frases de antes continuam (assunto e corpo): nada do que o e-mail diz mudou;
- nenhum link fora do site (exceto WhatsApp/e-mail de Empresa, validados), tudo escapado, sem "undefined";
- código de acesso em destaque e FORA do assunto (os testes E2E leem o código do texto com `\b(\d{6})\b`: segue funcionando);
- código de acesso e e-mails de segurança: remetente chamado na mesma volta, sem ler configurações, sem contatos no rodapé.

## Também rodado
- `pnpm typecheck` e `eslint` sem erro nos arquivos tocados; `next build` compilou e validou tipos (o `EPERM` de symlink no
  passo de "standalone" é esperado no Windows).
- Capturas (computador/celular, claro/escuro, 27 e-mails) em `coordenacao\capturas\emails\` — fora do repositório, com `LEIA-ME.md`.
- Depois do último ajuste (alt vazio, quebra de endereço, `extra` do #64) e da incorporação da `main`: `r117-refund-emails` (4) e `orders` (13) de banco, unitários e `typecheck`/`eslint` de novo; a rodada de banco completa (`after-db.log`) é do código anterior ao ajuste, que só mexe no visual do layout.
- **Não rodado localmente:** a suíte E2E (Playwright) e o CI completo — o CI do PR é quem roda.

Refazer as capturas: subir o servidor com `EMAIL_TRANSPORT=outbox`, `pnpm tsx scripts/dev/email-previews.ts <indice.json>` e
`node scripts/dev/email-screenshots.mjs <indice.json> <url> <pasta>`.
