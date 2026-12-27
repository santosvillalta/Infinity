# Manutenção mais curta no celular (R-228, Arq 43, 27/12/2026) — sem migration

> [Índice da documentação](../README.md) › [Funcionalidades](../README.md) › Manutenção no celular
> Pedido do dono (27/12/2026): "sim, aprovo o desenho da Manutenção e os arquivados separados". Brief da Coordenação 15: `coordenacao/briefs/manutencao-pr.md`.
> Desenho aprovado: `coordenacao/portfolio/2026-12-27-celular-manutencao/processo/manutencao-*.png`. Antes: `.../antes/manutencao-390.png` e `-1366.png`.
> Escrito **antes do código** (CLAUDE.md): impacto, falhas e volta; os testes nascem falhando e o código vem depois.
> Complementa [`TRABALHOS_E_MANUTENCAO.md`](TRABALHOS_E_MANUTENCAO.md) §10, §13 e §14 (R-225/R-226).

## 1. O problema

No celular a página `/manutencao` tinha mais de 9 mil pixels de altura (em 390 px): cinco passos, dois cartões, três pacotes, a lista "Todos os pacotes incluem", cinco consertos e onze perguntas, todos abertos, e o formulário (`#solicitar`) ficava no meio. Quem chega para pedir conserto não encontrava o formulário sem rolar muito.

## 2. O que muda (a mesma página, só a apresentação)

**Ordem nova** (celular e computador; o HTML segue a mesma ordem, então teclado e leitor de tela também): abertura → **Antes e depois** → sintomas → **formulário (`#solicitar`)** → Como funciona → Duas formas → Pacotes → O que a gente conserta → Para qualquer negócio → Guias (se houver) → Perguntas → chamada final.

**Antes e depois** (`#trabalhos`), com o cartão pequeno do R-226 (`ProjectCard`):
- 2 colunas no celular e 4 no computador; só **a partir do 2º conserto publicado** (com 1, ele já é a capa da abertura; com 0, a seção não existe).
- **4** no celular e **8** no computador; depois o botão **"Ver mais consertos"** mostra mais 8 por vez. Ao mostrar, o foco vai ao **1º cartão novo** (revisão r262 B-2; o mesmo vale para "Ver mais projetos" em `/trabalhos`).
- O link "Ver os projetos da Infinity" leva a **Projetos** (`/trabalhos`); instalação não é conserto.
- Vídeo não baixa na lista: o cartão mostra só a capa (R-226).

**Celular: `<details>`** (todo o texto continua no HTML, para o Google e para quem usa leitor de tela): cada passo de **Como funciona**; **Reparo avulso**; cada **pacote** (nome e público ficam à vista; preço sob consulta, itens e "Pedir proposta" ficam dentro); **Todos os pacotes incluem** (a lista, a garantia e o "Não inclui" ficam dentro); **Formas de atendimento**; cada item de **O que a gente conserta**. Perguntas frequentes já eram `<details>`.

**Computador (768 px em diante): tudo aberto**, sem `<details>` fechado e sem linha de "abrir/fechar": o cartão de sempre. Mesma marcação, duas aparências: `::details-content` com `content-visibility: visible` e, para navegadores sem esse recurso, um pequeno `CollapseController` que abre todos no computador (o conteúdo já está visível, então não há pulo de layout).

**Âncoras:** `#solicitar`, `#pacotes` e `#trabalhos` continuam; abrir `/manutencao#pacotes` (ou tocar em "Ver os pacotes") **abre os pacotes** antes de rolar, para mostrar o que o link promete.

**Muda no texto (só isto):** o cartão pequeno do "Antes e depois" mostra capa, tipo e nome; o **problema e a solução de cada conserto ficam só na página do trabalho** (decisão do cartão aprovado no R-226), e a frase de abertura da seção foi trocada.

**Não muda:** os demais textos (`config/maintenance-page.ts`), pacotes e garantia (painel), formulário (`MaintenanceWizard`: comportamento, rascunho, envio), JSON-LD de serviço e de perguntas, SEO, feed, preço, produto. Sem migration.

## 3. Somar da revisão r262 (Arq 56, #262)

- **B-1** — `/manutencao/trabalhos/<slug>` de **reparo** marca "Manutenção" no menu do topo (antes marcava "Projetos"); tipo que não é manutenção segue em Projetos. O cabeçalho é de cliente e só vê o endereço, então a página do trabalho informa a seção (`NavSectionHint`); sem a dica (e no HTML do servidor) a rota fica neutra, sem destacar o item errado.
- **B-2** — foco no 1º cartão novo depois de "Ver mais projetos" e "Ver mais consertos" (o botão some na última página e o foco se perdia no `<body>`).
- **B-3** — R-225 e R-226 no `RISK_REGISTER.md` ganham a 6ª coluna ("Próxima ação"); R-228 entra com as 6.
- **N-1** — o "Ver todos os trabalhos" do início passa a dizer "Ver todos os projetos" (visual igual).
- **N-3** — teste da trilha do reparo (Início › Manutenção › Trabalho) e do menu.
- **N-5** — `RESERVAS.md` deixa de dizer que `20261222140000` está fora da `main` (entrou com o #261, `cf625029`).

## 4. Análise de impacto

| Área | Impacto |
|---|---|
| Dinheiro, pedido, estoque, pagamento, acesso, dados pessoais | **Nenhum.** Só apresentação de página pública, sem gravar nada. |
| Banco | Nenhuma migration; nenhuma leitura nova (a página lê as mesmas consultas de antes). |
| Google | Todo o texto continua no HTML (dentro de `<details>` fechado ainda é indexado); H1, títulos, JSON-LD de serviço e de perguntas idênticos; `canonical` igual. A ordem das seções muda: o formulário sobe e os "antes e depois" ficam logo abaixo da abertura. |
| Formulário | Idêntico (`MaintenanceWizard` não é tocado; `#solicitar` só muda de posição). |
| Desempenho/CLS | Sem vídeo na lista; capas só com `loading="lazy"` depois das 4 primeiras; `<details>` fechado e cartões com proporção fixa (4:5), então nada pula. |
| Acessibilidade | Resumo com alvo de toque ≥ 44 px (`min-h-14`), `<summary>` nativo (Enter/Espaço), sem depender de passar o mouse; no computador o resumo sai da ordem do Tab. |
| Outras telas | Menu do topo e dois botões "Ver mais" (revisão r262). Links de e-mails e de outras telas para `/manutencao#solicitar`, `#pacotes`, `#trabalhos` seguem valendo. |

## 5. Cenários de falha

| Cenário | Comportamento |
|---|---|
| JavaScript não carrega | Celular: `<details>` nativos abrem ao tocar. Computador: conteúdo visível por CSS (nos navegadores que têm `::details-content`). "Ver mais consertos" sem JavaScript: os cartões extras ficam visíveis (`<noscript>`), sem botão. |
| Hidratação lenta e toque em `#pacotes` | O navegador já rola até o título; os pacotes abrem quando o JavaScript chega (um pulo só, no celular, e só nesse caso). |
| Navegador sem `::details-content` (mais antigo) no computador | O `CollapseController` abre todos ao montar: nada fica fechado. Sem JavaScript nesse navegador o resumo aceita clique (só o `@supports` o trava), então dá para abrir. |
| Endereço com `#` malformado (`#%`, `#100%`) | `hashTargetId` devolve nenhum destino: a página abre normal, sem abrir nada (r264 B-1). |
| Imprimir | Todos os blocos saem com o conteúdo (`@media print` e, sem `::details-content`, o controlador abre antes de imprimir e devolve o estado depois) (r264 B-2). |
| Leitor de tela no computador | O controlador abre os blocos em todo navegador, então nenhum bloco aberto é anunciado como "recolhido" (r264 B-3). |
| 0 consertos | Sem seção "Antes e depois"; a abertura mostra a ilustração do painel. |
| 1 conserto | Ele é a capa da abertura; sem a seção. |
| 2 consertos | Seção com 2 cartões, sem botão. |
| 4, 5, 8, 9 e 10 consertos | Celular: 4 visíveis e botão a partir do 5º; computador: 8 visíveis e botão a partir do 9º. |
| Muitos consertos | Cada clique mostra mais 8; o foco vai ao 1º cartão novo; o botão some quando acabaram. |
| Conserto sem foto nem vídeo | Ilustração do painel (`LedPanelArt`), como no R-226. |
| Sem pacotes publicados | Sem a seção de pacotes (como hoje); a chamada leva ao WhatsApp. |
| Sem WhatsApp configurado | "Falar com a equipe" → página de contato (como hoje). |
| Sem guias publicados | O bloco de guias não existe (como hoje). |
| Girar o celular / mudar a largura | A aparência troca em 768 px; o que o cliente abriu continua aberto. |
| Movimento reduzido | Nenhuma animação nova; as rolagens do "Ver mais" não animam. |
| Leitor de tela | Mesma ordem do HTML; estado aberto/fechado anunciado pelo `<details>`. |

## 6. Volta (rollback)

Reverter o PR e publicar de novo. Sem migration e sem dado gravado: nada a desfazer no banco. As âncoras antigas continuam existindo na versão anterior. O `RISK_REGISTER.md` e o `RESERVAS.md` voltam junto.

## 7. Testes (nasceram falhando, antes do código)

- `src/components/store/__tests__/manutencao-celular.test.ts`: ordem das seções, textos e âncoras ainda na página, JSON-LD intacto, `Collapse` fechado no HTML, `MaintenanceCases` com 0/1/2/4/8/10 itens, CSS de 768 px, `CollapseController`.
- `src/components/store/__tests__/nav-trilha-reparo.test.ts`: menu (B-1) e trilha do reparo (N-3).
- `src/components/store/__tests__/ver-mais-foco.test.ts`: foco no 1º cartão novo (B-2) em Projetos e em Manutenção.
- `src/components/store/__tests__/registros-r228.test.ts`: R-225/R-226/R-228 com 6 colunas, `RESERVAS.md` (N-5), "Ver todos os projetos" (N-1).
- E2E (`tests/e2e/manutencao-celular.spec.ts`, no CI e rodado localmente antes do envio): ordem das seções, tudo fechado/aberto por largura, `#pacotes` abre os pacotes, formulário e Projetos.

## 8. Fotos

`coordenacao/portfolio/2026-12-27-celular-manutencao/depois-manutencao/` (390 e 1366 px, claro e escuro).

## 9. Decisões pequenas (o dono dormia; escolhido o caminho mais seguro, para a revisão conferir)

- **Os textos que o desenho escondia no celular continuam no HTML** (exceção: problema e solução de cada conserto, que saíram da `/manutencao` e ficam na página do trabalho, por causa do cartão pequeno). O que o desenho escondia no celular continua no HTML: a descrição de cada sintoma (`hidden sm:block`), a lista de frequências do cartão "Manutenção preventiva" (`max-md:hidden`; as mesmas frequências estão dentro de cada pacote) e o texto longo do link "É isso? Descrever o problema" (só `sr-only` no celular, então o leitor de tela lê inteiro).
- **"Formas de atendimento"** ganhou uma linha própria recolhida no celular (o desenho a omitia; o pedido manda deixá-la dentro do que abre). No computador o título fica só para leitor de tela e a lista aparece como antes, em cima.
- **"Reparo avulso" vem antes da "Manutenção preventiva" também no celular** (o `max-lg:order-2` saiu: a ordem visual agora é a do HTML, como no desenho).
- **O 1º conserto repete** no "Antes e depois" (já é a capa da abertura): o desenho aprovado mostra assim. Com 1 conserto sem antes/depois (sem capa na abertura) a seção aparece para ele não sumir (`showBeforeAfter(…, heroShown)`).
- **Só as 2 primeiras capas carregam já** (`position={i + 2}` no `ProjectCard`): a abertura continua sendo a imagem principal; as demais são `lazy`, e as escondidas não baixam nada.
- **`#pacotes` abre só os pacotes** (os 3 cartões); "Todos os pacotes incluem" e "Formas de atendimento" ficam como o visitante deixou.
- **Botões dentro dos pacotes** ("Pedir proposta") não ficam alinhados no pé do cartão no computador (um `<details>` não aceita `flex` com segurança entre navegadores). Visual aprovado em foto; sem efeito em função.
- **Teste de tempo:** a navegação para `#pacotes` *antes* de a página hidratar perde o `#` (comportamento do Next, o mesmo de antes); quem abre o endereço direto, ou toca no botão depois de carregar, tem os pacotes abertos.
- `.claude/settings.json` do repositório chama `graphify hook-guard search`/`read` **sem `--strict`**: avisado à Coordenação, não alterado aqui.

## 10. Conferência feita antes do envio (27/12/2026)

- `docs/evidence/R-228/antes-da-mudanca.txt`: os 4 arquivos de teste novos **falhando** antes do código; `depois-da-mudanca.txt`: os mesmos passando.
- Unitários de `src/components`, `src/modules/seo`, `src/modules/guides` e `src/modules/portfolio`: todos passam, exceto os que precisam de banco (`DATABASE_URL`; rodam no CI).
- Tipos e lint dos arquivos tocados: sem erro. (O `tsc` do repositório inteiro acusa erros de `partners`/`pedidos` por cliente do Prisma desatualizado na minha pasta: não são deste PR.)
- E2E contra banco de teste próprio (`127.0.0.1`, removido no fim): `manutencao-celular.spec.ts` (novo, 7), `manutencao.spec.ts` (formulário, 11) e `trabalhos.spec.ts` + `trabalhos-sem-h264.spec.ts` (6): todos passam.
- Fotos em `coordenacao/portfolio/2026-12-27-celular-manutencao/depois-manutencao/` (390 e 1366, claro e escuro, com 10 consertos de teste só no banco de teste).
