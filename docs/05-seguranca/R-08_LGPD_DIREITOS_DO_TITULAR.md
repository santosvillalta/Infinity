# R-08 — LGPD: direitos do titular, guarda e exclusão (DESENHO, sem código)

> 18/10/2026 · Arquiteto 2 · pedido da coordenação: "só DESENHO da LGPD (R-08) — o que a lei pede para uma loja MEI, o que já
> existe no código, o que falta, impacto, rollback e quais telas/textos vão precisar do 'sim' do dono; nada de código ainda".
> **Este documento não é parecer jurídico.** Os prazos e artigos abaixo foram conferidos em fontes públicas (lista no §10) e
> precisam ser confirmados pelo **advogado** (privacidade) e pelo **contador** (guarda fiscal) antes de virar texto da loja.

## 0. Resumo para o dono (em linguagem simples)

- A lei de dados (LGPD) vale para a loja, mesmo sendo MEI. Por ser **agente de pequeno porte**, a loja tem alívios: não precisa
  nomear um "encarregado" (DPO) e tem **prazo em dobro** para algumas respostas. Mas precisa: publicar a **política de
  privacidade**, ter um **canal** para o cliente pedir seus dados, e **responder** pedidos de acesso, correção e exclusão.
- Hoje o site **mostra** ao cliente com conta os dados, pedidos, endereços e conversas, e deixa **corrigir nome e telefone**. Ainda
  **não** tem: política publicada (a prontidão já bloqueia a abertura por isso), "baixar meus dados", "excluir minha conta",
  troca de e-mail, prazo de guarda para conversas, auditoria e orçamentos, nem um registro dos pedidos de privacidade.
- **Excluir não é apagar tudo.** Pedido e nota precisam ser guardados por cerca de 5 anos (fisco e defesa do consumidor). A
  proposta é **anonimizar o cadastro na hora** e **guardar o pedido trancado** até o prazo vencer. Depois disso, ele também é
  anonimizado.
- Proposta de ordem: **antes de abrir**, a política publicada, o canal de contato e um **procedimento manual** feito com dois
  comandos de terminal (exportar e anonimizar), com teste. **Depois de abrir**, os botões em "Minha conta" e a limpeza automática.
- O §8 lista o que é **decisão sua**. As telas e textos novos vão para aprovação com capturas, como sempre.

## 1. O que a lei pede (loja MEI = agente de tratamento de pequeno porte)

| Tema | Base | O que significa aqui |
|---|---|---|
| Bases legais | LGPD art. 7º | A compra usa **execução de contrato** (V). A nota e a guarda fiscal usam **obrigação legal** (II). Segurança e antifraude usam **legítimo interesse** (IX). A defesa em reclamação usa **exercício regular de direitos** (VI). Hoje nada depende de **consentimento**, porque a loja não faz marketing e não usa cookie de terceiro. |
| Transparência | art. 6º VI, art. 9º | Política de privacidade com: quais dados, para quê, com quem compartilha, por quanto tempo, quais direitos e como pedir. |
| Direitos do titular | art. 18 I–IX | **Confirmação** de que há dados; **acesso**; **correção**; **anonimização, bloqueio ou eliminação** do que for desnecessário ou excessivo; **portabilidade**; **eliminação** do que foi tratado com consentimento; **informação** sobre com quem compartilha; **revogação** do consentimento. É gratuito (art. 18 §5º). |
| Prazos de resposta | art. 19 | Confirmação ou acesso **simplificado: imediatamente**. Declaração **completa: até 15 dias**. O pequeno porte tem **prazo em dobro** para atender o titular (Res. CD/ANPD nº 2/2022), a confirmar com o advogado. **Recomendação: trabalhar com 15 dias** e deixar o dobro como folga. |
| Canal e encarregado | art. 41; Res. CD/ANPD nº 2/2022 | Pequeno porte **não precisa nomear encarregado**, mas precisa de um **canal de comunicação** com o titular (e para a ANPD). Nomear alguém é boa prática e atenua sanção. |
| Guarda depois do fim | art. 15 e 16 | Ao fim do tratamento, eliminar. Pode **conservar** para obrigação legal (I) ou de forma **anonimizada** (IV). |
| Segurança | art. 46; Res. 2/2022 | Medidas de segurança proporcionais. A resolução sugere uma **política simplificada de segurança da informação**; o projeto já tem a base em `SECURITY_BASELINE.md`. |
| Incidente | art. 48; Res. CD/ANPD nº 15/2024 | Comunicar ANPD e titulares em **3 dias úteis** quando houver risco ou dano relevante (em dobro para pequeno porte) e **registrar todo incidente por 5 anos**, mesmo os não comunicados. O passo a passo já está em `PLANO_DE_EMERGENCIA.md` §3.6; **falta o registro**. |
| Compartilhamento e exterior | art. 33 e 39 | Listar na política os **operadores** e quem decide por conta própria, e a transferência para fora do Brasil (§2.4). |
| Registros de acesso | Marco Civil (Lei 12.965/2014) art. 15 | Provedor de aplicação que é pessoa jurídica com fins econômicos guarda **IP + data/hora por 6 meses**, sob sigilo. Isso é um **mínimo**; guardar mais pede motivo. |
| Guarda fiscal | CTN art. 173 e 195 | Documentos da venda até o tributo prescrever: **5 anos contados do 1º dia do ano seguinte** ao da venda (conferir com o contador). |
| Consumidor | CDC art. 26 e 27 | Reclamação por vício: 30/90 dias. Reparação por fato do produto: **5 anos**. Por isso o pedido é guardado como defesa. |

**Não se aplica hoje:** dados sensíveis (art. 11; CPF não é sensível), dados de criança (art. 14), decisão automatizada sobre a
pessoa (art. 20) e marketing. O pequeno porte **perde os alívios** se fizer tratamento de **alto risco** (Res. 2/2022). Ponto para o
advogado: confirmar que a loja não se enquadra.

## 2. O que já existe no código (conferido na main afc7fb1)

### 2.1 Onde estão os dados pessoais

| Dado | Onde | Observação |
|---|---|---|
| Cadastro: nome, e-mail (único), telefone, CPF/CNPJ, razão social, hash da senha | `customers` (`prisma/schema.prisma`, `model Customer`) | `deletedAt` **existe** e o login e o cadastro **respeitam**. **Nada grava** esse campo. O e-mail de um registro com `deletedAt` fica preso: um cadastro novo com ele recebe a resposta neutra e não cria conta. |
| Comprador sem conta | `customers` com `isGuest = true` (`checkout.service.ts`) | Mesma tabela; vive para sempre. |
| Endereços salvos | `addresses` (cascata com o cliente) | O cliente **remove** em Minha conta → Meus dados. |
| Pedido | `orders.customerSnapshot` e `orders.shippingAddress` (JSON, foto do momento), `notesCustomer` | `orders.customer` é **Restrict**: o cliente com pedido não pode ser apagado. Isso está certo, porque o pedido precisa ficar. |
| Orçamento | `quotes` (nome, e-mail, telefone, documento, CEP), `quote_viewer_sessions` (e-mail) | O orçamento **vence** (job `expire-quotes`), mas **não é apagado**. |
| Atendimento e pós-venda | `support_messages.body` (texto livre), anexos e fotos no armazenamento privado (`storageKey`) | Sem prazo de guarda. |
| Sessões, códigos e tentativas | `customer_sessions` (hash), `customer_access_codes` (e-mail) | Os **erros** de código são expurgados em 2 dias (`purge-access-code-failures`). |
| Avisos por e-mail | `notification_deliveries` (só o código do erro, nunca o conteúdo) | |
| Auditoria | `audit_logs` (`ip`, `userAgent` e, em algumas ações, o **e-mail** no `after`: `auth.login.failed`, `email.sent.payment_reminder`) | **Sem expurgo** e sem trava de "só acrescenta". Serve de **prova** de dinheiro (estornos R-38) e da prova do backup (R-04), então **não pode ser apagada em bloco**. |
| Analytics | `analytics_events` (sessão pseudônima, cookie primário `infinity_sid`; termo de busca **saneado** em `meta.q`) | Sem IP e sem User-Agent bruto. Respeita **Sec-GPC/DNT** e é **expurgado em 13 meses** (`purgeOldEvents`). |
| Consentimento | `consents` (kind privacy/marketing/cookies, versão, IP) | **Tabela criada e nunca usada.** Não é bug: nada depende de consentimento hoje (§1). |
| Backups | `pg_dump` criptografado fora do servidor (R-04) | Retenção feita pelo app (padrão no Google Drive): **14 diários, 8 semanais e 12 mensais** (`retentionFromEnv`). No S3, quem decide é o ciclo de vida do bucket. Um dado apagado continua nos backups por até ~12 meses. |

### 2.2 Direitos que já funcionam (cliente com conta)

- **Acesso, na tela:** Minha conta mostra dados pessoais, endereços, pedidos (com documentos), conversas e segurança. **Não
  existe arquivo para baixar** (portabilidade).
- **Correção:** nome e telefone (`updateCustomerProfile`, com auditoria `customer.profile_updated`). Endereço: só remover. **E-mail
  não muda** ("exige fluxo com verificação"). **CPF/CNPJ** não muda pela conta. Está certo que a foto do pedido não mude.
- **Comprador sem conta:** vê o pedido pelo código no e-mail (R-87). Não tem outra tela.

### 2.3 O que já ajuda

- A coleta é mínima (`LAUNCH_READINESS.md` §Privacidade): nada desnecessário foi encontrado.
- A prontidão **bloqueia** a abertura sem a política de privacidade (`LEGAL_POLICIES`, hoje
  `[CONFIGURAR_POLITICA_PRIVACIDADE]`) e sem os dados da empresa (`LEGAL_COMPANY`).
- O checkout e o pedido de orçamento já **mostram o link** da política de privacidade.
- A conta nova **não herda** dados de compras sem conta (R-104), e o pedido de visitante só abre pelo código (R-71/R-87).
- A IA da loja (insights) recebe **produto e números agregados**, não cadastro de cliente (`src/modules/ai/context-builder.ts`).
  O insight de busca leva o texto digitado, **já saneado** antes de gravar (`src/modules/search/sanitize.ts`): e-mail, documento,
  telefone, números e links viram marcadores, e o texto fica com no máximo 80 caracteres. Sobra só o raro nome próprio digitado
  na busca (§3, G-9).

### 2.4 Com quem os dados saem (para a política)

| Quem | O que recebe | Papel provável (advogado confirma) | Fora do Brasil? |
|---|---|---|---|
| Mercado Pago | dados do pagamento e do comprador | controlador próprio no pagamento | a confirmar na política do Mercado Pago |
| Melhor Envio / transportadora | nome, endereço, telefone e documento da etiqueta | operador ou controlador próprio | não |
| Resend (e-mail) | e-mail e conteúdo do aviso | operador | **sim** (EUA) |
| Hospedagem e armazenamento (S3 ou Google Drive do backup) | tudo, criptografado no backup | operador | depende do provedor escolhido |
| Google (login com Google, se ligado) | o Google **envia** nome e e-mail | controlador próprio | sim |
| ViaCEP | só o CEP | — | não |
| Provedor de IA (Gemini) | nenhum dado de cliente; termos de busca já saneados e números agregados (G-9) | operador | sim |

## 3. O que falta (lacunas)

| # | Lacuna | Gravidade para abrir | Proposta |
|---|---|---|---|
| G-1 | **Política de privacidade** não publicada (placeholder) | **bloqueia** (já na prontidão) | Texto do dono **com o advogado**, a partir do roteiro do §7. A loja publica pela tela Políticas que já existe. |
| G-2 | **Canal do titular** não definido | alta | E-mail de privacidade (pode ser o `store.email`) na política e no rodapé. No atendimento, um assunto "Privacidade e meus dados". |
| G-3 | **Sem procedimento** para responder pedidos | alta (Fase 2 exige "procedimento manual escrito", `PRODUCTION_ROLLOUT_PLAN.md`) | Procedimento do §5 + dois comandos de terminal (§6, PR-L1 e PR-L2). |
| G-4 | **Portabilidade:** sem arquivo para baixar | média | Comando `ops:privacy-export` (Fase 2) → botão "Baixar meus dados" (Fase 3). |
| G-5 | **Correção** de e-mail e documento impossível pelo cliente | média | Fase 2: pedido pelo canal e correção pela equipe com auditoria. Fase 3: troca de e-mail com código **nos dois e-mails**. |
| G-6 | **Exclusão/anonimização** inexistente; `deletedAt` nunca gravado; o e-mail fica preso | **alta** | Anonimização em duas camadas (§4). |
| G-7 | **Guarda sem prazo:** auditoria (IP, e-mail), conversas e anexos, orçamentos, compradores sem conta sem pedido, carrinhos e códigos | média | Tabela de guarda (§4.3) + job de limpeza com teto por rodada (Fase 3). |
| G-8 | **Backup ressuscita** dado anonimizado numa restauração | **alta** (quando existir a exclusão) | **Lápide sem dado pessoal** (`privacy_tombstones`: id do cliente + data) reaplicada pelo `restore` antes de o app voltar. Política: "os backups expiram em até 12 meses". |
| G-9 | **IA** pode passar a receber dado de cliente sem ninguém notar (hoje não recebe; o termo de busca já é saneado) | baixa | Invariante na skill do revisor + teste: o contexto da IA nunca leva e-mail, telefone, documento, endereço ou texto de conversa, e o termo de busca só entra saneado. A política cita que buscas anônimas e saneadas podem ser analisadas por IA. **Não mexer nos PRs da IA (#15, #17, #19, #23)**; a regra entra quando eles forem revisados. |
| G-10 | **Cookies**: só essenciais e analytics primário com opt-out; a configuração `analytics.ga4_id` existe e **não é usada** | baixa | Informar na política. **Sem banner** enquanto não houver cookie de terceiro (decisão D-7). Se o GA4 for ligado, **antes** vem o banner com consentimento gravado em `consents`. |
| G-11 | **Registro de incidentes** (5 anos) inexistente | média | Modelo de registro em `PLANO_DE_EMERGENCIA.md` (o que, quando, dados, quem, se comunicou e por quê), guardado **fora do repositório**. |
| G-12 | **Registro dos pedidos do titular** inexistente (prova de prazo) | média | Fase 2: planilha do dono **fora do repositório** (tem dado pessoal). Fase 3: tabela `privacy_requests` no painel (tipo, data, prazo, resposta, quem respondeu). |
| G-13 | Visualização de dados de cliente no painel **não é auditada** | baixa | Avaliar depois: auditar só exportação e anonimização (que já serão auditadas), não cada tela. |

## 4. Desenho da exclusão (o ponto mais delicado)

### 4.1 Regra

"Excluir minha conta" = **anonimizar o cadastro na hora** + **trancar o que a lei manda guardar** + **anonimizar o resto quando
o prazo vencer**. Nada de dinheiro some: pedido, pagamento, estorno, devolução e auditoria **ficam** (base legal: obrigação
legal e exercício regular de direitos).

### 4.2 Pré-condições (do lado seguro; CLAUDE.md "dinheiro nunca é liberado sem prova")

A exclusão é **recusada**, com o motivo e sem apagar nada, e o pedido fica registrado para ser refeito, quando houver:

- pedido não entregue ou dentro do prazo de arrependimento ou troca (CDC art. 49 / R-103);
- pagamento ou estorno com resultado **desconhecido** ou processando (R-37/R-38), ou exceção de pagamento aberta;
- devolução, pós-venda ou conversa de atendimento **abertos**;
- chargeback ou disputa conhecida.

Identidade: só o próprio titular. Na conta, pede **código no e-mail** (o mesmo dos fluxos R-88) e depois a confirmação escrita.
Pelo canal (Fase 2), a equipe manda o código para o **e-mail cadastrado**. **Nunca** se pede foto de documento por e-mail.

### 4.3 O que acontece com cada dado

| Dado | Na exclusão | Depois |
|---|---|---|
| `customers`: nome, telefone, documento, razão social, senha, campos de cadastro pendente | nome → "Cliente removido"; o resto → nulo; `deletedAt` = agora | — |
| `customers.email` | trocado por `removido-<id>@anonimizado.invalid` (o domínio `.invalid` nunca entrega e-mail). **Libera o e-mail real** para uma conta nova, que não herda nada (R-104) | — |
| `addresses`, `carts`, `customer_sessions`, `customer_access_codes` do e-mail | apagados | — |
| `orders` (foto do cliente e do endereço), documentos do pedido, pagamentos, estornos, devoluções | **ficam**, fora da conta (que não existe mais); acesso só da equipe | anonimizados quando vencer a guarda fiscal (fim do 5º ano seguinte ao da venda, D-3) |
| `quotes` sem pedido | anonimizados | — |
| Conversas e anexos de atendimento/pós-venda **encerrados** | texto → "[removido a pedido do titular]"; anexos apagados do armazenamento (com lista de nova tentativa se o armazenamento falhar) | — |
| `audit_logs` | **ficam** (prova de dinheiro e de segurança). O e-mail no `after` das ações listadas no §2.1 é trocado pelo e-mail anonimizado | `ip`/`userAgent` de **toda** a auditoria limpos depois de 6 meses + folga (D-5) |
| `analytics_events` | nada (pseudônimo; o `orderId` aponta para um pedido já trancado) | expurgo de 13 meses (já existe) |
| `consents` | ficam (prova do que foi aceito) | junto com o cadastro |
| Backups | não dá para editar | lápide reaplicada na restauração (G-8); expiram em até 12 meses |
| Nova linha | auditoria `customer.anonymized` **sem dado pessoal** (id, data, quem pediu: titular ou equipe, canal) + lápide | — |

Tudo numa **transação** só (o armazenamento fica fora dela, com nova tentativa). **Idempotente**: anonimizar de novo um cliente
já anonimizado responde "já feito" e não cria outra linha.

### 4.4 Carência (decisão D-4)

Proposta: o pedido fica **pendente por 7 dias**, com e-mail "pedido de exclusão recebido; para cancelar, entre na conta". Depois
ele roda sozinho. Alternativa: na hora. A carência protege contra conta invadida e engano, e cabe com folga no prazo de resposta de 15 dias que este desenho adota.

### 4.5 Guarda automática (Fase 3, decisões D-3/D-5/D-6)

| O quê | Proposta de prazo |
|---|---|
| Pedido, pagamento, estorno, devolução, nota | fim do 5º ano seguinte ao da venda → anonimizar foto do cliente e endereço |
| Comprador sem conta **sem** pedido pago | 6 meses → anonimizar |
| Orçamento sem pedido | 12 meses depois de vencer → anonimizar |
| Conversa de atendimento sem pedido | 2 anos depois de encerrada → anonimizar texto e apagar anexos |
| IP e aparelho na auditoria | 6 meses (+30 dias de folga) → limpar |
| Analytics | 13 meses (já existe) |

O job tem **teto por rodada** e trava (como os outros em `src/jobs/runner.ts`) e **nunca** toca pedido com pagamento ou
estorno desconhecido.

## 5. Procedimento manual (Fase 2, antes dos botões)

1. Pedido chega pelo canal (e-mail de privacidade ou assunto "Privacidade" no atendimento). **Anotar no registro** (G-12): data,
   tipo e prazo (data + 15 dias).
2. **Confirmar identidade**: responder só para o **e-mail cadastrado**; se veio de outro e-mail, pedir que escreva do cadastrado
   ou mandar código para ele.
3. **Confirmação/acesso simplificado:** responder **na hora** que há dados e quais tipos.
4. **Acesso completo/portabilidade:** o técnico roda no servidor `pnpm ops:privacy-export --email "<e-mail>"` (PR-L1), que gera
   o arquivo do titular (JSON + resumo legível, **sem** hash de senha, token ou dado de outra pessoa). O dono envia o arquivo **só
   para o e-mail cadastrado**.
5. **Correção** (e-mail, documento): a equipe corrige pelo painel ou comando com auditoria. A foto do pedido não muda.
6. **Exclusão:** `pnpm ops:privacy-anonymize --email "<e-mail>"` (PR-L2), no terminal, com **SIM**, recusando pelas
   pré-condições do §4.2 e mostrando o que vai ficar guardado e por quê.
7. Responder ao titular dentro do prazo com o que foi feito e o que ficou guardado (e até quando). **Anotar a resposta.**

## 6. Plano de PRs (cada um com teste antes, análise de impacto, rollback e revisão independente)

| PR | O quê | Toca | Tela? |
|---|---|---|---|
| **PR-L0** | Política de privacidade (texto) + canal no rodapé + modelo do registro de incidentes | configuração da loja (texto do dono) e docs | **sim** (página de privacidade, rodapé) |
| **PR-L1** | `ops:privacy-export` (só leitura): arquivo do titular; testes de "não vaza dado de outra pessoa/segredo" | `src/modules/privacy/` novo, script | não |
| **PR-L2** | `ops:privacy-anonymize` + lápide + reaplicação no `restore` (G-8) + `customer.anonymized` | `customers`, `orders` (só leitura das pré-condições), backup/restore, **migration** (`privacy_tombstones`) | não |
| **PR-L3** | Minha conta: "Seus dados e privacidade" (baixar dados, excluir conta com carência, trocar e-mail com código nos dois e-mails) | storefront, e-mails novos | **sim** |
| **PR-L4** | Job de guarda (§4.5) + `privacy_requests` no painel | jobs, painel, migration | **sim** (painel) |

PR-L2 e PR-L4 mexem com **pedido e acesso**: passam por `infinity-reviewer` + `infinity-financial-review` +
`infinity-security-review`, com ensaio do rollback da migration num `_test`.

## 7. Roteiro da política de privacidade (o texto final é do dono com o advogado)

Quem é a loja (razão social, CNPJ, contato) · quais dados e de onde vêm (§2.1) · para que serve cada um e a base legal (§1) · com
quem compartilha e se sai do Brasil (§2.4) · cookies (sessão, carrinho, analytics próprio com opt-out por GPC/DNT) · por quanto
tempo guarda (§4.5, incluindo "backups expiram em até 12 meses") · direitos e **como pedir** (canal, prazo de 15 dias, gratuito) ·
segurança (em linhas gerais) · incidentes (como avisa) · mudanças na política (versão e data). **Não** prometer o que o sistema
ainda não faz (lição R-90/R-101): enquanto não houver o botão, a política diz "peça pelo canal".

## 8. Decisões do dono (precisam do "sim", uma a uma)

| # | Decisão | Recomendação |
|---|---|---|
| D-1 | Texto da política (com advogado) | usar o roteiro do §7 |
| D-2 | Canal do titular | e-mail da loja + assunto "Privacidade" no atendimento |
| D-3 | Guarda de pedidos | fim do 5º ano seguinte à venda (contador confirma) |
| D-4 | Carência da exclusão | 7 dias, com e-mail para cancelar |
| D-5 | Guarda de IP e aparelho | 6 meses + 30 dias |
| D-6 | Guarda de conversas, orçamentos e compradores sem conta | 2 anos / 12 meses / 6 meses (§4.5) |
| D-7 | Banner de cookies | não, enquanto não houver cookie de terceiro (advogado confirma) |
| D-8 | Nomear um responsável de privacidade (opcional para pequeno porte) | sim, o próprio dono, como boa prática |

**Telas e textos que vão precisar de captura e "sim":** página de privacidade e rodapé (PR-L0); "Seus dados e privacidade" em
Minha conta, confirmação de exclusão, aviso de carência e troca de e-mail (PR-L3); e-mails "pedido de exclusão recebido",
"exclusão concluída", "seus dados" e "e-mail trocado" (PR-L3); registro de pedidos no painel (PR-L4).

## 9. Impacto, falhas e rollback

**Impacto deste PR:** só documentação (este arquivo e um apontador na linha do R-08). Nenhum código, migration ou tela muda.

**Cenários de falha que os PRs seguintes precisam testar:** outra pessoa pede a exclusão (identidade só pelo e-mail cadastrado +
código; carência); clique duplo ou duas abas (idempotente, trava por cliente); exclusão com estorno desconhecido ou pedido aberto
(recusa, nada apagado); queda no meio (uma transação; armazenamento com nova tentativa); restauração de backup antigo (lápide
reaplicada **antes** de o app voltar); e-mail reutilizado (conta nova não herda, R-104); atacante usando a exclusão para apagar
rastro de fraude (pedido, pagamento e auditoria ficam); exportação com dado de outra pessoa (teste específico); IA recebendo dado
de cliente (G-9).

**Rollback:** deste PR, reverter o commit. Dos próximos: reverter o código e rodar o script de rollback da migration (ensaiado). A
anonimização é **irreversível por natureza**, e é isso que a lei pede. Por isso existe a carência (D-4), o SIM no terminal, as
pré-condições e o teste num banco `_test` antes do merge.

## 10. Fontes consultadas (conferir no texto oficial)

- Lei 13.709/2018 (LGPD), art. 6º, 7º, 9º, 11, 14–20, 33, 39, 41, 46, 48 e 52.
- Resolução CD/ANPD nº 2/2022 (pequeno porte: canal sem encarregado, prazo em dobro, política simplificada de segurança). Resumos:
  Demarest (https://www.demarest.com.br/conselho-diretor-aprova-regulamento-de-aplicacao-da-lgpd-para-agentes-de-tratamento-de-pequeno-porte/),
  Felsberg (https://www.felsberg.com.br/no-dia-internacional-da-protecao-de-dados-anpd-publica-nova-resolucao-que-regulamenta-a-aplicacao-da-lgpd-para-agentes-de-tratamento-de-pequeno-porte/).
- Resolução CD/ANPD nº 15/2024 (incidente: 3 dias úteis, registro por 5 anos). Resumos: Mattos Filho
  (https://www.mattosfilho.com.br/unico/regulamento-incidente-seguranca/), Cescon Barrieu
  (https://cesconbarrieu.com.br/anpd-aprova-o-regulamento-de-comunicacao-de-incidente-de-seguranca/).
- Lei 12.965/2014 (Marco Civil), art. 15 · CTN art. 173 e 195 · CDC art. 26, 27 e 49.
