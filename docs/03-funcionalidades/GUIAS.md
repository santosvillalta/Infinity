# Guias para o Google, editáveis no painel: plano e textos

> [Índice da documentação](../README.md) › **Funcionalidades**

**Situação em 27/12/2026:** nada publicado na loja. O **PR A** (base e páginas) está no ar (`faf59139`, #261); o **PR B** (tela "Guias" do painel) está na `main` (`e4b91d2d`, #266), falta instalar;
sem migration, revisão independente e de segurança feita (r266 e r266b). O dono aprovou o desenho das páginas, a tela "Guias" do painel e o botão do
WhatsApp do guia 2 ("sim, aprovo o menu novo e a tela Guias", resposta à coordenação). Com o menu novo do painel, a tela fica em
*Páginas do site › Guias* (onde o plano abaixo diz *Loja e empresa › Guias*). As imagens citadas ficam no portfólio da coordenação, fora do repositório.
As perguntas 1 a 7 do fim continuam sem resposta: viram a conferência "Confira antes de publicar".

## Plano

Plano aprovado, como foi escrito antes do código. Pedido do dono: "tudo tem que ser editavel por mim na pagina de adm".
O desenho das páginas públicas continua o aprovado (`imagens/`). O desenho da tela do painel está em `imagens-painel/`.

### O que o dono ganha
Tela **Guias** no painel (*Loja e empresa › Guias*):
- Lista: publicado ou rascunho, ordem, "Ver na loja", "Tirar do ar", "Arquivar", "Novo guia".
- Editor por blocos prontos, sem HTML: subtítulo, parágrafo, lista, tabela, aviso, chamada com botão, links, desenho dos pontos.
- Todo texto da página, o título e a descrição do Google (com contador), o endereço e onde o guia aparece.
- Tela **Textos**: abertura da lista, bloco da Manutenção, linhas das categorias, rodapé e rótulos fixos ("Resposta curta", "Ler o guia").
- Prévia ao vivo (celular e computador, claro e escuro) com os mesmos componentes da loja.

**Salvar rascunho nunca muda a loja. Só "Publicar" muda.** Vale também para um guia que já está no ar.

### Banco (migration `20261222140000_guides`, só tabelas novas)
| Tabela | Guarda |
|---|---|
| `guides` | endereço no ar, situação (rascunho, publicado, arquivado), ordem, `draft` (JSON), `published` (JSON), `version`, quem e quando |
| `guide_old_slugs` | endereço antigo → guia (molde `slug_redirects`, sem mexer nessa tabela) |

Os textos curtos ficam em `settings` (`guides.texts`, molde dos pacotes de manutenção): enquanto não salvos, valem os do desenho aprovado.

### Regras
| Tema | Como |
|---|---|
| Permissão no servidor | **`settings.write`** (já existe, só o Administrador; é a das políticas e dos pacotes). Conferida no service, na rota `/admin/guias` e no menu. Sem permissão nova |
| Código do aplicativo | Pedido em **Publicar** e em salvar os Textos (mesma regra das políticas; vale 5 min). Rascunho, ordem e "Tirar do ar" não pedem |
| Auditoria | Criar, salvar, publicar, tirar do ar, arquivar, ordenar e textos: antes e depois, na mesma transação |
| Validação (Zod) | título ≤ 90; endereço ≤ 80 (`a-z0-9-`); Google ≤ 60 e ≤ 155; resposta ≤ 500; ≤ 40 blocos; parágrafo ≤ 1.200; tabela ≤ 6 × 15; ≤ 12 links; ≤ 50 guias |
| Sem HTML | Texto é desenhado como texto; marcas como `<a` ou `</` são recusadas. Só `*negrito*` e `` `código` ``. JSON-LD já troca `<` (`json-ld.tsx`) |
| Links | **Não existe campo de endereço livre.** Escolhe-se numa lista: categoria, produto, outro guia, Manutenção ou o WhatsApp da loja (número da configuração). Guardado por identificador; alvo fora do ar = o link some |
| Duas abas | `version` no guia e nos textos: quem salvar por último recebe "alterado em outra aba, recarregue". Nada é sobrescrito |
| Troca de endereço | Vale ao publicar; o antigo redireciona de forma permanente (o `permanentRedirect` do Next responde 308, que o Google trata como 301) |
| Formulário (R-222) | `useKeepForm(true)`; blocos no estado do React; aviso antes de sair com alteração não salva |
| Cache | Publicar, tirar do ar, ordenar e textos: `revalidatePath` de `/guias`, `/manutencao`, `/c/[slug]` e do layout da loja (rodapé) |
| Sem guia publicado | Sem link no rodapé, na Manutenção e nas categorias; fora do sitemap; `/guias` = 404 |
| Loja fechada | `robotsMeta` e `buildSitemap` como as outras páginas |
| Perguntas P1 a P7 | Viram **"Confira antes de publicar"** em cada rascunho. O servidor recusa publicar com item sem marcar. P1 e P6 têm o botão "Acrescentar a frase" |
| Preço, estoque, frete | Se o texto falar em "R$", "estoque" ou "frete grátis", o editor avisa (Merchant Center em análise) |

### Os 3 rascunhos em produção (3 linhas)
1. A própria migration insere os 3 como **rascunho**, com identificador fixo e `ON CONFLICT DO NOTHING`.
2. Migration roda uma vez só: um deploy novo nunca grava por cima do que o dono editou.
3. Nenhum seed em produção; os links das peças são achados pelo endereço e, se o produto não existir, ficam de fora.

### Dois PRs, nesta ordem
1. **PR A, base e páginas:** migration com os 3 rascunhos, validação, leitura pública, `/guias`, `/guias/[slug]`, redirecionamento, links e sitemap. Na loja não aparece **nada** (tudo é rascunho). Registra R-224 e o carimbo em `RESERVAS.md`.
2. **PR B, painel:** tela, editor, prévia, publicar. Só depois dele o dono consegue pôr um guia no ar.

Cada um com revisão independente (B também com a revisão de segurança), documentos e graphify.

### Impacto e volta
- **Muda:** duas tabelas novas; uma leitura a mais em Manutenção, categorias, rodapé e sitemap. Se essa leitura falhar, a página abre sem o link.
- **Não muda:** feed, JSON-LD de produto, preço, título de produto, políticas. Na página de produto, só o rodapé ganha "Guias" (quando houver guia publicado).
- **R-224:** conta invadida publicar texto falso (ex.: chave Pix) → só Administrador com 2FA, código ao publicar, sem link livre, auditoria. Texto técnico errado → conferência do dono. Edição perdida → `version`.
- **Volta:** reverter só o código não basta (ver "Volta" no PR A, abaixo). O `.down.sql` apaga as tabelas e a linha em `_prisma_migrations`, **e apaga os textos do dono**: exportar `guides` antes. Ensaio ida, volta e ida em banco `_test`.

### Testes (antes do código)
- Atendimento, estoque e financeiro são recusados; rascunho não aparece na loja nem no sitemap.
- Publicar com item sem conferir, com versão velha, com HTML ou acima do limite: recusa.
- Clique duplo em Publicar e resposta perdida: uma publicação só, sem erro na loja.
- Duas abas; troca de endereço (antigo redireciona, guia fora do ar = 404); produto desativado depois de publicado (link some).
- JSON estragado no banco: o guia some, a categoria continua abrindo.
- E2E no CI, 390 e 1366: editar, publicar, ver na loja.

### Para a coordenação confirmar
1. Publicar pede o código do aplicativo (recomendo; é um clique quando o código foi digitado há menos de 5 min).
2. Dois PRs, A e depois B.

### Uma mudança no desenho aprovado (pede um "sim" próprio)
Guia 2, bloco "Não achou o código?": ganhou o botão **"Mandar a foto pelo WhatsApp"** (número da configuração da loja). Fotos: `imagens/guia-qual-ci-botao-*.png`. No editor é um bloco "Chamada com botão"; o dono pode trocar para Manutenção.

## PR A: base e páginas (escrito antes do código, 22/12/2026)

**O que muda.** Duas tabelas novas (`guides`, `guide_old_slugs`) pela migration `20261222140000_guides`, que insere os 3 guias como
**rascunho**; validação; leitura pública; `/guias` e `/guias/[slug]`; redirecionamento de endereço antigo; links no rodapé, na Manutenção e
nas categorias; sitemap. Sem tela de painel, sem ação de escrita e sem permissão nova (vêm no PR B).

**Impacto.** Enquanto nada estiver publicado a loja fica igual: `/guias` responde 404, sem link e fora do sitemap. Somam-se leituras pequenas
em toda página da loja (rodapé), na Manutenção, nas categorias e no sitemap. Feed, JSON-LD de produto, preço, estoque, título de produto e
políticas não mudam.

**Cenários de falha.**
| Cenário | Resultado esperado |
|---|---|
| Tabela fora do ar ou leitura com erro | Rodapé, Manutenção e categoria abrem sem o link; o sitemap sai sem os guias; a página do próprio guia dá erro temporário (nunca um 404 falso para o Google) |
| JSON estragado ou fora dos limites em `published` | Aquele guia some (404, sem link, fora do sitemap); o resto continua |
| Rascunho ou arquivado | Nunca aparece: toda leitura pública exige situação "publicado" |
| Produto, categoria ou guia de destino fora do ar | O link some; o texto continua |
| Endereço trocado | O antigo redireciona de forma permanente só se o guia estiver no ar; senão 404 |
| Texto com marcação HTML | A validação recusa; a tela desenha tudo como texto |
| Migration repetida ou rascunho já editado | `ON CONFLICT DO NOTHING`: nada é sobrescrito |
| Pedido de publicar com item sem conferir | A regra de publicação recusa (a ação fica no PR B) |

**Volta.** Voltar só o código **não** basta: o `infinity-atualizar <commit anterior>` recusa enquanto o banco tiver migration que aquele commit
não conhece. Ordem: cópia do banco, exportar os guias, parar `app`, `worker` e `backup`, rodar
`docs/rollback/20261222140000_guides.down.sql` (**apaga os textos dos guias**) e então `infinity-atualizar`. Exportar:

```sh
infinity-compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --data-only --column-inserts -t guides -t guide_old_slugs' > guias-antes-da-volta.sql
```

Restaurar depois de instalar de novo exige **atualizar** as linhas, não inserir: a migration recria os 3 guias com os mesmos identificadores.
Ensaio ida, volta e ida: `tests/db/guides.test.ts` (num banco descartável terminado em `_test`, no CI).

## PR B: tela do painel (escrito antes do código, 27/12/2026)

**O que muda.** `/admin/guias` (lista, arquivados, ordem), `/admin/guias/[id]` (editor por blocos com prévia) e `/admin/guias/textos`;
`guides.service.ts` (única porta de escrita); ações do painel; item "Guias" no menu (grupo "Páginas do site"). **Sem migration, sem seed,
sem permissão nova, sem dependência nova.** Campos novos, todos opcionais, dentro do JSON que já existe: em cada item da conferência a
resposta (`answer` "sim" ou "nao", quem, quando e `seen`, a marca do texto respondido) e, no guia, `maintenance` (mostrar na página de Manutenção; ausente = sim). Um guia já
gravado continua sendo lido.

**Impacto na loja.** Nada muda até o dono tocar em "Publicar". A partir daí: o guia aparece em `/guias`, no sitemap, no rodapé e nos lugares
escolhidos. A Manutenção passa a respeitar o "mostrar na Manutenção" de cada guia. A função que transforma o destino de um botão em endereço
sai de `guides.public-repo.ts` para o modelo, para a prévia do painel usar a mesma regra. Feed, JSON-LD de produto, preço, estoque, título de
produto e políticas não mudam.

**Regras que o servidor cumpre (não a tela).**
| Regra | Como |
|---|---|
| Quem pode | `settings.write` em toda leitura e escrita do service, em cada página e no menu |
| Código do aplicativo | Publicar e salvar Textos (`requireStepUp` na ação, antes do service). Rascunho, resposta da conferência, ordem, tirar do ar e arquivar não pedem |
| Conferência (P1 a P7) | A lista de perguntas é **sempre a gravada no banco**; o que o navegador mandar em `checks` é ignorado. Publica só com todas em "sim". "Não" ou sem resposta seguram. Fica gravado quem respondeu e quando |
| Resposta e texto (r266) | Responder grava também o texto da tela no rascunho (a loja não muda). Item com frase opcional: a frase que entra ou sai **apaga a resposta**. Nos outros, a tela avisa "O texto mudou depois desta resposta", sem travar |
| Duas abas | Toda escrita manda a `version` que a tela abriu; diferente = recusa, sem apagar o que está digitado. Textos usam a data da última gravação |
| Rascunho | Pode ficar incompleto; publicar exige tudo preenchido e dentro dos limites. HTML e limites máximos valem sempre |
| Endereço | Repetido, ou antigo de outro guia: recusa com o nome do guia. Só muda na loja ao publicar; o antigo passa a redirecionar |
| Limite | 50 guias fora do arquivo |
| Categoria nos Textos | Gravada por identificador, não por endereço |
| Auditoria | Toda escrita, na mesma transação |

**Cenários de falha.**
| Cenário | Resultado esperado |
|---|---|
| Clique duplo em Publicar, ou resposta perdida e novo envio | A segunda é recusada por versão ("recarregue"); uma publicação só, um registro na auditoria |
| Duas abas editando | A segunda não grava; o texto digitado continua na tela |
| Envio adulterado (sem `checks`, ou com tudo marcado) | Recusado: valem as respostas do banco |
| Atendimento, estoque ou financeiro chamando a ação | Recusado pela permissão, antes de pedir código |
| Publicar sem o código, ou com código errado | Nada é gravado |
| Falha no meio (banco cai) | A transação volta inteira: nem rascunho, nem publicado, nem auditoria |
| Destino fora do ar ou link sem destino | A loja e a prévia escondem o link; o editor avisa |
| Rascunho estragado no banco | A tela avisa e não deixa gravar por cima |
| Painel atualizado, ou sessão vencida, com a tela aberta | Aparece o mesmo aviso "Não deu para enviar". Sessão vencida: entrar no painel em outra aba e tentar de novo (lido no código, não provado). Painel atualizado: só recarregar resolve, por isso o aviso manda copiar o texto antes |
| Sair com mudança não salva | Aviso do navegador e confirmação nos links do painel (editor e Textos) |
| Internet cai ao salvar, responder ou publicar | A tela avisa "Não deu para enviar" e o que foi digitado continua. Erro ao responder um item aparece dentro do item. Se o servidor gravou e só a resposta se perdeu, o novo envio é recusado por versão |
| Enter (ou "Ir" no celular) no campo do código | Publica; não cai no "Salvar rascunho" |

**Riscos aceitos e limites.** Fora a frase opcional, a resposta da conferência continua valendo se o texto mudar depois (a tela avisa; quem muda o texto é o
mesmo Administrador que respondeu, publicar pede o código e a auditoria guarda tudo). Apertar a validação no futuro pode tirar do ar um guia já
publicado (o guia inválido some da loja): mudança de limite precisa conferir o que está publicado. O `.down.sql` do PR A **não apaga**
`guides.texts` em `settings`.

**Volta.** Só código: `infinity-atualizar <commit anterior>` (sem migration). A tela some; o que foi publicado **continua no ar** e é lido pelo
código do PR A, que ignora os campos novos. Para tirar um guia do ar sem a tela, antes de voltar: usar "Tirar do ar". O "mostrar na
Manutenção" desmarcado volta a valer como marcado.

### Como a tela ficou (PR B, 27/12/2026)

- Lista, editor, prévia e Textos como no desenho aprovado. Diferenças, todas de propósito:
  - A conferência tem os botões **"Sim, está certo"** e **"Não, vou mudar o texto"** no lugar de uma caixa de marcar (exigência da revisão r261:
    marcar não é dizer sim). Nos itens com frase opcional a tela explica que "Sim" vale para o texto como está. O cartão avisa que responder
    também salva o rascunho (a loja não muda).
  - Em "Textos que levam aos guias" cada categoria tem **Frase** e **Texto do link** (a loja desenha os dois separados desde o PR A).
  - Publicar, tirar do ar, salvar textos e salvar rascunho mostram o quadro "como desfazer", regra da casa para toda ação do painel
    (o do rascunho vem recolhido).
  - Os contadores de caracteres aparecem em todos os campos de texto.
- Regra para qualquer tela do painel (r266): um campo chamado `id` no formulário faz o React perder o `name`/`value` do botão que enviou; use
  outro nome (`caseId`) ou um campo escondido para a escolha.
- Telas provadas no 390 e no 1366 por `tests/e2e/guias-painel.spec.ts`; regras do servidor por `tests/db/r224-guias-painel.test.ts`.

## Textos propostos

**Nada daqui está no ar.** O código só começa com o seu "sim" aos textos e ao desenho.

Como ler:
- Os códigos entre colchetes (`[L2]`, `[F5]`) dizem de onde veio a informação. **Eles não aparecem no site.**
- `[P1]`, `[P2]`... quer dizer: depende da sua resposta na lista **PERGUNTAS AO DONO**, no fim.
- As imagens já mostram as frases de P2 a P5 (se você responder **não**, elas saem ou mudam). As de P1 e P6 **não** estão nas imagens: só entram com o seu **sim**.

---

### Lista de guias — `/guias`

- **Título no Google:** Guias de painel de LED: defeitos e peças
- **Descrição no Google:** Guias curtos sobre tela e telão de LED RGB: faixa apagada, qual CI o módulo usa e a diferença entre P2.5, P3.9 e P4.
- **Título na página:** Guias de painel de LED
- **Abertura:** Respostas curtas para quem tem uma tela ou um telão de LED RGB e precisa resolver um defeito ou escolher uma peça.

Cartões:
1. **Faixa apagada no painel de LED** — O que o desenho da faixa indica e o que dá para conferir sem abrir nada.
2. **Qual CI o módulo usa** — Onde está o código do chip e o que conferir antes de comprar.
3. **P2.5, P3.9 e P4: qual a diferença** — O que é o número P, como medir e o que muda na peça.

No fim da lista: **Prefere que a gente veja o seu painel?** Marque o que você vê e mande fotos. Sem nome técnico. `[L1]`
**Botão:** Manutenção de painel de LED → `/manutencao`

---

### Guia 1 — Faixa apagada no painel de LED

- **Endereço:** `/guias/faixa-apagada-painel-de-led`
- **Título no Google:** Faixa apagada no painel de LED: o que pode ser
- **Descrição no Google:** Faixa sem imagem na tela ou no telão de LED RGB: o que o desenho da faixa indica, o que conferir sem abrir nada e quando chamar a assistência.

#### Faixa apagada no painel de LED: o que pode ser

**Resposta curta:** uma faixa apagada costuma vir de um destes pontos: o cabo flat que leva o sinal, a alimentação do módulo, um chip do próprio módulo ou a placa receptora. O desenho da faixa mostra por onde começar. `[F5] [F6] [L2]`

Este guia é para **tela ou telão de LED RGB**, feito de módulos. Não é para luminária de teto.

#### O que o desenho da faixa indica `[P2]`

| O que você vê | Por onde começar |
|---|---|
| Linhas ou colunas apagadas dentro de um módulo | Cabo flat; depois os chips que ligam as linhas (74HC138 e 4953) `[F5]` e o CI driver `[L2]` |
| Um grupo de pontos sem uma das cores | CI driver `[L2]` |
| Um módulo inteiro apagado | Plugue de energia do módulo e cabo flat `[F6]` |
| Vários módulos em fila apagados | Entrada de sinal e energia do primeiro módulo da fila `[F6]` |
| Um canto inteiro do gabinete apagado | A fonte que alimenta aquela área `[F6]` |
| Uma parte grande da tela sem imagem | Também a placa receptora (receiving card) `[F6]` |
| Um ponto só apagado | O LED (pixel); também pode ser solda ou trilha `[L5]` |

Isso indica por onde começar. **Não é um diagnóstico.**

#### O que dá para conferir sem abrir nada `[P2]`

1. Fotografe a tela ligada, de longe, mostrando a faixa inteira.
2. Veja se a faixa é deitada ou em pé, se pega um módulo ou vários, e se aparece o tempo todo ou só às vezes.
3. Troque o vídeo ou a imagem. Se a faixa continua no mesmo lugar, o defeito não está no conteúdo.
4. Anote o que aconteceu antes: queda de energia, chuva, transporte ou manutenção.

#### Quando parar e chamar a assistência

- **Não abra a fonte.** Há alta tensão dentro dela. `[L8]`
- Medir energia, soldar e trocar chip é serviço para quem tem experiência e ferramenta. `[L2] [L6]`
- Antes de tocar em qualquer cabo ou placa de dentro, a tela precisa estar desligada. `[F5]`
- Cheiro de queimado, fumaça ou água dentro: desligue no disjuntor e chame a assistência. `[P3]`

⟨**Só entra se você responder SIM na P1**⟩ *Se você já faz manutenção: com a tela desligada da tomada, veja se o cabo flat do primeiro módulo com defeito está bem encaixado.* `[F5] [F6]`

#### A Infinity conserta `[L1]`

Na cidade de São Paulo, vamos até o local. Nas outras cidades, você envia o painel ou a Infinity busca, com o frete por sua conta, conforme a agenda. O relatório técnico é assinado e o serviço tem 90 dias de garantia, conforme a lei.

**Botão:** Pedir avaliação do meu painel → `/manutencao`

#### Peças relacionadas `[L9]`

- Circuitos integrados (CIs) → `/c/insumos-manutencao`
- Folha de manutenção (circuit paper) → `/c/folha-de-manutencao-circuit-paper`
- Fontes → `/c/fontes`
- Placas receptoras → `/c/placas-receptoras`

---

### Guia 2 — Qual CI o módulo usa

- **Endereço:** `/guias/qual-ci-o-modulo-usa`
- **Título no Google:** Qual CI o módulo de LED usa e como achar a peça certa
- **Descrição no Google:** O código do CI está escrito no próprio chip, no verso do módulo de LED RGB. Veja o que anotar e o que conferir antes de comprar a reposição.

#### Qual CI o módulo usa

**Resposta curta:** o código está **escrito no próprio chip**, no verso do módulo. Anote o código inteiro, letra por letra (por exemplo, `ICND2153AP` ou `C8455QP`), e compre exatamente esse. `[L2] [L3]`

#### O módulo tem chips diferentes

| Chip | O que faz |
|---|---|
| **CI driver** (o que costuma ser chamado de "CI do módulo") | Controla a corrente e acende os LEDs. O ICND2153, por exemplo, tem 16 saídas. `[F1] [L2]` |
| **74HC245** | Reforça os sinais que chegam pelo cabo flat. `[F2] [F3]` |
| **74HC138** | Escolhe qual linha acende. `[F2] [F4]` |

Os nomes acima são exemplos: cada módulo pode usar outros.

#### Como achar o código

1. Se o módulo está instalado na tela, deixe a retirada com quem tem experiência. `[L8]`
2. No verso, procure os chips iguais que se repetem. `[P4]`
3. Fotografe de perto, com boa luz, o que está escrito neles.
4. Anote o código completo, incluindo as letras do fim. `[L3]`

#### Antes de comprar, confira

- **O código inteiro.** As letras do fim mudam o formato: o ICND2153**AP** é um chip SSOP-24 e o ICND2153**AN** é QFN-24. Um não entra no lugar do outro. `[F1] [L3]`
- **O formato e a posição das pernas** (pinagem) iguais aos do chip original. `[L3]`
- **Não misture** drivers diferentes no mesmo módulo. `[L2]`
- A troca exige estação de retrabalho (ar quente) e proteção contra descarga eletrostática. `[L2] [L3]`
- Vai trocar o módulo ou a placa receptora? Informe o CI: a placa é configurada conforme o módulo. `[L4]`

#### Não achou o código?

Mande a foto do chip e do verso do módulo, que a Infinity ajuda a conferir. `[L10] [P5]`

#### CIs no catálogo `[L9]`

- CI ICND2153AP Chipone → `/p/ci-icnd2153ap-chipone-para-reposicao`
- Kit com 10 CIs ICND2153AP → `/p/kit-10-un-ci-icnd2153ap-chiphone-para-reposicao`
- CI Driver C8455QP (10 unidades) → `/p/ci-ic-c8455qp-driver-led-chipfountain-reposicao-modulo-painel-led`
- Ver todos os CIs → `/c/insumos-manutencao`

**Prefere não mexer?** Mande o painel ou peça a avaliação.
**Botão:** Manutenção de painel de LED → `/manutencao`

---

### Guia 3 — Diferença entre P2.5, P3.9 e P4

- **Endereço:** `/guias/diferenca-p2-5-p3-9-p4`
- **Título no Google:** P2.5, P3.9 ou P4: qual a diferença no painel de LED
- **Descrição no Google:** O número P é a distância em milímetros entre os pontos da tela de LED RGB. Veja como medir o seu módulo e o que muda na hora de comprar a peça.

#### P2.5, P3.9 e P4: qual a diferença

**Resposta curta:** o número depois do **P** é a distância, em milímetros, entre o centro de um ponto de luz (pixel) e o centro do vizinho. No P2.5 são 2,5 mm; no P3.9, cerca de 3,9 mm; no P4, 4 mm. **Quanto menor o número, mais pontos cabem no mesmo espaço.** `[F7] [F8]`

*Desenho ilustrativo na página:* dois quadrados, um com pontos mais juntos (P2.5) e outro com pontos mais afastados (P4).

#### Lado a lado `[L7]`

| | Distância entre pontos | Módulo comum | Pontos no módulo | Pontos em 1 m² |
|---|---|---|---|---|
| **P2.5** | 2,5 mm | 320 × 160 mm | 128 × 64 | 160.000 |
| **P3.9** | 3,91 mm | 250 × 250 mm | 64 × 64 | 65.536 |
| **P4** | 4 mm | 256 × 128 mm | 64 × 32 | 62.500 |

P3.9 e P4 têm números parecidos, mas os módulos comuns têm tamanhos diferentes: **um não é peça do outro**.

#### Como descobrir o P do seu módulo `[F7]` (conta a partir da definição)

1. Com a tela desligada, meça a largura do módulo em milímetros.
2. Conte quantos pontos há nessa largura.
3. Divida: 320 mm ÷ 128 pontos = 2,5 → é um P2.5.

Atalho: meça do centro do 1º ponto ao centro do 11º e divida por 10.

⟨**Só entra se você responder SIM na P6**⟩ *Muitas vezes o P vem escrito no verso ou na etiqueta do módulo.*

#### O que muda na compra da peça

- **LED (pixel):** o tamanho do LED muda. Nas peças da loja: P2.5 usa 1415 ou 1515; P3.9 interno usa 2121; P3.9 externo usa 1921; P4 usa 1921 ou 2121. `[L5] [L6]`
- **Folha de manutenção:** escolha pelo P e compare o desenho das trilhas com o seu módulo. `[L6]`
- **CI:** se escolhe pelo código escrito no chip, não pelo P. `[L2]`
- **Placa receptora:** ela tem um limite de pontos. Com P menor há mais pontos na mesma área, então cada placa cobre uma área menor. `[L4] [L7]`

**Atenção:** o mesmo P e o mesmo tamanho de LED **não garantem** que a peça serve. Confira polaridade e desenho, ou mande uma foto. `[L5] [L6] [L10]`

#### Peças por P `[L9]`

- **P2.5:** Folha de manutenção P2.5 → `/p/pcb-folha-de-manutencao-p2-5-para-led-smd-1415-e-1515-painel-led`
- **P3.9:** Folha P3.9 → `/p/pcb-modulo-led-p3-9` · Pixels 2121 (interno) → `/p/pixel-led-p3-9-indoor` · Kit 100 pixels 1921 (externo) → `/p/kit-100-pixels-led-smd-1921-rgb-p3-9-outdoor-reposicao-painel-led`
- **P4:** Folha de manutenção P4.0 → `/p/pcb-folha-de-manutencao-circuit-paper-p4-0-para-led-smd-1921-e-2121`
- Ver todos os pixels → `/c/pixels-lampadas`

**Prefere não mexer?** Mande o painel ou peça a avaliação.
**Botão:** Manutenção de painel de LED → `/manutencao`

---

### Onde os guias ganham link (textos curtos)

- **Rodapé**, grupo *Serviços*: "Guias".
- **Página de Manutenção**: bloco "Antes de pedir a avaliação" com os 3 guias.
- **Categorias**, abaixo dos produtos:
  - CIs: "Em dúvida sobre qual CI comprar? Veja o guia: qual CI o módulo usa".
  - Pixels e folha de manutenção: "Em dúvida sobre o P do seu módulo? Veja o guia: P2.5, P3.9 e P4".
  - Fontes e placas receptoras: "Faixa apagada na tela? Veja o guia antes de trocar a peça".

---

### De onde veio cada informação

#### Loja (catálogo e páginas no ar, lidas em 22/12/2026)

| Código | Fonte |
|---|---|
| L1 | `/manutencao` (textos confirmados por você; `config/maintenance-page.ts`) |
| L2 | Página do produto [CI C8455QP](https://infinityled.com.br/p/ci-ic-c8455qp-driver-led-chipfountain-reposicao-modulo-painel-led) |
| L3 | Página do produto [CI ICND2153AP](https://infinityled.com.br/p/ci-icnd2153ap-chipone-para-reposicao) |
| L4 | Página da [placa DH7508-S](https://infinityled.com.br/p/receiver-card-dh7508-s) |
| L5 | Páginas dos kits e pixels (ex.: [pixel P3.9 interno](https://infinityled.com.br/p/pixel-led-p3-9-indoor)) |
| L6 | Páginas das folhas de manutenção (ex.: [P3.9](https://infinityled.com.br/p/pcb-modulo-led-p3-9), [P2.5](https://infinityled.com.br/p/pcb-folha-de-manutencao-p2-5-para-led-smd-1415-e-1515-painel-led), [P4](https://infinityled.com.br/p/pcb-folha-de-manutencao-circuit-paper-p4-0-para-led-smd-1921-e-2121)) |
| L7 | Página da [placa DH7512-S](https://infinityled.com.br/p/receiving-card-dh7512) (medidas e pontos dos módulos) e conta simples |
| L8 | Página da [fonte 5 V 40 A](https://infinityled.com.br/p/fonte-chaveada-hanyuan-5v-40a-200w-bivolt-para-painel-led) ("presença de alta tensão no interior") |
| L9 | Mapa do site (`sitemap.xml`): 20 produtos e 7 categorias publicados em 22/12 |
| L10 | Frase que já está nos produtos: "Envie o código da peça e a Infinity confirma" (`TRANSPARENCIA_MERCHANT.md`) |

#### Fabricantes

| Código | Fonte | O que ela diz |
|---|---|---|
| F1 | [Ficha do ICND2153, Chipone, V1.2 jan/2019](https://datasheet.chipsmall.com/ICND2153AP/684090.pdf) (cópia num distribuidor) | 16 saídas de corrente constante; varredura de 1 a 32; AP = SSOP24, AN = QFN24 |
| F2 | [Projeto de referência da Texas Instruments, TIDU370](https://www.ti.com/lit/ug/tidu370/tidu370.pdf) | 74HC245 como reforço dos sinais; 74HC138 seleciona a linha e liga um MOSFET |
| F3 | [TI SN74HC245](https://www.ti.com/product/SN74HC245) | Transceptor (buffer) de 8 canais |
| F4 | [TI SN74HC138](https://www.ti.com/product/SN74HC138) | Decodificador de 3 para 8 linhas |
| F5 | [Linsn, guia de defeitos](https://www.linsnled.com/led-display-troubleshooting.html) (fabricante de placas de controle) | Linhas/colunas apagadas: cabo flat primeiro, depois 74HC138 e 4953; desligar antes de tocar |
| F6 | [Linsn, guia de reparo](https://www.linsnled.com/repair-led-screen.html) | Módulo apagado: energia e cabo; fila: sinal e energia do primeiro; canto: fonte; placa receptora |
| F7 | [Christie, o que é pixel pitch](https://www.christiedigital.com/en-gb/help-center/resources/articles/led-displays/) | Distância em mm entre os centros de dois pixels |
| F8 | [Samsung, o que é pixel pitch](https://insights.samsung.com/2021/06/16/what-is-pixel-pitch-understanding-led-displays) | A mesma definição |

F5 e F6 são guias de um fabricante, não regra para todo painel. Por isso a tabela da faixa depende da sua conferência (P2).

**Ficou de fora de propósito:** distância ideal para assistir por P (Christie e Samsung dão regras que não batem); ensinar a medir energia ou abrir fonte; preço, estoque e frete.

---

## PERGUNTAS AO DONO

Responda só **sim** ou **não**.

1. No guia da faixa, podemos ensinar quem já faz manutenção a **desligar da tomada e reencaixar o cabo flat**? (Minha sugestão: **não**; fica "chame a assistência".)
2. A **tabela "o que o desenho da faixa indica"** e os 4 passos de conferência batem com o que você vê nos consertos? (Se não, me diga a linha errada.)
3. Podemos escrever "**cheiro de queimado, fumaça ou água dentro: desligue no disjuntor** e chame a assistência"?
4. No verso do módulo, os **chips iguais que se repetem** são os CIs driver?
5. Se o cliente mandar a **foto do chip**, você ajuda a identificar, mesmo quando a loja não tem aquele CI?
6. O **P** costuma vir **escrito no verso ou na etiqueta** dos módulos que você conserta?
7. Os guias podem sair assinados como **Infinity LED** (sem o seu nome)?
