# R-149 — cupom: limite de tentativas e resposta que não revela o cupom (+ B-1 e B-2 da 2ª passada)

Achados da 2ª passada da revisão final (main `d821d32`, `coordenacao/revisao-final-fable-2.md`: M-1, B-1, B-2). Número
reservado pela coordenação: R-149. Escrito ANTES de implementar (CLAUDE.md, item 3).

## 1. O que está errado

| Item | Onde | Entrada | Efeito |
|---|---|---|---|
| **R-149** (MÉDIA) — cupom adivinhável e resposta que diz se ele existe | `carrinho/actions.ts` → `Cart.applyCoupon` → `validateCoupon` (`coupons.service.ts`) | robô manda a action com um dicionário (BEMVINDO10, FRETEGRATIS…) sem limite (só o freio geral do nginx, ~70 mil/h por IP) | acha cupons não divulgados (desconto real) e, pela diferença entre "inválido" e "expirado/esgotado", sabe quais códigos existem |
| **B-1** — frete grátis do cupom não vale e ninguém é avisado | `checkout.service.ts` (`couponShipping`, `placeOrder`) | cupom de frete grátis + entrega "a combinar" | a revisão mostra "a combinar", o pedido nasce sem o cupom, sem rastro para a equipe |
| **B-2** — `pnpm ops:backup` (dump sem cifra) disponível no servidor | `scripts/ops/backup.sh`, `package.json` | alguém roda no servidor | dump legível com dados de clientes no disco |

## 2. O que muda (decisões)

**R-149 — limite de tentativas.** `applyCoupon` passa por dois limitadores (`createRateLimiter`, em memória como os demais —
R-13/R-51), a cada 15 minutos, ANTES de ler o cupom no banco. Toda tentativa conta (quem compra aplica 1 ou 2 vezes). No teto:
"Muitas tentativas de cupom. Aguarde alguns minutos e tente de novo." — a mesma frase, exista o cupom ou não.
- **A barreira contra robô é o IP confiável**: 30 tentativas (`trustedRequestIp`, só de origem confiável — R-33; produção não sobe
  sem política). IPv6 conta pela **faixa /64** (uma casa tem a /64 inteira; trocar de endereço não zera o limite). Conferido
  PRIMEIRO: no teto, nada mais é gravado (autorrevisão, M-1 — antes, cada cookie novo criava um balde e a memória crescia).
- **Por carrinho** (10): só para token no formato que a loja emite (UUID); cookie forjado é recusado sem criar balde. Não segura
  robô (cookie novo a cada tentativa) — protege a própria conta de quem compra.
- Resíduos aceitos: (a) oráculo por **tempo de resposta** — cupom com `maxUses` faz uma contagem a mais que um código inexistente;
  medir exige muitas amostras, e o limite por IP corta; (b) **IP compartilhado** (CGNAT): vizinhos de IP somam no mesmo limite e
  podem travar o cupom por 15 min (a compra continua possível); (c) limite por instância (R-13/R-51).

**R-149 — uma frase só quando o cupom não serve a ninguém.** Código inexistente, desativado, ainda não começou, vencido ou
esgotado → **"Cupom inválido ou indisponível."** (antes: "inválido", "ainda não está ativo", "expirado", "esgotado" — o robô
separava "não existe" de "existe mas acabou"). Ficam as explicações que só aparecem para um cupom que **vale** e que ajudam quem
compra de verdade: "válido a partir de R$ X", "só para clientes com conta" e "você já usou este cupom" (este só para quem está na
conta e já o usou). Elas revelam que o código existe — mas um código que vale já se revela ao ser aplicado (é o objetivo do
cupom); o que não pode é revelar o que não serve mais, e isso acabou. Com o limite, o dicionário fica em ~30 tentativas
a cada 15 min por IP (IPv6: por /64).

**B-1 — avisar e registrar.** Cupom de frete grátis + entrega **a combinar**: a revisão mostra "O frete grátis do cupom vale só
para entregas com frete calculado no site. Nesta entrega, o frete é combinado depois." e o pedido grava, em `shippingSelected`,
`couponNotApplied: { code, reason: "not_quoted" }` — a equipe vê na tela do pedido. Frete **já grátis** (retirada, frete grátis
da loja): o cliente não perde nada; o pedido registra `couponNotApplied` com `reason: "already_free"` e a revisão não mostra
aviso (o frete já aparece "Grátis"). O uso do cupom continua NÃO gasto nos dois casos (decisão da 1ª passada).

**B-2 — `backup.sh` só em desenvolvimento.** O script recusa (antes de qualquer `pg_dump`) quando `APP_ENV` ou `NODE_ENV` é
`production` ou `homologation`, ou quando o banco não está na própria máquina (host diferente de `localhost`/`127.0.0.1`/`::1`
— no servidor o banco é o serviço `db` do compose). Grava com `umask 077` (só o dono lê). O backup do servidor é o cifrado
(`pnpm ops:backup-offsite`, R-04). Franqueza: quem controla as variáveis e a URL consegue contornar — é uma trava contra
engano, não contra quem quer burlar; por isso a documentação manda usar o cifrado no servidor.

## 3. Cenários de falha

| Cenário | Resultado esperado | Teste |
|---|---|---|
| Código inexistente, desativado, futuro, vencido ou esgotado | a mesma frase | `r149` |
| 11ª tentativa no mesmo carrinho em 15 min | "Muitas tentativas…", sem consultar o cupom | `r149` |
| Carrinhos novos, mesmo IP: 31ª tentativa (também pela action, com IPv6 trocando dentro da mesma /64) | "Muitas tentativas…"; nada mais é gravado | `r149` |
| Cookie de carrinho forjado (fora do formato) | recusa sem criar balde nem consultar o cupom | `r149` |
| `backup.sh` com URL disfarçada ("@" na query, vários hosts, socket + `PGHOST` de fora) | recusa | `backup-sh` |
| Cupom válido aplicado na 1ª tentativa | aplicado (nada muda para quem compra) | `r149` |
| Frete grátis + a combinar | aviso na revisão; pedido com `couponNotApplied` (not_quoted); uso não gasto | `r149` |
| Frete grátis + frete já grátis | sem aviso; pedido com `couponNotApplied` (already_free); uso não gasto | `r149` |
| `ops:backup` com `APP_ENV`/`NODE_ENV` de produção ou homologação, ou banco fora da máquina | recusa, nenhum `pg_dump` | `backup-sh` |
| `ops:backup` em desenvolvimento local | segue como antes | `backup-sh` |
| Vários servidores (instâncias) | limite por instância (R-13/R-51, já registrado) | — |

## 4. Impacto e rollback

- Sem migration. `couponNotApplied` é JSON novo só em pedido novo; código antigo ignora.
- Telas (capturas antes/depois em `coordenacao/capturas/r149-cupom-tentativas/`): frase nova no cupom (única para os casos acima), frase de limite, aviso na revisão (frete grátis + a combinar) e uma
  linha na tela do pedido do painel. E-mails: nenhum.
- Rollback: reverter o commit. O R-149 volta aberto → até nova correção, cupons com nomes difíceis de adivinhar e `maxUses`
  sempre definido; não rodar `pnpm ops:backup` no servidor.
