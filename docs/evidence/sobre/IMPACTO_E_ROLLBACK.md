# "Sobre a empresa" editável em Painel → Políticas (Arquiteto 15, 30/10/2026)

**Pedido do dono:** a página `/institucional/sobre` mostrava só um aviso fixo; o texto fica em Painel → Políticas, como os Termos.

## O que muda
- `POLICY_FIELDS` ganha `policies.about_html` (slug `sobre`, rótulo "Sobre a empresa"): mesma tela, mesmo editor, mesmas regras de `updatePolicy`
  (texto simples, `[PREENCHER…]` recusado, limite, publicação com confirmação `store.policy`, auditoria).
- `/institucional/sobre`: com texto publicado, mostra o texto (parágrafos simples, React escapa tudo); sem texto, o aviso de hoje.
- `seo.service`: `sobre` passa a ter `settingKey` — indexável e no sitemap SÓ com texto real publicado (placeholder/vazio = `noindex`).
- Seed: linha pendente para instalações novas. **Produção NÃO tem a linha:** a primeira publicação cria (igual aos Termos), sem migration.
- **Não entra** na prontidão "Políticas publicadas" (não é política legal; a loja já está no ar): nada passa a ficar bloqueado.

## Impacto e lado seguro
- Não toca checkout, pagamento, estoque, pedido, acesso ou dados pessoais. Conteúdo público editável só por quem já edita políticas (permissão `settings.write` + confirmação).
- Sem texto, nada muda para o cliente e a página continua fora do Google. O rascunho do dono tem um campo `[PREENCHER…]`: o sistema recusa publicar enquanto ele existir.
- Nenhum dado real é gravado por este PR: o texto só vai ao ar quando o dono publicar pelo painel.

## Rollback
Reverter o commit. Se o dono já tiver publicado, a linha `policies.about_html` fica no banco sem uso (inofensiva); a página volta ao aviso fixo.

## Testes
`tests/db/sobre-politica.test.ts` (campo aparece pendente, recusa `[PREENCHER…]`, 1ª publicação cria a linha e audita, apagar volta a pendente),
`seo.service.test.ts` (indexação/sitemap só com texto), `l5-institucionais.test.ts` (texto publicado vence o aviso).
