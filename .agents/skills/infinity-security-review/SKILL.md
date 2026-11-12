---
name: infinity-security-review
description: Use together with infinity-reviewer on any change that touches access, the admin panel, roles, personal data, uploads, webhooks, secrets or security headers in the Infinity Technology repository, and for the full pre-launch and periodic security reviews. Read-only, attacker-minded review that maps how far an attacker gets and produces a technical decision without modifying the repository.
---

# infinity-security-review

Revisão de segurança **read-only** e com cabeça de atacante. Não edita, não formata, não commita e não muda de branch
(ver `AGENTS.md` §2). Usa **a mesma identificação (§2), a mesma classificação de achados (§5) e os mesmos vereditos
(§6)** do `infinity-reviewer` e roda **junto** com ele — nunca no lugar dele; esta skill aprofunda a §4 (Segurança)
daquela. Se a mudança tocar dinheiro,
pedido, estoque ou webhook, carregue também `infinity-financial-review`.

Esta skill **aponta** para as regras; não as copia. Quando um documento e esta skill divergirem, vale o documento, e a
divergência é um achado.

Princípio do dono (15/10/2026): segurança interna e externa é um dos pilares da loja, com várias camadas de acesso.
**Quem pegar o painel do admin não pode chegar à conta do Mercado Pago** — prioridade, mas só um dos alvos possíveis:
a revisão parte de **todos** os objetivos do atacante (§2.1).

## 1. Fontes (ler o que for relevante)

| Documento | Para quê |
|---|---|
| `docs/05-seguranca/SECURITY_BASELINE.md` | o mínimo que vale sempre |
| `docs/05-seguranca/THREAT_MODEL_ADMIN.md` | ameaças ao painel, ativos e defesas |
| `docs/05-seguranca/SECURITY_HARDENING_PLAN.md` | o que já foi endurecido e o que falta |
| `docs/05-seguranca/REVERSIBILITY_POLICY.md` | o que pode e o que não pode ser desfeito |
| `docs/05-seguranca/R-*.md`, `SEC-01*.md`, `LOGIN_GOOGLE.md` | decisões de acesso já tomadas (não reabrir sem motivo) |
| `docs/06-riscos-e-bugs/RISK_REGISTER.md` | R-xx abertos e mitigados — o estado real |
| `docs/07-lancamento/LAUNCH_READINESS.md` | o que trava o lançamento |
| `config/roles.ts`, `config/admin-actions.ts`, `config/admin-action-impact.ts` | papéis e permissões; catálogo de ações (`ADMIN_ACTIONS`: textos, classe, permissão); registro `ACTION_IMPACT` (toda server action do painel classificada) |
| `config/security-headers.ts`, `config/env.ts`, `src/lib/runtime-env.ts`, `src/instrumentation.ts` + `src/instrumentation-node.ts` (código só de Node, importado só dentro de `if (process.env.NEXT_RUNTIME === "nodejs")` — #172) | cabeçalhos/CSP; presença dos segredos (`env.ts`); recusa de segredo fraco/público no boot (`runtime-env.ts` + `instrumentation.ts`, R-85) |
| `src/lib/rate-limit.ts`, `src/lib/client-ip.ts`, `src/lib/crypto.ts` | limites, IP confiável, cifra e assinaturas |
| `src/modules/ops/readiness.ts` | relatório de prontidão (`pnpm ops:readiness`, gate do procedimento de lançamento); o que impede o app de subir sozinho é o `instrumentation.ts` (via `registerNode()` do `instrumentation-node.ts`) |

## 2. "Se o atacante conseguir X, até onde ele chega?"

### 2.1 O que o atacante quer (comece daqui)

Antes da tabela, pergunte qual destes objetivos a mudança aproxima ou afasta:

1. **Desviar dinheiro** — conta do Mercado Pago (prioridade do dono), estorno para outro destino, preço, desconto,
   cupom ou frete adulterados, pedido pago sem pagar.
2. **Roubar dados de clientes** — vazamento em massa (export, listagem, busca, IDOR), dado pessoal em log/e-mail;
   implica LGPD (R-08).
3. **Tomar a loja** — painel, papel de administrador, contas do dono (e-mail, GitHub, domínio, hospedagem).
4. **Dar golpe em nome da Infinity** — e-mail falso com a marca, WhatsApp/e-mail/endereço da Empresa trocados, link
   falso de pagamento.
5. **Sabotar** — apagar ou cifrar dados (sequestro), mexer em estoque ou preço, derrubar o site (abuso de recurso,
   enxurrada de pedidos, códigos, e-mails ou uploads).

### 2.2 Tabela

Para cada linha que a mudança afetar (ou todas, na revisão completa), responda com **fato do código** e **teste que
prova**. "Deveria" não é resposta. Se não houver teste, isso é achado.

| O atacante conseguiu… | O que precisa ser verdade (confirmar no código) | Onde olhar | Lacunas conhecidas |
|---|---|---|---|
| a **senha de um funcionário** | limite de tentativas por conta e por IP confiável; papel mínimo; ações críticas pedem **reautenticação**; 2FA para administrador | `src/lib/auth.ts`, `config/roles.ts`, `src/lib/rate-limit.ts` | R-02 (sem 2FA); reautenticação nas ações críticas ainda não existe (R-15 cobre só conceder papel `admin`) |
| o **painel aberto num PC** | sessão do painel expira; ações críticas pedem reautenticação; nada no painel mostra segredo | sessão do Auth.js (`src/lib/auth.ts`), `config/admin-action-impact.ts` | R-14 (sessão de 8 h sem revogação sob demanda), R-02 |
| uma **sessão roubada** (cookie) | cookie `httpOnly`, `Secure`, `SameSite`; sessão revogável; "derrubar todas as sessões" existe e funciona | `src/lib/auth.ts`, `src/lib/customer-session.ts` | R-14 (sem "sair de todos" nem lista de aparelhos); comando de emergência |
| o **servidor** | segredos só no env; produção recusa segredo fraco/público (R-85) e pagamento em modo teste | `src/lib/runtime-env.ts` + `src/instrumentation.ts`/`src/instrumentation-node.ts` (recusa no boot), `config/env.ts` (presença) | R-77 (rotação), R-04 |
| o **banco** | nenhum segredo de pagamento no banco; tokens de integração **cifrados** (AES-256-GCM em `integrations.config_encrypted`); senhas só com hash forte; códigos só como HMAC | `prisma/schema.prisma`, `src/lib/crypto.ts`, `marketplace.service.ts` | R-77 |
| o **backup** | backup cifrado e fora do servidor; não contém o `MP_ACCESS_TOKEN` | R-04 no `RISK_REGISTER.md`, scripts de backup | R-04 |
| **apagar ou sequestrar os dados** (cifrar o banco e pedir resgate) | backup fora do servidor, que o servidor não consegue apagar nem sobrescrever; **restauração testada** com data; painel sem "apagar em massa" sem reautenticação | R-04, plano de emergência | R-04, restauração testada |
| **derrubar o site** (abuso de recurso) | limites por IP confiável e por conta nas rotas públicas; tamanho máximo de requisição e de upload; nada caro (busca, e-mail, PDF, imagem) sem limite; filas com teto | `src/lib/rate-limit.ts`, rotas `src/app/api/*`, uploads | R-52 (sem IP confiável, limites por IP não valem) |
| o **e-mail do dono** | redefinição de senha do painel e alertas não bastam sozinhos para tomar o painel se houver 2FA | fluxo de senha do painel | R-02, R-23 |
| o **GitHub do dono** | nenhum segredo no repositório; CI sem credenciais reais; `ci.yml` não exporta segredo | `.github/`, `.env.example` | 2FA no GitHub (dever de casa) |
| o **PC do dono** (runner do CI) | runner sem credenciais de produção; contêiner isolado | `docs/00-comece-aqui/CI_LOCAL.md` | conta do Windows protegida |
| o **painel**, para trocar os **dados da Empresa** (WhatsApp, e-mail, endereço de retirada) | editar Empresa pede reautenticação e gera **alerta ao dono**; a mudança fica na auditoria | `config/admin-actions.ts`, `config/admin-action-impact.ts`, tela Empresa, alertas | reautenticação ainda não existe; alertas (R-23) |
| o **painel**, para trocar a **conta do Mercado Livre** | desde o PR #227 não há campo de token: só "Conectar com o Mercado Livre" (OAuth + PKCE S256, `state` de uso único preso ao usuário e à sessão do painel, 2FA `ml.connect`), conta conferida antes de guardar (MLB, sem conta de teste em produção, `ML_EXPECTED_USER_ID`; outra conta só depois de Desconectar), tokens que ninguém vê, cifrados, nunca em log ou auditoria | `src/app/(admin)/admin/integracoes/*`, `src/app/api/integrations/mercadolivre/callback/route.ts`, `ml-connection.service.ts` | o dono definir `ML_EXPECTED_USER_ID` depois da 1ª conexão |
| o **domínio/e-mail da loja** (phishing em nome da Infinity) | SPF, DKIM e DMARC configurados no domínio do remetente; e-mails da loja só com links do próprio site e sem dado sensível | DNS do domínio, provedor de e-mail, `src/modules/notifications/templates.ts` | checagem de produção |
| a **conta do Mercado Pago** | fora do alcance da loja: `MP_ACCESS_TOKEN` **só no env do servidor**, sem campo no painel, sem tela, banco, log ou backup; estorno só volta ao **pagador original** | `config/env.ts`, `src/integrations/payments/mercadopago/*`, `readiness.ts` | 2FA no MP (dever de casa) |

Fato que esta skill deve reconfirmar a cada revisão completa: **o painel não tem nenhum caminho para ler, trocar ou
usar o token do Mercado Pago além das chamadas do próprio servidor.** Qualquer campo, rota, log ou export que o
exponha é **BLOQUEANTE**.

### 2.3 Regras que já enganaram revisões (backup e provas)

Fonte: `docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md`. Uma regra por lição; confira cada uma quando a mudança tocar backup,
prontidão ou qualquer "prova" de que algo foi feito.

- **Prova de recuperação é o que o sistema registrou**, nunca uma data declarada. A prontidão do backup confere a auditoria
  (cópia recente com arquivos e restauração verificada), não uma data digitada (V-42).
- **"Só escrita" não é imutável.** A credencial que grava ainda sobrescreve, no mesmo nome. Exija versionamento e bloqueio de objeto
  no bucket (V-43).
- **Controle posto pelo cliente não protege de quem tem a credencial.** Cabeçalho (`If-None-Match`), flag e checagem na tela são do
  cliente: quem tem a chave envia sem eles. Texto que diz que isso "impede o invasor" é achado. A proteção real é versionamento e
  bloqueio no bucket, e a restauração lista as versões e recusa seguir sem escolher quando há mais de uma (V-45).
- **Prova de que alguém fez X depende de algo que só quem fez X conhece.** Data e contagens vêm da auditoria; uma marca aleatória fica
  dentro do manifesto cifrado, e a auditoria guarda só o hash (V-45).
- **Cifra do backup: chave PÚBLICA no servidor, privada só com o dono.** Chave simétrica no servidor abre todos os backups antigos
  para quem o invadir (V-42).
- **Segredo gerado pelo dono nunca fica dentro da pasta do projeto.** No clone, ele pode ir parar no git ou na imagem do contêiner (V-43).

## 3. As camadas

Para cada camada tocada: o que conferir, onde, o teste e os R-xx abertos.

1. **Entrar no painel** — senha forte, limite de tentativas sem oráculo, IP confiável (R-01, R-33/R-57, R-52), 2FA
   para administrador (R-02), sessão com expiração e revogável (R-14), alerta de login de aparelho novo (ainda não
   existe).
2. **Dentro do painel** — RBAC por ação (`config/roles.ts`) checado **no servidor**, não só escondido na tela; painel
   de impacto em toda ação sensível (ACTION_IMPACT do #59); **reautenticação** nas ações críticas (estorno, preço em
   massa, dados da Empresa e WhatsApp, liberar códigos, usuários e papéis); auditoria de quem fez o quê.
3. **Segredos fora do painel** — nenhum segredo **de pagamento** editável ou visível pelo painel; tokens de canal
   (Mercado Livre) nunca são digitados: vêm do OAuth com PKCE (`ml-connection.service.ts`), ficam cifrados e nunca voltam à
   tela; nada de segredo em log, e-mail, evidência de teste ou captura.
4. **Servidor e chaves** — segredos fortes (R-85), derivação/rotação de chaves e efeitos da troca (R-77), backup
   cifrado fora do servidor (R-04), cabeçalhos e CSP (`config/security-headers.ts`).
5. **Ataque externo** — limite por IP confiável e por conta; cadastro, login e códigos **sem oráculo** de existência de
   conta (R-88, R-99); links de pedido e orçamento **assinados** (R-71, SEC-01, R-72); webhook do Mercado Pago com
   assinatura e proteção contra replay (hoje: efeito idempotente + status relido do gateway; a janela de tempo do `ts`
   é o R-25, aberto); uploads com tipo verificado pelo conteúdo, tamanho e servidos
   como arquivo privado; XSS (escape em tela **e e-mail**), injeção, CSRF e checagem de origem nas rotas que mudam
   estado.
6. **Detecção e reação** — auditoria completa das ações sensíveis; alertas ao dono (R-23); plano de emergência com os
   comandos que ele cita existindo de verdade (derrubar sessões, girar chaves, revisar auditoria, avisar clientes —
   LGPD, R-08).
7. **Contas do dono fora da loja** — 2FA no GitHub, e-mail, Mercado Pago, domínio e hospedagem; runner do CI no PC do
   dono. Isso não se resolve no código: entra como **dever de casa do dono** no relatório, nunca é omitido.

## 4. Roteiros de ataque (tentar quebrar, não só ler)

Para a mudança revisada, percorra os roteiros que se aplicam e descreva o passo a passo do atacante e onde ele para:

- **Tomar o painel** (força bruta, IP forjado, sessão roubada, redefinição de senha).
- **Enumerar clientes** (cadastro, login, "esqueci a senha", troca de e-mail, consulta de pedido/orçamento, códigos). A tela que recebe um e-mail digitado responde igual para livre e ocupado (V-56).
- **Forjar o link** de pedido, orçamento ou conversa (cookie/token sem assinatura, reaproveitamento, outro e-mail).
- **Webhook falso ou replay** (sem assinatura, assinatura velha, mesmo evento duas vezes, evento fora de ordem).
- **Upload malicioso** (tipo trocado, arquivo enorme, nome com caminho, conteúdo ativo servido como página).
- **Robô** de cadastro, de pedido de código e de formulário (limites, honeypot, origem).
- **Cobrança em dobro** e estorno em dobro (com `infinity-financial-review`).
- **IDOR**: ver/alterar pedido, conta, conversa, pós-venda ou anexo de outra pessoa trocando o id.
- **Escalada de papel** no painel (ação de administrador chamada por papel menor, direto na server action).
- **Abuso de ferramentas da equipe** ("Liberar códigos", reenvio de e-mail, conversa com cliente) para atingir terceiros.
- **Vazamento de dado pessoal** em log, e-mail, mensagem de erro, evidência de teste, captura ou analytics. Inclui o "baixar meus dados" da conta que reaproveita o arquivo do técnico (CPF completo, notas internas, sem 2º fator — V-56) e a busca por e-mail com `ILIKE`/`mode: "insensitive"` que entrega dado de outra pessoa, porque `_` e `%` são curingas (V-55).
- **Derrubar o site**: enxurrada de requisições, de pedidos de código, de e-mails, de uploads grandes ou de buscas
  caras; fila de jobs entupida.
- **Apagar ou sequestrar dados**: o que um papel do painel ou o servidor consegue apagar; se o backup sobrevive e se a
  restauração já foi testada. Job de limpeza que roda onde não alcança o arquivo, apagando só a linha (V-57), e corte de data feito com `updated_at`.

## 5. Quando usar

- **Junto com o `infinity-reviewer`** em todo PR que toque: acesso, login, sessão, painel e permissões, dados
  pessoais, uploads, webhooks, segredos, cabeçalhos/CSP, e-mails com dados do cliente. Telas puramente visuais ficam
  de fora.
- **Revisão de segurança completa antes do lançamento**, com o **Fable 5.1**, junto da bateria final: todas as linhas
  da §2, todas as camadas da §3 e todos os roteiros da §4.
- **Checagem de produção**, quando houver domínio e hospedagem (cabeçalhos reais, HTTPS, IP confiável, segredos,
  backup restaurável, alertas chegando, SPF/DKIM/DMARC do domínio de e-mail; CDN sem reescrita de HTML, monitor externo do
  `/api/health` ativo, loja e painel abertos com AdBlock — `infinity-secure-change` §3.1 e a "Checagem de produção" de
  `docs/07-lancamento/LAUNCH_READINESS.md`).
- Depois, **a cada 3 meses** ou em mudança grande de acesso, pagamento ou infraestrutura.

## 6. Saída

Use o formato de relatório do `infinity-reviewer` (§8 dele) e acrescente:

- a **tabela da §2** com as linhas afetadas (o que impede hoje, o que falta, o teste que prova);
- os **roteiros da §4** percorridos e onde cada um parou;
- os **deveres de casa do dono** que a mudança reforça ou exige (contas fora da loja).

Achado de segurança sem cenário concreto do atacante é hipótese e deve ser marcado como tal. Achado que permite ao
atacante ler, alterar ou usar dinheiro, dado pessoal ou acesso de outra pessoa é **alta** no mínimo; se não houver
barreira nenhuma, **crítica**.

## 7. Manter esta skill viva

A cada etapa, a coordenação anota vulnerabilidades e possibilidades novas (pedido do dono, 15/10/2026). Lição de
ataque ou de processo que se repete vira linha nova na §2, camada na §3 ou roteiro na §4, em PR próprio e revisado. Ao
revisar, registre no relatório qualquer ideia de ataque nova que esta skill ainda não cubra.
