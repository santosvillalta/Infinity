---
name: infinity-secure-change
description: Use BEFORE writing and before pushing any change in the Infinity Technology repository that touches checkout, payment, refund, order, stock/reservation, access/authentication, personal data, admin actions or migrations. Author-side security checklist distilled from the project's incidents and reviews (R-71, R-72, R-87, R-88, R-89, R-99, R-102, R-104…); complements the reviewer skills, never replaces them.
---

# infinity-secure-change

Checklist **do autor**: use antes de escrever e antes de cada push em mudança sensível. As skills de revisão
(`infinity-reviewer`, `infinity-financial-review`, `infinity-visual-accessibility-review`) continuam obrigatórias depois. Esta
skill serve para que a revisão não precise devolver o PR pelos mesmos motivos de antes.

A fonte de verdade é sempre o repositório. Esta skill **aponta** para os documentos e não repete regras. Se algo aqui divergir
de `CLAUDE.md`, `AGENTS.md`, `PROJECT_CONTEXT.md` ou `docs/00-comece-aqui/START_HERE.md`, valem eles. Corrija esta skill no
mesmo PR.

## 1. Antes de escrever código

1. Leia `CLAUDE.md` (regra "Segurança e dinheiro vêm antes de prazo"), `AGENTS.md`, `PROJECT_CONTEXT.md` e
   `docs/06-riscos-e-bugs/RISK_REGISTER.md`. Veja se já existe um R-xx para o assunto antes de abrir outro.
2. Escreva no repositório, **antes** de implementar, um documento curto em `docs/<categoria>/` com: o que muda, o impacto,
   os cenários de falha e o rollback. Os documentos R-xx de `docs/05-seguranca/` e `docs/04-pagamentos/` servem de modelo.
3. Escreva o **teste primeiro**: ele precisa falhar no código atual pelo motivo certo. Guarde a prova em
   `docs/evidence/<item>/before.log`.

## 2. Perguntas que já pegaram este projeto (responda cada uma)

| Pergunta | Onde o projeto aprendeu |
|---|---|
| A resposta, o tempo, um cookie ou um e-mail revelam se um e-mail tem conta, compra ou orçamento? As respostas precisam ser iguais e com custo igual em todos os casos, incluindo e-mail inexistente e com **bilhete real** (não nulo) | `docs/05-seguranca/R-88_TETO_TENTATIVAS_CODIGO.md`, `R-99_CADASTRO_LOGIN_SEM_ORACULO.md`, `SEC-01_ORCAMENTO_PUBLICO.md` |
| O acesso a pedido ou orçamento de visitante passa só pela permissão assinada ou pelo código no e-mail? O id do produto, o endereço ou os dados de outra pessoa aparecem para quem só tem o link? | `R-71_ACESSO_PEDIDO.md`, `R-87_PEDIDO_SEM_CONTA.md`, `R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md` |
| Uma compra sem login altera a conta de alguém? A conta nova herda dados de quem comprou sem conta? | `R-87_PEDIDO_SEM_CONTA.md`, `R-104_CONTA_NAO_HERDA_DADOS.md` |
| Os limites por IP usam só o IP confiável? | `R-33_R-57_IP_CONFIAVEL.md`, `R-52_PRODUCAO_SEM_POLITICA_IP.md` |
| Algo cobra, estorna, libera saldo ou dá acesso **por suposição** (tempo decorrido, ausência de resposta)? O resultado desconhecido fica desconhecido | `CLAUDE.md`, `docs/04-pagamentos/CHECKOUT_PRO.md` |
| O cliente pode ser levado a pagar duas vezes, ou a pagar um valor diferente do que aprovou? | `R-89_SEM_SEGUNDA_COBRANCA.md`, `docs/03-funcionalidades/R-102_ORCAMENTO_VALORES_APOS_ACEITE.md` |
| O cliente consegue desistir, trocar e devolver pelo site, com ou sem conta, e recebe confirmação imediata? (CDC art. 49; Decreto 7.962/2013 art. 5º) | `R-87_PEDIDO_SEM_CONTA.md`, `docs/03-funcionalidades/R-103_DESISTENCIA_A_CAMINHO.md` |
| A ação nova do painel que mexe com dinheiro, pedido, estoque, cliente ou acesso está registrada no painel de impacto? | `docs/03-funcionalidades/PAINEL_IMPACTO_ACOES.md` |
| Algum texto do painel manda fazer o que o sistema não faz ("registrar manualmente", "estornar automaticamente")? | `R-90_PEDIDO_SEM_SAIDA.md`, `R-101_TEXTOS_PAINEL.md` |
| Texto provisório entre colchetes pode chegar à loja? | `TEXTO_PROVISORIO_PUBLICACAO.md` |
| Corridas: clique duplo, duas abas, webhook × retorno, job × usuário. Tem trava e teste de concorrência? | revisões dos PRs #34, #43 e #48 |
| Uma trava da prontidão (portão de go-live) passa a PRONTO só com uma **variável de ambiente declarada**? Quem tem o deploy — inclusive um agente — libera sem prova e sem rastro. A declaração precisa de **registro** conferido pela prontidão: comando com uma **palavra por ação** (não "SIM"), só digitado num terminal; ensaio sem terminal só em banco `_test` e marcado como ensaio, que não vale. Também precisa de "quem declarou" com nome de verdade (`src/lib/declarations.ts`), procedência no registro (aparece no `ops:security-audit`), **opções numa lista fechada** (opção errada nunca cai na ação que libera) e um jeito de **revogar**. Recusar só por `NODE_ENV`/`APP_ENV` não basta: quem roda o comando escolhe essas variáveis. Diga com franqueza o que continua contornável (terminal simulado, escrita no banco). **Agente nunca preenche declaração** do dono | `docs/07-lancamento/NF_EMITIDA_A_MAO.md` §7 e §8 (revisões do #67 e do #88), `R-04_BACKUP_FORA_DO_PC.md` (prova pela auditoria) |
| A trava cobre a linha que vai MUDAR (as peças de um kit, o estoque reservado), ou só a que o pedido cita? O trigger do banco é a 2ª barreira: ele não vê a reserva ainda não confirmada de outra transação. A lista do que travar veio de uma leitura ANTERIOR à trava? (releia sob a trava e recuse se mudou) | `docs/03-funcionalidades/R-135_KIT_RESERVA_PECAS.md` (corrida determinística em `tests/db/r135-kit-reservation.test.ts`) |
| Um texto diz o que o sistema faz com dado pessoal ("apagado", "trancado", "este fornecedor não recebe dado", política de privacidade, Manual)? Cada frase foi conferida **no código**, e não na memória: quem ainda abre o pedido, o que a auditoria grava (e-mail completo), quem recebe o quê. Todo fornecedor que recebe dado pessoal (pagamento, frete, e-mail, IA) está na política? | `R-08_LGPD_DIREITOS_DO_TITULAR.md` (§2.1 e §2.4), revisão do #89 |
| Todo export, relatório ou "baixar meus dados" foi testado com o titular mais **fraco**, o visitante (só comprou ou pediu orçamento, sem conta), e não só com conta comprovada? O visitante recebe só o que a tela dele já mostra, nada que outra pessoa digitou com o mesmo e-mail (nome, telefone, CPF/CNPJ)? A auditoria é gravada **antes** do arquivo? | `R-08_LGPD_DIREITOS_DO_TITULAR.md`, `R-104_CONTA_NAO_HERDA_DADOS.md`, revisão do #94 |
| Algo **identifica uma pessoa** (conta, titular, export, anonimização, "Minha conta", vínculo de conversa ou orçamento) por e-mail com `contains`, `LIKE`/`ILIKE` ou o `mode: "insensitive"` do Prisma? O `insensitive` vira `ILIKE`, e o `_` e o `%` de um e-mail são **curingas**: `a_b@…` casa `axb@…` (o #99 anonimizaria o orçamento e entregaria a conversa de **outra** pessoa). Para identificar: igualdade exata sobre o e-mail já normalizado (minúsculas) ou sobre o HMAC; busca por trecho só em busca de tela da equipe. Teste com e-mail com `_` e `%` e procure o mesmo padrão em **todo o `src`**, não só no diff | `R-08_LGPD_DIREITOS_DO_TITULAR.md` (M-1), revisão do #99 (V-55) |
| Uma tela de **cliente** reaproveita service ou arquivo feito para o **painel/técnico** (export com CPF completo, anotações e mensagens internas, histórico)? Ela herda o nível de acesso do admin: o arquivo da conta é o que a conta mostra mais um código no e-mail, e o completo só pelo procedimento manual. Toda tela que recebe um e-mail digitado (troca de e-mail, cadastro, "esqueci a senha") responde **igual** para e-mail livre e ocupado: texto, máscara e tempo | `R-08_LGPD_DIREITOS_DO_TITULAR.md` §15.8, revisão do #103 (V-56) |
| Um job (limpeza, retenção, backup, lembrete) roda no **contêiner certo**? Confira volumes e permissões de onde ele roda (no #102 o worker não montava a pasta `private`; corrigido: hoje o `docker-compose.prod.yml` monta e a limpeza recusa rodar sem a pasta; confira o compose a cada mudança): se não alcança o arquivo, ele **recusa** apagar a linha do banco, porque apagar só a linha deixa a foto no disco e no backup (LGPD). A data de corte fiscal ou de retenção vem de um **evento imutável** (pago em, enviado em, entregue em), nunca de `updated_at`, que o rastreio e a conciliação reescrevem a cada hora (pedido segurado para sempre ou liberado cedo) | `R-08_L4_GUARDA_E_REGISTRO.md` (MÉDIA-B), revisão do #102 (V-57) |
| Formulário com `<form action={…}>` e rádio, caixa, lista ou valor inicial: depois de uma **recusa**, a tela mostra o que o reenvio manda? O React 19 chama `form.reset()` após toda resposta e volta a escolha ao valor inicial sem o estado saber (cupom de R$ 20 pausado saiu como 20% ativo). Use `useKeepForm` (`src/components/use-keep-form.ts`) e teste recusar → reenviar sem tocar → comparar os dois envios | `docs/06-riscos-e-bugs/R-222_FORMULARIOS_REACT19.md` |

## 3. Banco e migrations

- Migration nova usa um timestamp **posterior à última da main e à de todo PR aberto** (lista em `CURRENT_STATE.md`), nunca
  anterior. Uma vez a revisão pegou isso (P-1 do #43). Respeite as faixas reservadas do START_HERE §10, como a `20261023`–`20261027`
  da IA.
- Migration nova tem **script de rollback em `docs/rollback/`** (START_HERE §5; as migrations de `20260930` a `20261005` e as do SEC-01/01B (`20261020` a `20261022`) têm o rollback em `scripts/dev/rollback-*.sql`; as 14 migrations de `20260917` a `20260929`, do `init` ao `after_sales`, **não têm script de rollback**) e o plano no documento do item. Quando mexer
  em dinheiro, estoque, pedido, acesso ou dados pessoais, o script é **ensaiado** num banco descartável `_test`, com log em
  `docs/evidence/`. Exceção para migration trivial só se for escrita e justificada no documento do item.
- Nunca rode seed destrutivo, reset ou atualização de dependências sem confirmação. Nunca use dados comerciais reais.
- Ao trocar de branch com schema diferente, rode `prisma generate`. No banco de teste, rode `prisma migrate deploy`.
- **Não rode `prisma format` no `schema.prisma` inteiro** (lição do #231, 14/11): ele realinha as colunas de TODOS os modelos próximos e
  quebra guardas que leem o schema como texto (`tests/db/r87-guest-orders.test.ts` exige `placedWithoutAccount Boolean @default(true)`
  com um espaço só). Escreva só as linhas novas, no alinhamento do modelo, e confira com `git diff origin/main -- prisma/schema.prisma`:
  o diff deve ter só as linhas que você acrescentou.

## 3.1 Imagem, script de produção, CDN e navegador do cliente

Lições do deploy (V-58 a V-62). O CI e a revisão do código não enxergam estas camadas; a prova precisa ser feita onde o problema nasce.

- **Cada imagem e estágio que vai para produção tem prova própria, não só o app** (V-58, R-141). Mudança em `Dockerfile`, compose ou
  biblioteca do sistema (openssl/libssl, curl, `postgresql-client`) exige provar o estágio afetado (`tools`: worker, backup, seed,
  prontidão) abrindo o Prisma e consultando o banco **dentro dele**. **A prova aceita é o log do smoke de imagem**
  (`scripts/ci/docker-image-smoke.sh`: constrói `tools` e `app` e roda migrations e os jobs contra um Postgres descartável), em
  `docs/evidence/<item>/`. Por enquanto ele é **manual**: o CI não o roda, porque o runner do PC do dono não tem acesso ao Docker do host
  (decisão de infraestrutura da coordenação, `R-141_PRISMA_MOTOR_IMAGEM.md`); passa a ser automático quando o CI ganhar Docker. Estágio sem
  prova falha calado, porque o job não roda, enquanto o site parece saudável. Depois do deploy, confira o `job.ok` do worker e a
  prontidão, não só o `/api/health`.
- **Trava em shell falha FECHADA** (V-59, #104). Entrada vazia ou ilegível = recusa, nunca "passou". Booleano não se concatena em
  comando de shell (virou a string `'true'` e a lista de migrations aplicadas veio vazia): grave o marcador por extenso, compare
  texto exato e recuse se a lista não for entendida. Todo script que mexe em produção é ensaiado com a entrada **vazia** e com a
  **malformada** antes de valer, de um jeito em que a falha da trava não mude nada em produção (banco `_test` ou parada antes do
  dump, do checkout e do build). No ensaio do #104 a trava deixou passar e o script chegou a fazer checkout do commit antigo.
- **Mudança de infraestrutura só vale com monitor externo ativo** (V-60). O `/api/health` tem monitor de fora com aviso ao dono
  (`docs/07-lancamento/IMPLANTACAO_SERVIDOR.md`, monitor externo do `/api/health`). O provedor desligou o servidor duas vezes (cortes às
  15:30 e 15:59, volta às 17:47): a loja ficou de 1h48 a 2h17 fora do ar e ninguém foi avisado.
- **Nada no CDN reescreve o HTML** (V-61). No Cloudflare ficam **desligados**, desde a criação da zona: *Email Address Obfuscation*,
  *Rocket Loader*, *Auto Minify* (HTML/JS/CSS, onde ainda existir), *Mirage*, *Server-side Excludes*, a injeção automática do
  *Web Analytics* e do *Zaraz* e qualquer regra ou Worker que reescreva HTML. A lista não é exaustiva: recurso que mexe no HTML ou nos
  scripts antes de chegarem ao navegador é incompatível com React/Next, e na dúvida fica desligado e testado. O HTML reescrito deixa de
  bater com o que o React espera e a hidratação refaz a árvore sem linhas (a lista de `/admin/orcamentos` aparecia e sumia). Depois de
  cada mudança no CDN, abra uma tela com e-mail visível.
- **Nome de classe, id e atributo não podem parecer anúncio** (V-62). Bloqueadores (AdBlock/uBlock, listas EasyList) escondem o
  elemento pelo nome, sem erro algum; o painel do dono perdeu a lista de orçamentos. Em elemento novo de produto, carrinho,
  checkout, promoção ou tabela do painel, evite palavras de anúncio no nome (`ad`, `ads`, `banner`, `sponsor`, `promo`…) e teste com
  AdBlock ligado. A bateria final inclui o navegador com extensões (ver `docs/07-lancamento/LAUNCH_READINESS.md`, "Checagem de produção").

## 4. Antes do push

- [ ] O teste novo passa, e a prova está em `docs/evidence/<item>/after.log`.
- [ ] Rodou **só as suítes afetadas**, uma por vez, num banco de teste **seu**. O CI completo roda no runner do PC do dono
      (`docs/00-comece-aqui/CI_LOCAL.md`).
- [ ] `RISK_REGISTER.md`: só a **linha do risco** muda (nova, ou com a severidade riscada quando fecha); não há contagem à mão — o
      resumo sai de `pnpm risk:summary` e o teste `config/__tests__/risk-register.test.ts` confere o formato (`| R-123 | …`, um
      espaço de cada lado, sem negrito no id). **Ao fechar, risque a severidade E diga o que fechou e onde** (PR ou commit) logo
      depois do riscado — riscado sem motivo é recusado pelo teste; "corrigido no código, falta CI/merge/operação" ainda é aberto.
      Número novo só com reserva da coordenação em `docs/06-riscos-e-bugs/RESERVAS.md`. **O PR não edita `RESERVAS.md`**: é
      convenção (não há trava técnica) — a coordenação confere no diff e devolve o PR que mexer nele.
- [ ] Nenhuma credencial, token, e-mail ou telefone real em código, teste, log, captura ou documento.
- [ ] Nenhum caminho local do PC: pasta do usuário, pasta AppData, pasta de trabalho do Claude em `docs/evidence`, nem o nome do
      usuário do Windows (nem em comentário). O teste `config/__tests__/evidence-local-paths.test.ts` barra e diz só arquivo:linha;
      troque o caminho por um marcador (`<pasta temporária>`, `<repo>`).
- [ ] Log de evidência sem arquivo inteiro dentro. Teste que compara um arquivo com `toMatch` imprime o arquivo no log quando falha
      (V-44: o `export.sh` impresso trazia o padrão de credencial que o próprio `scripts/ops/export.sh` procura, e o pacote do projeto
      abortou). Prefira `toContain` com mensagem curta, ou limpe o log, e rode o grep de credenciais do `export.sh` em
      `docs/evidence` antes do commit.
- [ ] Regex nova com quantificador sobre grupo de alternativas que se sobrepõem tem teste de entrada longa com tempo limite (V-52).
- [ ] **Checklist de deploy** — vale para todo PR que mexa em `Dockerfile`, compose, script de deploy/backup ou biblioteca do sistema; a prova
      depende do tipo de mudança (e a §3.1 é percorrida em todos — V-58, V-59):
      · **imagem** (`Dockerfile`, biblioteca do sistema): log do smoke da imagem (`scripts/ci/docker-image-smoke.sh`) em `docs/evidence/<item>/`;
      · **script de deploy/backup**: ensaio com entrada vazia e com entrada malformada, de um jeito em que a falha da trava não mude nada em produção;
      · **compose**: os dois, se a mudança também mexer na imagem.
- [ ] Mudança de tela ou de e-mail tem captura (computador e celular) para o "sim" do dono. Sem esse "sim", não há merge.
- [ ] Um push só por rodada. Cada push dispara ~30 min de CI no PC do dono.
- [ ] Depois do push, peça a revisão independente: `infinity-reviewer` sempre, e `infinity-financial-review` quando tocar
      dinheiro, pedido, estoque ou webhook. Quem faz o merge é a coordenação, nunca o autor.

## 5. Se estiver em dúvida

Fique do lado seguro: bloqueie, reserve ou peça revisão humana. Registre a dúvida no PR e avise a coordenação. Decisão
fiscal, legal ou que gaste dinheiro do dono é sempre do dono.
