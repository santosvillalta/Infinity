## O que muda e por quê
<!-- Em português simples. Um parágrafo. Cite o risco (R-xx) ou o bug (B-xx) que isto trata. -->

## Tipo
- [ ] Só documentação ou skills (sem código)
- [ ] Código sem tela
- [ ] Tela ou e-mail (precisa de captura no computador e no celular e do "sim" do dono)
- [ ] Migration (timestamp posterior à última da `main` e de todo PR aberto; script de rollback em `docs/rollback/`)

## Dinheiro, pedido, estoque, acesso ou dado pessoal?
Se **sim** em qualquer item, o `CLAUDE.md` exige tudo abaixo **antes** do merge:
- [ ] Teste que falha antes da correção e passa depois (prova em `docs/evidence/`)
- [ ] Cenários de falha cobertos: resposta perdida, duplicidade, clique duplo, concorrência, atraso, provedor fora, acesso de outra pessoa
- [ ] Análise de impacto e plano de rollback escritos no repositório antes do código
- [ ] Skill `infinity-secure-change` percorrida pelo autor
- [ ] Revisão independente (outra sessão, nunca o autor): `infinity-reviewer`; com dinheiro, pedido, estoque ou webhook, também `infinity-financial-review`; com acesso, dados pessoais ou segredos, também `infinity-security-review`

## Registro de riscos
- [ ] Número de R-xx/B-xx novo só com reserva da coordenação (`docs/06-riscos-e-bugs/RESERVAS.md`); este PR **não** edita `RESERVAS.md`
- [ ] `RISK_REGISTER.md`: só a linha do risco mudou; `pnpm risk:summary` passa

## Antes do merge
- [ ] CI verde no SHA exato do merge (`ci / verify`)
- [ ] Nenhum segredo, e-mail, telefone ou caminho local do PC no diff
- [ ] Os documentos vivos que ficam velhos com esta mudança foram atualizados (`docs/README.md` se houver documento novo; `CURRENT_STATE.md`)
- [ ] Merge é da coordenação, nunca do autor; os PRs da Infinity AI (#15, #17, #19, #23) não são tocados
