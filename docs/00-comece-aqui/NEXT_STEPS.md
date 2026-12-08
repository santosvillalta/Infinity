# NEXT STEPS — o que falta (24/10/2026)

> [Índice da documentação](../README.md) › **Comece aqui**

> Ordem aprovada pelo dono do projeto, atualizada em 24/10/2026 (a anterior, de 29/09, está no histórico do Git). Cada item é um
> bloco próprio: auditoria sem editar → plano → implementação → testes → CI verde → PR → merge pelas travas do
> [`START_HERE.md`](START_HERE.md) §10. Mudança de ordem só com aprovação explícita.
> Estado de partida: [`CURRENT_STATE.md`](CURRENT_STATE.md) (foto de hoje; a fila de PRs de outubro está no [diário](../08-historico/DIARIO_CURRENT_STATE.md)). Riscos citados:
> [`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md).

## O que já está feito (resumo)
R-37 e R-38 (cobrança e estorno com resultado ambíguo), Checkout Pro como única forma de pagamento (#9), R-71 (cookie de pedido),
trilho do orçamento, revisão do sistema inteiro (R-83 a R-104 corrigidos), bloqueios de produção na prontidão (#33), pedido sem conta,
painel de impacto (#59), lembrete de pagamento (#61). Entraram de 16 a 24/10: e-mails com a identidade da loja, aviso de venda e
alertas de segurança ao dono (#68, #64, #70); "Falar com o cliente" (#62, #79); 2FA no painel e plano de emergência (#69, #72); nota
fiscal à mão com declaração registrada pelo comando (#88, #98); Financeiro e Custos, pacote financeiro e kit com reserva das peças
(#63, #77, #78); backup cifrado fora do PC (#81); CI em partes paralelas (#84); Manual do dono (#75, #86); LGPD L1 a L4 (#94, #99,
#103, #102); "Entrar com o Google" pronto para ligar (#58, #100, #101); implantação do servidor de produção em fase 0, fechada ao
público (#104, #105). Lista completa: "CONCLUÍDO" em [`DIARIO_CURRENT_STATE.md`](../08-historico/DIARIO_CURRENT_STATE.md).

## ORDEM ATUAL APROVADA
1. **Fechar a fila de PRs abertos** (a lista viva é `gh pr list`; a fila de outubro está em [`DIARIO_CURRENT_STATE.md`](../08-historico/DIARIO_CURRENT_STATE.md) § "Fila de PRs abertos";
    a Infinity AI segue estacionada). Cada PR entra pelas travas do `START_HERE.md` §10: CI verde no SHA exato, revisão
   independente sem BLOQUEANTE ou ALTA, "sim" visual do dono quando há tela. Quem faz os merges é a coordenação.
2. **Fase 0 no servidor** (roteiro em [`IMPLANTACAO_SERVIDOR.md`](../07-lancamento/IMPLANTACAO_SERVIDOR.md) §12): trocar a senha inicial do
   administrador, **monitor externo do `/api/health`** (o VPS caiu duas vezes em 23/10 sem ninguém saber), dados da Empresa e políticas,
   Resend com domínio verificado (SPF/DKIM/DMARC), backup fora do servidor (R-04) e as decisões A, B e C do fim da instalação.
3. **Segurança do painel e das contas:** o código do 2FA, da reautenticação e do plano de emergência já está na `main` (#69, #72, #70);
   falta o dono ligar e usar na produção e proteger com 2FA as contas fora do site. Depois: revisão do threat model (R-28).
4. **LGPD (R-08):** publicar a política e ligar a limpeza por prazo (seção própria abaixo).
5. **Nota fiscal — decisão do dono de 15/10** (seção própria abaixo): lançar com a nota emitida à mão; a trava fiscal da prontidão e o
   R-39 já foram ajustados (#67, #88). Falta o dono declarar a decisão na prontidão (`pnpm ops:fiscal-declare`) e acompanhar o limite do MEI.
6. **Homologação real do Mercado Pago (R-06)** — o Checkout Pro é a única forma de pagamento. Antes, o dono roda o teste local com
   as contas de TESTE ([`RODAR_LOCAL.md`](RODAR_LOCAL.md)); a homologação real precisa de domínio público com HTTPS. Pix, cartão,
   webhook no domínio real, estorno parcial/total pelo painel do Mercado Pago e conciliação; prova dos contratos K1/K6
   (`CHECKOUT_PRO.md`); só então registrar `MP_HOMOLOGATED_AT`.
7. **Integrações reais e configuração de produção:** domínio e HTTPS, proxy e `CLIENT_IP_SOURCE` (R-01), e-mail real com Resend e
   SPF/DKIM/DMARC (R-07), segredos no cofre, dados legais (R-09), destino dos alertas e backup na prontidão.
8. **Hardening restante:** R-35, R-36, #418 e a segunda rodada de baixos (os LOW do RISK_REGISTER que ficarem abertos).
9. **Bateria final e revisão do sistema inteiro com o Fable 5.1**, na `main` com a fila já integrada (testes, banco, E2E, build,
   `pnpm ops:readiness`), o **relatório final** e o **Manual do dono** (guia em linguagem simples) — antes da produção interna. A bateria e a revisão valem para a `main`
   daquele momento: refazê-las se algo relevante entrar depois.
10. **Produção interna** (Fase 1 do [`PRODUCTION_ROLLOUT_PLAN.md`](../07-lancamento/PRODUCTION_ROLLOUT_PLAN.md)).
11. **Beta controlado** (Fase 2).
12. **Lançamento** (Fase 3). **Condição de infraestrutura:** *Authenticated Origin Pulls* com certificado próprio da zona no
    Cloudflare + nginx exigindo o certificado do cliente, antes de tirar a senha de porta
    ([`IMPLANTACAO_SERVIDOR.md`](../07-lancamento/IMPLANTACAO_SERVIDOR.md) §10).

## Dever de casa do dono (só ele pode fazer)
- **Mercado Pago:** criar as contas de TESTE (vendedor e comprador) para o teste local e, depois, a homologação com credenciais
  reais. Nunca colar token em conversa: ele vai só no `.env` do servidor.
- **Domínio, hospedagem e Resend:** o domínio (`infinityled.com.br`) e a hospedagem (Hostinger VPS, com Cloudflare na frente) já existem
  desde 23/10; falta configurar o e-mail real (Resend com SPF, DKIM e DMARC) e o monitor externo do `/api/health`.
- **Painel → Empresa:** preencher o **WhatsApp** e o **e-mail de contato**, o e-mail para avisos de venda e o e-mail dos alertas de
  segurança. Sem WhatsApp, os e-mails e a loja saem sem o número.
- **Dados reais dos produtos:** preço, estoque, fotos, peso e medidas (o sistema nunca inventa dado comercial para preencher
  layout; o frete depende de peso e medidas).
- **Google:** criar o cliente OAuth e entregar as credenciais ao servidor para ligar o "Entrar com o Google" (a chave nasce
  desligada), com a política de privacidade atualizada **antes** de religar o app com a chave ligada. Passo a passo:
  [`GUIA_ENTRAR_COM_O_GOOGLE.md`](../07-lancamento/GUIA_ENTRAR_COM_O_GOOGLE.md).
- **2FA nas contas fora do site:** GitHub, e-mail, Mercado Pago, domínio e hospedagem — quem pegar essas contas pega o site.
- **"Sim" visual** nos PRs com tela (e-mails, 2FA, alertas, Financeiro/Custos, Frete mais fácil, "Falar com o cliente").
- **Sebrae:** a pergunta sobre o momento do estorno no direito de arrependimento (vale F=2) e, se quiser, a confirmação da nota à mão.

## Anúncios do Google — medir as vendas (Arq 40, R-220; 17/11/2026)
Depois do merge, para o dono ligar (nesta ordem; guia passo a passo em [`GUIA_ANUNCIOS_GOOGLE.md`](../03-funcionalidades/GUIA_ANUNCIOS_GOOGLE.md)): (1) colar na Política de privacidade (Painel › Políticas) o texto `coordenacao\politicas\pronto-para-colar\privacidade-cookies-anuncios.txt`; (2) vincular Merchant Center ↔ Google Ads; (3) criar a conversão "Compra" no Google Ads e copiar o `AW-…` e o rótulo; (4) colar em Painel › Integrações › "Anúncios do Google" (pede o código do celular); (5) **conferir no Google Ads (guia, Parte D) que "conversões otimizadas" e "dados fornecidos pelo usuário" estão DESLIGADAS** e não criar listas de remarketing; (6) compra de teste e conferir no Google Ads (pode levar até 24 h) e, no Tag Assistant, que a página chega sem query. Desligar = botão "Desligar a medição" (sem código).

## NOTA FISCAL — decisão do dono (15/10/2026)
**"NF sim, é uma decisão minha."** O site lança com a **nota fiscal emitida à mão**, **sob pedido do cliente e sempre para comprador
CNPJ**; a NF-e automática (Etapa 27) vira **pós-lançamento**. É uma decisão do dono, **sem confirmação do Sebrae**; o dono acompanha
o limite do MEI. A trava `FISCAL` da prontidão passou a aceitar a declaração dessa decisão (`FISCAL_MANUAL_INVOICE_DECLARED_AT` e
`_BY`: data + responsável) e o risco R-39 foi para HIGH, pelo Arquiteto, no PR #67 (integrado) —
[`NF_EMITIDA_A_MAO.md`](../07-lancamento/NF_EMITIDA_A_MAO.md). O aviso "nota fiscal sob pedido" já está na loja (#35) e a pergunta ao
Sebrae sobre o momento do estorno no arrependimento continua aberta. Gate: `G-FISCAL` em
[`LAUNCH_READINESS.md`](../07-lancamento/LAUNCH_READINESS.md).
- **S-3 da revisão do #88 (fechado no PR do aviso):** o comando `pnpm ops:fiscal-declare` manda um **e-mail ao dono a cada declaração ou revogação** da nota à mão; falha de envio fica auditada e o `ops:security-audit` destaca o registro sem aviso ([`ALERTA_NF_A_MAO_EMAIL.md`](../05-seguranca/ALERTA_NF_A_MAO_EMAIL.md)). **Resíduos do S-3 (próximos PRs pequenos):**
  listar SEMPRE os registros fiscais sem aviso no `ops:security-audit`, sem depender da janela (24 h, 5 por ação); aviso gerado a partir do registro pela varredura de alertas (pegaria também o registro feito
  sem o comando e ganharia retry); alerta quando o destino dos alertas é trocado direto no banco; erro de banco ao ler o destino hoje aparece como "nenhum e-mail configurado" (as leituras de destino dos alertas engolem o erro); declaração forjada com data futura vira válida quando a data chega (só o relatório pega).
  Hoje a declaração aparece só no `pnpm ops:security-audit`. É um PR próprio, porque muda um e-mail e pede captura e o "sim" do dono
  ([`NF_EMITIDA_A_MAO.md`](../07-lancamento/NF_EMITIDA_A_MAO.md) §8).

## LGPD (R-08) — data-limite da política de privacidade
O texto da política ([`PRIVACIDADE_TEXTO_PARA_PUBLICAR.md`](../07-lancamento/PRIVACIDADE_TEXTO_PARA_PUBLICAR.md), PR #93) promete **prazos de guarda**
(conversas 2 anos, orçamento não fechado 12 meses, comprador sem conta 6 meses, pedido/nota até o fim do 5º ano) e, desde a publicação, a loja responde
a qualquer pedido de dados em até 15 dias. **Prazo legal (regra da coordenação, testada em `tests/db/lgpd-parte1.test.ts`):**
**Data-limite: PR-L2 e PR-L4 no ar até a data de publicação da política + 5 meses** (o primeiro prazo vence 6 meses depois; 1 mês de folga).
**Estado em 24/10/2026:** o exportar (PR-L1, #94), o anonimizar (PR-L2, #99), a tela "Seus dados e privacidade" com exclusão com carência de 7 dias
(PR-L3, #103) e a limpeza por prazo (PR-L4, #102, que nasce em **ensaio**) já estão na `main`; "no ar" quer dizer, para o PR-L4, **ligado**
(`PRIVACY_RETENTION=on`) dentro desse prazo. Quem publicar a política anota a data na linha abaixo; sem a data anotada, não se publica. Antes de
publicar, a coordenação confere a seção "Para acrescentar depois" do arquivo da política contra o código (as frases de apagar e de mandar cópia só
entram se o código as cumpre).
- Data de publicação da política: **ainda não publicada** → data-limite do PR-L2 e do PR-L4: **a definir na publicação (+ 5 meses)**.
- **PR-L4** (limpeza por prazo, #102; [`R-08_L4_GUARDA_E_REGISTRO.md`](../05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md) §8 e §10): o job nasce em **ensaio**
  (`PRIVACY_RETENTION`, só conta); conferido o `pnpm ops:privacy-retention --ensaio`, ligar `PRIVACY_RETENTION=on` **antes** da data-limite acima.
  **Perguntas para o CONTADOR (decisão do dono depois):** (1) qual data conta como "a venda" para guardar o pedido e a nota até o fim do 5º ano — a do
  pedido, a do pagamento, a da nota ou a do estorno? Até a resposta, o sistema usa a **mais tardia** de todas (lado seguro; M-1 da revisão do #102);
  (2) fotos e texto de devolução com estorno: apagar em 2 anos (D-6) ou guardar 5 com o pedido? (3) orçamento que virou pedido: anonimizar junto com
  o pedido no fim da guarda? Com o Google Drive como cofre, `BACKUP_KEEP_MONTHLY=11` (com 12 a prontidão bloqueia — a lixeira guarda ~30 dias).
  - **Detector de sobrescrita no S3 (antes de adotar a regra 330/30; R-139 item 12):** no backup diário, comparar cada cópia com o `LastModified`
    e a lista de versões (`ListBucketVersions`) e ALERTAR quando uma cópia antiga tiver versão mais nova que a data do nome — hoje nada avisa, e
    com a regra 330/30 a cópia boa sobrescrita só fica recuperável por 30 dias.
  - A conferência da pasta privada (amostra de anexos, documentos e etiquetas) passa com 1 arquivo achado em ~60 e só roda no início da rodada
    (a exclusão de arquivo do titular — `deleteSubjectFiles`, usada pela exclusão de conta do PR-L3 — já não conta "não existe" como apagado
    sem a pasta; R-08_L4 §13).
- **Pendências do PR-L1** (`pnpm ops:privacy-export`; revisão do #94, baixas que não entraram; R-08 §13.7):
  - pedir o e-mail por pergunta no terminal, e não como opção: hoje ele vai para o histórico do shell e para a lista de processos;
  - guarda de quem chama `buildPrivacyExport` e `quotesForDataSubject` (eles devolvem tudo por e-mail, sem prova), como a do R-71,
    restrita a `scripts/ops`. Uma rota futura que os importe viraria acesso a dado de outra pessoa;
  - recusar também pasta sincronizada com nuvem, nome curto 8.3 do Windows e as pastas de upload como saída;
  - conversas em lote: hoje um cadastro com milhares de conversas abre muitas consultas ao mesmo tempo.
- **PR-L2** (`pnpm ops:privacy-anonymize`, lápide, lista de fora e os dois restores; R-08 §14): depois do merge, a frase de apagar/anonimizar
  da seção "Para acrescentar depois" da política pode entrar, **sem** a carência de 7 dias (é do PR-L3). Riscos que ficam (R-08 §14.11):
  restore feito à mão sem a marca; lista de fora trocável por quem escreve no destino do backup; cupom sem limite por cliente no checkout
  sem conta (anterior ao PR); `--pedido` em texto livre; e-mail como opção no terminal (como no PR-L1). Registrados como R-138 (reservado pela
  coordenação).

## PÓS-LANÇAMENTO (backlog, decisões do dono)
Detalhes em [`POS_LANCAMENTO.md`](../07-lancamento/POS_LANCAMENTO.md): etiqueta de envio e rastreio integrados a vários serviços de frete
(Jadlog, Melhor Envio, Loggi, SEDEX/Correios), NF-e automática (Etapa 27, abaixo), "Entrar com a Apple" e a Infinity AI (estacionada).
Cada item vira um PR próprio quando o dono pedir.

## STAGE 27 — NF-e AUTOMÁTICA (pós-lançamento; diretrizes mantidas)
> A decisão do dono de 15/10 coloca a **emissão manual** no lançamento (seção "NOTA FISCAL" acima). Esta etapa, a NF-e automática,
> fica para depois do lançamento; as diretrizes abaixo continuam valendo quando ela for feita.

**Pesquisa normativa (antes de qualquer código, repetida na data da implementação):**
- pesquisar de novo TODA a legislação vigente na data; fontes prioritariamente oficiais: Portal da NF-e / ENCAT, Receita
  Federal, CGIBS, CONFAZ, legislação oficial, Notas Técnicas e Atos Técnicos;
- considerar também mudanças futuras oficialmente publicadas;
- classificar cada regra como **VIGENTE AGORA · PUBLICADA COM VIGÊNCIA FUTURA · CRONOGRAMA OFICIAL · NÃO CONFIRMADA**;
- regra NÃO CONFIRMADA **nunca** vira automação.

**Arquitetura:**
- arquitetura fiscal VERSIONADA (regras com vigência);
- snapshot fiscal IMUTÁVEL por emissão; NF-e antiga não muda quando regras futuras mudarem;
- NCM/CFOP/CEST/origem/tributação incertos ⇒ `NEEDS_REVIEW` (nunca chute);
- não usar IA para inventar classificação fiscal;
- preparar a transição IBS/CBS sem espalhar regras fiscais por Order/Checkout (módulo fiscal próprio, atrás de port/adapter
  do provedor emissor — padrão do projeto);
- emissão MANUAL primeiro; arquitetura pronta para automação futura.
- Ponto de partida já existente: requisito "Central Fiscal" em `DIARIO_PROJECT_CONTEXT.md` (§11r) e `order_documents` (download
  privado de DANFE/XML, hoje só com dados de teste).

**Sub-etapas:**
| Etapa | Escopo |
|---|---|
| 27A | pesquisa normativa + escolha do provedor emissor + arquitetura |
| 27B | emissão manual |
| 27C | Central Fiscal + XML/DANFE |
| 27D | cancelamento, devolução e emissões parciais |
| 27E | homologação + segurança + idempotência + falhas (mesmo rigor da 26C.3: resultado desconhecido nunca vira "falhou") |

A checagem `FISCAL` do `pnpm ops:readiness` já existe (exige a declaração da nota emitida à mão). Quando a STAGE 27 entrar, ela
passa a exigir a emissão configurada e homologada.

## Fora da ordem (não iniciar sem aprovação)
IA, recomendação, novos dashboards, redesign amplo, novos gateways/marketplaces, multi-tenant/SaaS.
