# Peso do produto num lugar só (R-235, 29/12/2026)

> [Índice da documentação](../README.md) › **Funcionalidades** · continua o [Peso e medidas do pacote](PESO_DO_PACOTE.md) (R-216)

Desenho **aprovado pelo dono em 29/12/2026** ("sim para os cinco"). Estudo e imagens do desenho: `coordenacao/analises/R-235-peso-do-produto.md`.
Escrito ANTES do código (regra do projeto: frete é dinheiro).

## 1. O problema
O peso que o frete usa estava em dois lugares e em duas unidades: "Peso (kg)" da peça na aba **Frete e medidas** e "Peso do pacote (g)" por opção na aba **Venda**
(no fim da aba, depois dos preços). O pacote manda sobre o peso da peça (`offerPackage`, `offer-package.ts:30`) e a aba Frete não avisava: mudar o peso da peça
não mudava o frete da opção que tem pacote. Quem digitava "2" achando que era kg gravava 2 g sem erro.

## 2. O que muda (só tela e a entrada do formulário)
1. **Aba Frete e medidas** vira o único lugar:
   - resumo no topo, "O que o frete vai usar agora", uma linha por opção (peso e de onde vem);
   - bloco **A, "Uma peça"**: peso em **gramas** (inteiro) + altura, largura e comprimento (cm) + prazo para despachar (igual a hoje);
   - bloco **B, "Pacote pronto de cada opção (opcional)"**: a seção que estava na aba Venda, movida, com todas as opções.
2. **Aba Venda:** sai a seção do pacote. Cada opção mostra, só para leitura, "Frete usa: 1,9 kg (pacote)" com o link "mudar em Frete e medidas".
3. **Aviso antes de salvar:** se o peso novo (da peça ou do pacote) é **10 vezes ou mais** maior ou menor que o gravado, a tela não envia: mostra
   "de X para Y" com "Sim, salvar" e "Voltar e corrigir". Primeiro cadastro (campo vazio antes) não pede confirmação. É proteção de digitação, feita no navegador
   (sem JavaScript o formulário salva como sempre; não é regra de segurança).
4. **Entrada do peso da peça em gramas:** o campo passa de `weightKg` a `weightG`. Decimal ("0,250", "1.200") é recusado com texto claro. O valor gravado continua
   em gramas inteiras (`products.weight_grams`).
5. O envio do pacote (`setOfferPackageAction`) volta para a aba Frete e medidas.
6. **"Testar frete" (/admin/frete) também em gramas** (aprovado pelo dono em 29/12): o campo "Peso (g)" usa a MESMA leitura e o mesmo texto de ajuda (`weight-input.ts`); o serviço de cotação não muda (recebe gramas ÷ 1000, o mesmo número de antes). 250 g dá o mesmo resultado que 0,25 kg dava (teste). Página aberta antes da instalação (ainda em kg) é recusada, nunca lida como gramas.
7. O aviso de 10× vale só para o número que ele mostra (revisão r273): mexer no campo com o aviso aberto fecha o aviso; a confirmação só passa se o campo ainda for o valor confirmado e não sobra se o navegador barrar o envio.
8. Bloco B: os quatro campos ficam alinhados pelo topo, com ou sem a ajuda embaixo do peso. Com o aviso "Confira o peso" aberto, "Salvar peça" (ou Enter) de novo NÃO grava sem a confirmação (teste E2E).

**Outro campo em kg que ficou como está:** "Peso até (kg)" nas faixas da tabela de frete (/admin/frete) — é a regra da tabela, não o peso de um produto; fora deste PR.

## 3. O que NÃO muda (provado nos testes)
`offerPackage`, `packagesForCart`, `quoteOfferShipping`, "Testar frete", retirada expressa, feed do Google, prontidão e checklist (nenhum desses arquivos é editado; `git diff`
vazio para `src/modules/shipping` e `merchant-feed.ts`); colunas e CHECK do banco; peso já gravado; preço; permissões (`products.write`, degrau `product.edit_live`);
histórico (`product.updated`, `product.offer.package`); limites do pacote (1 g a 1.000 kg, 0,1 a 300 cm); "todos os quatro ou nenhum".

## 4. Impacto
- **Frete:** nenhum cálculo muda. O peso de cada produto/opção só muda se o dono salvar um valor novo, como antes.
- **Risco novo:** abas abertas ANTES do deploy ainda mandam `weightKg`. Sem tratamento, o servidor leria `weightG` ausente e **apagaria o peso gravado**. Por isso
  a ação **recusa** envio sem `weightG` ("a tela é de antes da atualização; recarregue") e não grava nada.
- **Dinheiro/pedido/estoque:** nada.

## 5. Cenários de falha
| Cenário | Comportamento |
|---|---|
| Aba antiga com `weightKg` e sem `weightG` | recusa com texto claro; peso gravado intacto |
| "0,250" ou "1.200" no campo em gramas | recusa ("só números inteiros, em gramas"); nada grava |
| "2" no lugar de "2000" (ou o contrário) | aviso "de X para Y" antes de enviar; sem confirmar, nada vai ao servidor |
| Clique duplo em "Sim, salvar" | um envio só (o botão desliga ao confirmar); reenvio grava o mesmo valor |
| Teste de frete aberto antes da instalação (campo em kg) | recusa com texto claro; nada é cotado |
| Sem JavaScript | salva como sempre, sem o aviso (a recusa de decimal e de "0" continua no servidor) |
| Duas abas com valores diferentes | vale a última gravação; as duas ficam no histórico (igual a hoje) |
| Opção sem pacote e produto sem peso | linha "sem peso e medidas: o frete desta opção não é calculado" no resumo (R-209 igual) |
| Peça em branco com opção só de pacote | continua válido (peso da peça em branco) |
| Pessoa sem `products.write` | vê o resumo e os valores, sem formulários |

## 6. Rollback
Reverter o commit do PR: volta o campo em kg e a seção na aba Venda. Sem migration, sem dado novo; nada a desfazer no banco.

**Cuidado ao voltar (revisão r273):** o código antigo não conhece o campo em gramas. Uma aba de produto aberta com a versão NOVA e enviada para o código ANTIGO grava o peso em BRANCO e diz "salvo" (produto sem peso fica sem frete no carrinho). Depois de voltar: peça para recarregar o painel (fechar as abas de produto abertas) e conferir o peso dos produtos salvos nesse intervalo.

## 7. Testes
- Unitários: `src/modules/products/__tests__/weight-input.test.ts` (gramas, decimal recusado, regra de 10×), `src/components/admin/__tests__/peso-um-lugar.test.ts` (estrutura das abas).
- Banco: `tests/db/r235-peso-um-lugar.test.ts` (gravação em gramas idêntica à de antes, aba antiga recusada sem apagar o peso, decimal recusado, pacote volta para a aba certa, cotação de frete igual).
- E2E: `tests/e2e/peso-um-lugar.spec.ts` (5 cenários em computador e celular = 10 testes: um lugar só, aviso de 10×, confirmação presa ao valor mostrado, Testar frete em gramas, decimal recusado).
- Provas antes/depois: `docs/evidence/R-235/`.
