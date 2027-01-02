# Foto quadrada para o Google (Arq 43, 01/01/2027)

**O que é:** a loja gera sozinha uma versão **quadrada 1200×1200** da foto principal de cada produto (produto inteiro, borda branca aparada, margem igual dos lados) e a coloca **em primeiro lugar** na lista de imagens do JSON-LD do produto e do mapa do site. As fotos originais continuam depois, na mesma ordem de antes. Nada do que a pessoa vê na loja muda.

**Por quê:** o Google mostra a miniatura do produto em quadrado e corta o meio da foto que recebeu. Das 23 fotos principais, 10 são quadradas, 9 largas e 4 altas; nas largas e altas o corte come pedaço do produto (pior caso: os dois kits de manutenção, 980×510). Entregando já uma foto quadrada com o produto inteiro, o Google não tem o que cortar.

**Sem garantia nem prazo:** o Google escolhe a miniatura e só troca quando relê a página. Este PR só tira o motivo do corte.

## O que NÃO muda (travas do pedido)

- A foto cadastrada (arquivo e banco) e as telas da loja.
- O feed do Google Shopping (`image_link`), nome, preço, texto, `og:image` e a prévia do WhatsApp.
- Todo o resto do JSON-LD: comparado byte a byte sem o campo `image`, sai igual a antes (teste).
- Sem migration, sem tabela nova, sem dado novo.

## Como funciona

1. **Endereço:** `/fotos/v1/sq/products/<produtoId>/<arquivo>` — a mesma rota das fotos leves e da prévia do WhatsApp (`/fotos/v1/og/...`), com um tamanho novo (`sq`) ao lado de `og` e das larguras. Mesmas travas: caminho só `products/<pasta>/<arquivo>.png|jpg|jpeg|webp` (sem `..`, sem barra invertida, sem variante de variante), `realpath` dentro da pasta de uploads, arquivo comum até 20 MB e 40 milhões de pixels, **1 conversão por vez**, teto de 8 s, pedidos iguais simultâneos dividem uma conversão, gravação por arquivo temporário + `rename`, e em qualquer falha responde o **original** (nunca imagem quebrada).
2. **Quando vira quadrada** (`src/modules/photo-variants/square.ts`, tudo medido na própria imagem):
   - o fundo (a borda da foto) é **claro** (quase branco); senão fica a original;
   - **sem transparência** (PNG com áreas transparentes: fica a original; achatar sobre branco poderia sumir com o produto ou mudar a cor);
   - **não minúscula**: o lado maior da foto ≥ 600 px e o produto aparado ≥ 500 px (ampliar borra);
   - **não muito comprida**: o produto aparado não passa de 3 vezes mais comprido que alto (ou o contrário); uma tira fina dentro de um quadrado ficaria ilegível;
   - há produto de verdade (não foto em branco, nem um produto quase branco sobre branco, onde aparar cortaria o produto: precisa cobrir ao menos 3 % da foto);
   - o resultado cabe em 500 KB; se não couber, fica a original;
   - foto estragada/ilegível: o sharp falha e a rota responde a original, como já faz hoje.
   Na dúvida, **fica a original**: o mesmo endereço quadrado responde os bytes da foto original (cabeçalho `max-age=60`, como todo recuo da rota) e o Google vê a mesma foto de antes.
3. **Desenho da quadrada:** o produto é aparado pela borda branca (o que difere do branco em mais de 16 de 255), cabe inteiro numa caixa de 1080×1080 (margem de 5 % de cada lado, no mínimo) e é centralizado num quadrado branco de 1200×1200. JPEG (qualidade 86, descendo em degraus até caber).
   **Marca de imagem gerada por IA:** 18 das 23 fotos do catálogo trazem a marca C2PA/IPTC `trainedAlgorithmicMedia` (foram geradas por IA), e a página do Google sobre `image_link` manda preservar o metadado `DigitalSourceType`. A conversão apaga metadados, então, quando o original traz um dos códigos do IPTC (`trainedAlgorithmicMedia`, `compositeWithTrainedAlgorithmicMedia`, `compositeSynthetic`, `algorithmicMedia`), a quadrada grava o mesmo código em XMP. O manifesto C2PA em si não pode ser copiado (é assinado sobre os bytes do original).
4. **Endereço novo quando a foto principal muda:** o endereço é derivado do nome do arquivo original, que é único (uuid) e nunca reescrito; trocar a foto principal troca o arquivo e, portanto, o endereço. Produto novo funciona sozinho (nada a cadastrar). Mudou o desenho (margem, tamanho, qualidade)? Sobe-se `photoVariants.version` e os endereços mudam.
5. **Primeira visita do robô:** o robô lê a página (ou o mapa do site) antes de buscar as imagens, então a loja aproveita para deixar as quadradas prontas, em segundo plano, sem esperar e sem poder falhar a página (`square-warm.ts`): (a) ao montar a página do produto, a da foto principal daquele produto; (b) ao montar o mapa do site, a principal de cada produto, **uma por vez e com pausa de 0,75 s** entre elas (para não ocupar a fila única de conversão e atrasar as fotos que os visitantes pedem), uma varredura por vez, no máximo 200 fotos. Medido no PC de desenvolvimento com as 23 fotos reais: cerca de meio segundo por foto; se o robô pedisse as 23 juntas sem esquentar, só 14 ficariam prontas nos 8 s do teto e 9 recuariam para a original (sem erro) — por isso a varredura. Se a quadrada ainda não estiver pronta quando o robô vier, vale o teto de 8 s da rota e, passado isso, a original, nunca erro.
6. **Mapa do site:** já leva imagens por produto; a quadrada entra **primeiro** e as demais ficam como estavam.
7. **Interruptor:** `photoVariants.square.enabled = false` tira a quadrada do JSON-LD e do mapa do site (volta ao que era); `photoVariants.enabled = false` desliga tudo de `/fotos`, como antes.

## Opções consideradas

| Opção | Resultado |
|---|---|
| A. Pedir ao dono para recadastrar 23 fotos quadradas | Trabalho manual, não vale para produto novo; descartada |
| B. Gerar a quadrada no upload e guardar no banco | Mexe em cadastro e schema (migration); descartada |
| **C. Gerar sob demanda pela rota de fotos já existente (escolhida)** | Sem migration, sem tocar na foto cadastrada, vale para produto novo, volta com um interruptor |
| D. Trocar o `image_link` do feed | Fora do pedido (Merchant Center em análise); só uma recomendação no PR |

## Impacto e risco

- **Dinheiro / pedido / estoque / acesso / dados pessoais:** nada. Não lê banco novo, não escreve banco, não toca em preço, oferta, feed nem checkout.
- **Superfície nova:** um tamanho novo (`sq`) numa rota pública que já lê arquivo do disco. O caminho continua passando pela mesma validação (`safeOriginalRel`), o `token` é texto exato, e o cache fica em `_variantes/v1/sq/...`, fora do alcance de qualquer leitura de "original".
- **Carga:** 1 conversão por vez (a VPS tem 2 vCPU), teto de 8 s, uma decodificação por imagem (análise em no máximo 2400 px do lado maior, ≈ 23 MB de memória no pior caso, além do decodificador que já existe para a prévia). Só 23 produtos hoje; cada foto é gerada uma vez e fica em disco.
- **JSON-LD:** um item a mais (a quadrada) no começo de `image`. O Google aceita várias imagens; o risco é só o Google ainda escolher outra. Reversível.
- **Falha do robô:** conversão lenta, fila cheia, disco cheio, sharp ausente, foto estragada → recua para o original com `max-age=60` (nunca grudado por 1 ano).

## Cenários de falha (todos com teste)

varredura do mapa com falha no meio (as outras seguem, sem caminho no registro) · mapa lido várias vezes seguidas (uma varredura por vez) · mais de 200 fotos (corta em 200) · foto escura · foto transparente · foto minúscula · foto muito comprida · foto em branco · produto quase branco sobre branco · foto estragada · conversão lenta (recuo no tempo) · dois pedidos iguais ao mesmo tempo (uma conversão) · foto trocada depois (refaz) · caminho malicioso (404) · interruptor desligado (JSON-LD e mapa voltam ao de antes) · foto fora do armazenamento local (CDN/S3: sem quadrada, só originais).

## Volta (rollback)

1. Rápido, sem novo código: `photoVariants.square.enabled = false` e novo deploy; o JSON-LD e o mapa do site voltam ao de antes (os arquivos já gerados em `_variantes/v1/sq/` podem ficar ou ser apagados: regeneram).
2. Ou reverter este PR (não há migration nem dado a desfazer).
3. O Google guarda o que já leu: a troca de miniatura (ida ou volta) só vale quando ele reler a página.

## Recomendação sobre o feed do Google Shopping (o feed NÃO foi mexido)

**Recomendo SIM, mas num segundo passo e não agora.** Páginas oficiais lidas em 01/01/2027: [Link da imagem `image_link`](https://support.google.com/merchants/answer/6324350?hl=pt-BR) (Merchant Center) e [Dados estruturados de Merchant listing](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing) (campo `image` do JSON-LD).

O que as páginas dizem e como a quadrada se sai:

| Regra do Google | A quadrada |
|---|---|
| `image_link`: mínimo 500×500 (obrigatório para todos a partir de 31/01/2027); recomendado 1500×1500 ou mais; JPEG/PNG/WebP até 16 MB | **1200×1200** JPEG: acima do mínimo, abaixo do recomendado |
| Produto ocupando de 75 % a 90 % da imagem | o lado maior do produto ocupa **90 %** (margem de 5 % de cada lado): no teto da faixa |
| Sem texto de promoção, sem marca d'água, sem borda em volta da imagem | a loja não acrescenta nada. A margem é branco de fundo, não moldura; mas a regra "sem bordas" não define o termo: vale conferir no Diagnóstico do Merchant |
| Imagem gerada por IA precisa manter o metadado IPTC `DigitalSourceType` | mantido (XMP); o manifesto C2PA não pode ser copiado |
| JSON-LD `image`: várias imagens, de preferência com fundo branco, nas proporções 16:9, 4:3 e 1:1 | a 1:1 vai em primeiro; as originais (larga/alta) seguem depois |
| O Google "pode testar cortes sutis" por conta própria | não há como impedir; por isso a quadrada já vem inteira |

**Por que não já:** (1) o Merchant Center está em análise e o pedido era não mexer no feed; (2) falta ver se o Google de fato usa a quadrada na Pesquisa (só se sabe depois de reler as páginas, sem prazo); (3) 1200 px está abaixo dos 1500 recomendados para o feed: subir para 1500 exige subir `version` e o teto de `maxBytes` (as folhas de PCB já estão em ~475 KB a 1200).
**Como fazer depois:** quando o Merchant sair da análise e a quadrada já estiver aparecendo bem, trocar o `image_link` de **1 ou 2 produtos** pelo endereço da quadrada, olhar o Diagnóstico do Merchant por alguns dias e, se nada reclamar, estender aos 23. Decidir nessa hora se a quadrada do feed fica em 1200 ou sobe para 1500.
