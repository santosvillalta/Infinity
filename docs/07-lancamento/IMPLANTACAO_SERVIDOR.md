# Implantação no servidor de produção (VPS) — roteiro de instalação, atualização e rollback

> [Índice da documentação](../README.md) › **Lançamento**

> Fase 0 do [`PRODUCTION_ROLLOUT_PLAN.md`](PRODUCTION_ROLLOUT_PLAN.md): a loja no ar, **fechada ao público** (senha de porta) e
> **escondida do Google**, com pagamento online desligado. Primeira instalação: 23/10/2026. Scripts: [`scripts/deploy/`](../../scripts/deploy/).
> Este documento **não** traz IP, senha, chave nem token. O IP do servidor fica com o dono e a coordenação.

## 1. Desenho

```
Visitante ──HTTPS──► Cloudflare (proxy, "Full (strict)") ──HTTPS, só das faixas do Cloudflare──► nginx (VPS)
   nginx: senha de porta (fase 0) · noindex · X-Real-IP = IP real (CF-Connecting-IP só de faixa Cloudflare)
   └─► 127.0.0.1:3000  app (Next.js)  ─┐
       worker (jobs) · backup (R-04) ──┼─► db (Postgres 16, sem porta publicada)
       migrate (só no deploy)  ────────┘
```

| Peça | Onde | Observação |
|---|---|---|
| Servidor | Hostinger VPS KVM 2, Ubuntu 26.04 LTS, região Brasil | usuário `infinity` (sudo sem senha; não tem senha, só chave) |
| Domínio | `infinityled.com.br` (registro.br) → DNS no Cloudflare | `A @` e `CNAME www` com proxy; registros de proteção de e-mail (MX nulo, SPF `-all`, DMARC) **não** mexer até o Resend |
| Código | `/opt/infinity/app` (clone da `main` por deploy key **só leitura**) | segredos em `/opt/infinity/app/.env.production` (600, fora do git e da imagem) |
| Comandos | `/usr/local/bin/infinity-*` (instalados de `/opt/infinity/bin`) | §8 |
| Certificado | `/etc/ssl/infinity/origin.{key,pem}` | chave privada gerada no servidor (root, 600); Cloudflare Origin CA, 15 anos |

## 2. Endurecimento (`01-endurecer.sh`, `02-ssh-so-chave.sh`)
1. `01-endurecer.sh` (root): atualizações + `unattended-upgrades` (só segurança, sem reinício automático); fuso
   `America/Sao_Paulo` + NTP (V-28); usuário `infinity` com a chave do root; `fail2ban` no SSH; `ufw` com 22 aberto e 80/443
   **só das faixas do Cloudflare** (`cloudflare-ips.sh`, revisado toda segunda 04:17 por cron; lista estranha = mantém a anterior).
2. **Provar numa conexão nova** que `ssh infinity@…` entra e que `sudo -n true` funciona.
3. `02-ssh-so-chave.sh`: `PermitRootLogin no`, sem senha nem teclado-interativo, `AllowUsers infinity` (em `00-infinity.conf`,
   lido antes do `50-cloud-init.conf`). Conferido em 23/10: root e senha recusados (`Permission denied (publickey)`).
- **Socorro** (trancou para fora): hPanel → VPS → redefinir a configuração do SSH / senha do root. Por isso o hPanel precisa de
  verificação em duas etapas: quem entra nele reabre o servidor.
- O terminal do navegador da Hostinger pode não funcionar depois do passo 3 (ele usa root/senha). O dono usa o PowerShell do PC.

## 3. Docker (`03-docker.sh`)
Repositório oficial `download.docker.com` (a chave é conferida pela impressão digital publicada). O script primeiro confere se o
repositório tem o codinome do Ubuntu; se não tiver, **para sem instalar nada** e a saída é reinstalar o VPS com Ubuntu 24.04
LTS pelo hPanel. Em 23/10/2026 o Ubuntu 26.04 (`resolute`) já tinha pacotes: Docker 29.9.2, Compose 5.6.1. Logs dos contêineres
limitados a 5 × 20 MB.

## 4. Código: deploy key só leitura
- Par ed25519 gerado **no servidor** (`~infinity/.ssh/github_deploy`; a privada nunca sai dele). Pública cadastrada em
  GitHub → Settings → Deploy keys como **"infinity-vps-producao (somente leitura)"**, sem escrita
  (impressão digital `SHA256:tbWRT+r9FnXt97Zr9HDT5mD7ddQsXOkiCSsLGs7D37g`). OK da coordenação em 23/10/2026.
- Chave de host do GitHub fixada pela impressão digital publicada; `StrictHostKeyChecking yes`.
- Conferido: `git push` com ela é recusado.
- **Revogar** (servidor perdido, trocado ou suspeito): GitHub → repositório → Settings → Deploy keys → *Delete* na linha acima
  (ou `gh repo deploy-key delete <id> --repo santosvillalta/Infinity`). Depois, no servidor novo, gerar outra e cadastrar.

## 5. HTTPS e porta (`04-certificado-csr.sh`, `05-proxy.sh`)
1. `04-certificado-csr.sh <dominio>`: chave ECDSA P-256 + CSR (`CN` e `SAN` = domínio e `*.domínio`). Só o CSR sai do servidor.
2. Dono, no Cloudflare: **SSL/TLS → Servidor de origem → Criar certificado → "Usar minha chave privada e CSR"** → cola o CSR,
   15 anos → copia o certificado (público) para `/etc/ssl/infinity/origin.pem`. **SSL/TLS → Visão geral → Completo (estrito)**;
   **Certificados de borda → Sempre usar HTTPS** e TLS mínimo 1.2. O Cloudflare só emite com a zona **Ativa** (servidores DNS
   do registro.br trocados para os do Cloudflare).
3. `05-proxy.sh <dominio>`: confere que o certificado é da chave do servidor e cobre o domínio; instala o nginx:
   - host desconhecido → conexão fechada (`444` / handshake recusado);
   - `www` → raiz; HTTP → HTTPS;
   - `real_ip` só das faixas do Cloudflare; `X-Real-IP` e `X-Forwarded-For` **sobrescritos** com o IP real → app com
     `CLIENT_IP_SOURCE=x-real-ip` (R-01/R-52). Com a origem fechada no firewall, isso fecha a parte de configuração do G-SECURITY;
   - **fase 0**: senha de porta (HTTP Basic, usuário `infinity`) em tudo, menos `/api/health` (monitor externo; só diz se app e
     banco respondem); `X-Robots-Tag: noindex, nofollow` e `/robots.txt` com `Disallow: /` servidos pelo nginx. Motivo: com
     `NEXT_PUBLIC_SITE_URL` real o app libera a indexação (`buildRobots`), e não há chave no app para isso. A senha da porta
     não chega ao app (`Authorization` é apagado). Sem senha definida, ninguém entra.

## 6. `.env.production` (`06-env.sh`)
Gerado **no servidor**, nunca sobrescrito: senha do Postgres (hex 32 bytes), `AUTH_SECRET` (48 bytes), `APP_ENCRYPTION_KEY`
(32 bytes) aleatórios e nunca impressos; `NODE_ENV=production`, `APP_ENV` vazio, `NEXT_PUBLIC_SITE_URL`/`AUTH_URL` =
`https://infinityled.com.br`, `CLIENT_IP_SOURCE=x-real-ip`; **Checkout Pro e cobrança direta desligados**,
`CUSTOMER_GOOGLE_SIGNIN=off`, segredos do dono e declarações vazios. Valores entre aspas simples (o compose não interpola `$`).
Sempre usar `--env-file .env.production` (o `infinity-compose` já faz): sem ele o compose não acha `POSTGRES_*` nem o domínio do build.

## 7. Subir e 1º administrador
```bash
infinity-compose build                              # ~10 min na 1ª vez
infinity-compose up -d db && infinity-compose run --rm migrate
infinity-compose up -d --no-build app worker backup
curl -s http://127.0.0.1:3000/api/health           # {"ok":true,...}
```
- 1º administrador: **o dono** roda `ssh -t infinity-vps infinity-criar-admin` no PowerShell dele. O comando roda o seed
  idempotente (papéis, permissões, configurações `[CONFIGURAR_*]`, catálogo da planilha em **rascunho**, estoque zero) e cria o
  administrador com o `SEED_ADMIN_EMAIL` e uma senha aleatória de 24 caracteres que aparece **só na tela dele, uma vez** — não
  fica em arquivo, no `.env.production` nem em log. Se o administrador já existe, não mexe. Depois: entrar no painel, trocar a
  senha e ligar a verificação em duas etapas (R-02).
- Prontidão: `infinity-prontidao`. Na fase 0 é **esperado BLOCKED** pelo que falta ao dono (§12).

## 8. Comandos do dono (o técnico nunca vê os valores)
No PowerShell do PC do dono (a chave já está em `C:\Users\<usuário>\.ssh\infinity_vps`):
```powershell
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> sudo infinity-senha-porta
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-criar-admin
ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP do servidor> infinity-segredo RESEND_API_KEY
```
- `infinity-segredo NOME`: entrada escondida; só nomes de uma **lista fechada** (Mercado Pago, Resend, Google, backup);
  recusa vazio, aspas simples e quebra de linha; mostra só o tamanho; troca a linha num arquivo novo 600 e oferece reiniciar.
- Chaves de ligar/desligar (`CHECKOUT_PRO_ENABLED`, `CUSTOMER_GOOGLE_SIGNIN`, `MP_EXPECTED_ENVIRONMENT`) **não** estão na lista:
  ligam em passo próprio, revisado (homologação R-06; guia do Google).
- Declarações (`FISCAL_*`, `BACKUP_RESTORE_PROVEN_AT`, `ALERTS_CONFIGURED_AT`) seguem os comandos próprios do projeto
  (`pnpm ops:fiscal-declare`, `ops:backup-proof`) — **agente nunca preenche declaração**.

## 9. Atualizar e voltar (rollback)
```bash
infinity-atualizar            # main mais recente
infinity-atualizar <commit>   # um commit; é assim que se VOLTA o código
```
Ordem: `pg_dump` do banco em `/opt/infinity/backups/antes-<commit>-<data>.dump` (700/600; guarda os 10 últimos) → checkout →
build → migrations → app/worker/backup → espera `/api/health`. Histórico em `/opt/infinity/deploys.log`.
- **Código** volta com `infinity-atualizar <commit anterior>` (está no `deploys.log`).
- **Banco** nunca volta sozinho: migrations são só aditivas e o código anterior roda sobre o schema novo. Se uma migration
  estragar dado: parar `app worker backup`, restaurar o dump num banco NOVO, conferir, trocar o `DATABASE_URL` (procedimento de
  `scripts/ops/restore.sh` e do R-04) — com revisão, porque pedido pago depois do dump some do banco restaurado.
- **Fase 0 inteira** (não há dado de cliente): recriar o ambiente — `infinity-compose down` (sem `-v`, os volumes ficam) e subir
  de novo; apagar volumes só com confirmação do dono.

## 10. Abrir ao público (fase 3 — não fazer antes)
Remover do site `infinity` do nginx (em `05-proxy.sh`) o bloco "FASE 0": `auth_basic`, `X-Robots-Tag` e o `/robots.txt` fixo;
rodar o script de novo. Antes da homologação do Mercado Pago (fase 0), abrir **só** a rota do webhook (`auth_basic off`), com
revisão.

## 11. Riscos residuais e pendências técnicas
| Item | Estado |
|---|---|
| **Prisma sem motor no estágio `tools`** (worker, backup, seed, prontidão): o `deps` gera o cliente sem openssl (motor 1.1.x) e o `tools` tem libssl3 (motor 3.0.x esperado) | **contorno só no servidor** (`PRISMA_QUERY_ENGINE_LIBRARY` no `.env.production` aponta para o mesmo motor 1.1.x que o app usa; todos os jobs `job.ok` depois). Correção no `Dockerfile` (openssl antes do `prisma generate`) em PR próprio, com revisão; ao entrar, apagar a linha do contorno |
| Chave SSH do PC do dono sem frase-senha (o agente a usa sem interação) | quem usar o Windows logado do dono entra no servidor; PC com senha e bloqueado; trocar por chave com frase-senha + agente quando o técnico não precisar mais |
| `sudo` sem senha para `infinity` | o usuário não tem senha; quem tem a chave já administra o servidor |
| Outro cliente do Cloudflare pode apontar o domínio dele para este IP | nginx recusa host desconhecido; *Authenticated Origin Pulls* com certificado próprio da zona é melhoria futura |
| Senha de porta por HTTP Basic | `fail2ban` não ajuda (as conexões vêm do Cloudflare); limite de 20 req/s por IP real no nginx; senha de 12+ escolhida pelo dono |
| Backup local antes de deploy fica no mesmo disco | é só para voltar uma migration; o backup de verdade é o R-04 (fora do servidor) |

## 12. O que falta ao dono (fase 0)
1. Trocar os servidores DNS no registro.br para os do Cloudflare (zona ativa) → certificado de origem → "Full (strict)".
2. Escolher a senha da porta (`infinity-senha-porta`).
3. Criar o administrador (`infinity-criar-admin`), trocar a senha e ligar as duas etapas.
4. Painel → Empresa: razão social, CNPJ, endereço, CEP de origem, e-mails de contato, avisos de venda e alertas de segurança;
   políticas (privacidade, trocas, envio).
5. Resend com domínio verificado (SPF/DKIM/DMARC — mexe nos registros de e-mail do Cloudflare, com o técnico) → `RESEND_API_KEY`.
6. Backup fora do servidor (R-04): destino, chave pública, teste de restauração, declarações.
7. Mercado Pago (homologação R-06), nota fiscal (`ops:fiscal-declare`), alertas (R-23), Google (opcional, guia próprio).

## Análise de impacto e rollback desta mudança
- **Repositório:** só documentação e scripts em `scripts/deploy/` (nenhum código da loja, schema, migration ou teste muda).
- **Servidor:** novo, sem cliente nem pedido; pagamento online desligado; site fechado por senha e sem indexação.
- **Cenários da regra do dono:** sem cobrança, estorno ou estoque envolvidos (Checkout Pro desligado; nenhum produto ativo).
  Acesso de outra pessoa: SSH só por chave; origem só pelo Cloudflare; porta com senha; painel com senha forte + 2FA a ligar.
  Provedor fora: Cloudflare fora = site fora (sem bypass para a origem, de propósito).
- **Rollback:** §9 (código e banco) e §2 (acesso). Desfazer a instalação inteira = reinstalar o VPS pelo hPanel e revogar a
  deploy key (§4).
