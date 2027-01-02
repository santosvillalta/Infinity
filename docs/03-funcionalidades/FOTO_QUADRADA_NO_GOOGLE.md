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
4. **Endereço novo quando a foto principal muda:** o endereço é derivado do nome do arquivo original, que é único (uuid) e nunca reescrito; trocar a foto principal troca o arquivo e, portanto, o endereço. Produto novo funciona sozinho (nada a cadastrar). Mudou o desenho (margem, tamanho, qualidade)? Sobe-se `photoVariants.version` e os endereços mudam.
5. **Primeira visita do robô:** ao montar a página do produto (o robô lê a página antes das imagens), a loja pede em segundo plano, sem esperar, a quadrada daquele produto (`warmSquareImage`): quando o robô vier buscar a imagem, ela já está pronta em disco. Se ainda não estiver, vale o teto de 8 s da rota e, passado isso, a original — nunca erro.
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

foto escura · foto transparente · foto minúscula · foto muito comprida · foto em branco · produto quase branco sobre branco · foto estragada · conversão lenta (recuo no tempo) · dois pedidos iguais ao mesmo tempo (uma conversão) · foto trocada depois (refaz) · caminho malicioso (404) · interruptor desligado (JSON-LD e mapa voltam ao de antes) · foto fora do armazenamento local (CDN/S3: sem quadrada, só originais).

## Volta (rollback)

1. Rápido, sem novo código: `photoVariants.square.enabled = false` e novo deploy; o JSON-LD e o mapa do site voltam ao de antes (os arquivos já gerados em `_variantes/v1/sq/` podem ficar ou ser apagados: regeneram).
2. Ou reverter este PR (não há migration nem dado a desfazer).
3. O Google guarda o que já leu: a troca de miniatura (ida ou volta) só vale quando ele reler a página.

## Recomendação sobre o feed do Google Shopping

Não é feita neste PR (regra do pedido). A recomendação, com a página oficial lida, está na descrição do PR.
