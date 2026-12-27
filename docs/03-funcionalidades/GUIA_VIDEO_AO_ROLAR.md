# Guia: vídeo que toca sozinho ao rolar (Projetos) — como preparar o arquivo

**Para quem é:** a Coordenação e o dono, antes de enviar um vídeo pelo painel (Trabalhos/Projetos). **O servidor NÃO converte vídeo** (sem ffmpeg na VPS, decisão do dono e da coordenação, 21/12/2026): a conversão é feita **por nós, no computador, antes do envio**. Pesquisa e números: `coordenacao/marketing/videos-verticais/PESQUISA_VIDEOS_VERTICAIS.md` §11.

**Onde toca (27/12/2026, R-226):** na página de cada projeto e na página do produto. Na **lista** de Projetos aparece só a capa com ▶ (o vídeo não baixa nem toca ali), então a capa precisa ser boa.

## O que o site faz com o vídeo (componente `ScrollVideo`)
- Toca **sozinho e sem som** quando 60% dele aparece na tela; para ao sair da tela, com a aba escondida ou depois de **3 repetições** (fica a capa com ▶).
- No máximo **1 tocando por vez no celular** (3 no computador). Cada vídeo tem **um botão** de tocar/pausar de 44 px.
- Com **economia de dados**, **"reduzir movimento"**, conexão **2G** ou navegador que recusa tocar sozinho (iPhone em "Baixa energia"): só a **capa + botão ▶**, e nenhum byte do vídeo é baixado até a pessoa tocar.
- **Uma versão só** do arquivo, igual em celular e computador (a "Melhor").

## Parâmetros do arquivo (HandBrake, grátis, ou outro conversor)
| Item | Valor |
|---|---|
| Formato | **MP4**, vídeo **H.264** (o servidor recusa HEVC e MP4 "fragmentado") |
| Tamanho | **vertical 9:16, 540 px de largura** (540×960). Pode ser 464×832 se já for assim |
| Taxa de dados | **~1 Mbps** (1000 kbps). Muito movimento: até ~1,2 Mbps |
| Quadros | 30 por segundo (ou 24) |
| Duração | **6 a 15 s** (teto do site: 60 s e 20 MB; mire em **até 1,5 MB** por clipe) |
| Som | **sem som** (o servidor também remove a trilha de som) |
| "Web optimized" / "faststart" | **LIGADO** (o índice no começo do arquivo: começa a tocar rápido) |

**No HandBrake:** Formato MP4 → marcar "Otimizado para a web" → Vídeo: H.264, taxa média 1000 kbps (2 passadas, se quiser) → Dimensões: largura 540 (manter proporção) → Áudio: remover a faixa. Em seguida, **confira o peso** (≈ 0,9 a 1,5 MB para 9 a 15 s) e **olhe o vídeo**: se as letras do painel ficarem borradas, suba para 1,2 Mbps.

## Regras de conteúdo (decisão do dono, 21/12/2026)
- **Sem preço, sem "frete grátis", sem telefone e sem música comercial** no vídeo.
- **Autorização de imagem** de quem aparecer (o painel pede a confirmação "não aparece rosto"/autorização antes de publicar).
- Nada de dado de cliente. Vídeo de **exemplo** deve dizer que é exemplo.

## Peso medido (referência, 21/12/2026)
Três vídeos hoje publicados: 9,99 MB juntos. Na versão "Melhor" (540 px, ~1 Mbps): 4,24 MB (−58%). Ver a pesquisa §11.1.

## Se algo der errado
- "Este arquivo não é um vídeo MP4 válido" → reexportar em MP4/H.264 (não HEVC) e sem "fragmentado".
- Vídeo demora a começar → faltou "Otimizado para a web" (faststart).
- Para tirar um vídeo do ar: despublicar o projeto no painel. O arquivo some do servidor na hora e do navegador de quem já viu em até **1 dia** (cache de 1 dia só para o arquivo de vídeo; foto e capa seguem em 1 hora).

## Também vale para o vídeo do PRODUTO (22/12/2026)
O mesmo arquivo (mesmos parâmetros e o mesmo `ScrollVideo`) serve para a galeria da página do produto: painel → Produtos → o produto → aba **Fotos** → **Vídeos** (até 3 por produto). Lá o vídeo entra **depois das fotos** e a 1ª foto continua principal. Detalhes: [`VIDEO_NO_PRODUTO.md`](VIDEO_NO_PRODUTO.md).
