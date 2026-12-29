# R-237 P1 — provas (copiar dados do envio)

Dados inventados (cliente fictício do banco de teste local).

| Prova | Onde | Resultado |
|---|---|---|
| Testes ANTES do código | `antes-unitarios.txt`, `antes-banco.txt` | falhavam (módulos e componente não existiam) |
| Regras puras (campos só com dígitos, volumes, peso total, avisos, limpeza de quebra de linha) | `shipment-label-data.test.ts` | 12 de 12 |
| Varredura do componente: sem `fetch`, `sendBeacon`, `console`, armazenamento, cookies, análise, URL com dado; link só para o site; sem "declaração de conteúdo" | `shipment-label-panel.test.ts` | passa |
| Leitura de pacotes: mesma regra do frete, pacote da opção, sem peso → vazio, opção apagada → vazio, sem permissão recusada, só lê | `tests/db/r237-p1-label-packages.test.ts` | 6 de 6 |
| Telas, computador e celular: avisos, copiar tudo, campo a campo (telefone e CEP só dígitos), nenhuma chamada de rede no clique, nada na URL, área de transferência negada → caixa de texto, pedido entregue sem quadro | `tests/e2e/copiar-dados-envio.spec.ts` | 6 de 6 |

Fotos de "antes" são a mesma seção Expedição com o quadro escondido (a mudança só ACRESCENTA o quadro). Fotos: `coordenacao/portfolio/2026-12-29-copiar-dados-envio/{antes,depois}/` (fora do repositório).

## Revisão r275
`antes-unitarios-revisao.txt`: 13 testes novos falhavam com o código antigo (nome do comprador no lugar do recebedor, sem quantidade, +55, retirada). Agora: unitários 50/50, banco 11/11 (pedido real com recebedor diferente e quantidade 3), E2E 6/6 com números lidos do mapa da fixture. Fotos: `coordenacao/portfolio/2026-12-29-copiar-dados-envio/depois-v2/`.

## Revisão r277
`antes-unitarios-r277.txt`: 3 testes novos falhavam (frase, marcas "(do comprador)" no Copiar tudo, origem da permissão da área de transferência no teste de tela). Frase da r277 aprovada pelo dono em 29/12. Fotos: `coordenacao/portfolio/2026-12-29-copiar-dados-envio/depois-v3/`. Causa da verificação vermelha (run 52576076703, linha 49), achada na r280: a verificação abre o site numa porta diferente e o teste dava a permissão de copiar só para `localhost:3242`; o navegador negou a cópia e a tela mostrou a caixa para copiar à mão, como deve. Conserto: a permissão vai para o endereço da própria página (`baseURL`), com um clique só. (Minha tentativa anterior de reproduzir usou `E2E_BASE_URL`, que já mudava o endereço concedido, por isso não falhou.)
