# Página de Frete mais fácil (`/admin/frete`)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Pedido do dono (16/10/2026, "pode" para o item 1 do "Frete mais fácil"): a página de Frete deve guiar quem não é técnico, na
> ordem em que as coisas acontecem, com um exemplo em cada campo e textos de ajuda curtos. Branch `claude/uiux-frete`, base
> `main` `2f7b49b`. Escrito ANTES do código. **Nenhuma regra de frete muda.** Precisa do "sim" do dono (capturas antes/depois
> em `coordenacao\capturas\frete\`) e de revisão independente (a página configura o que o checkout cobra).

## 1. Regra de ouro: só a página muda, nunca o frete
- **Não mudam:** as server actions (`saveOriginAction`, `addRuleAction`, `removeRuleAction`, `saveTableOptionsAction`,
  `testQuoteAction`), o nome e o tipo de cada campo enviado, a validação, o serviço (`shipping-admin.service`), a cotação
  (`shipping.service`) e os painéis de impacto (`shipping.origin`, `shipping.free_above`, `shipping.table`).
- **Não mudam:** as âncoras `#tabela` e `#testar` (outras telas apontam para elas), nem os nomes que os testes de ponta a ponta
  usam: "CEP de destino", "Produto", "Quantidade", "Peso (kg)", "Altura (cm)", "Largura (cm)", "Comprimento (cm)", o botão
  "Testar frete" e o texto "Ou informe o pacote manualmente". Os testes procuram esses nomes por **trecho**: nenhum outro campo
  da página pode ter "produto", "quantidade" etc. no rótulo ou na ajuda (o teste novo confere isso).
- Muda: a **ordem** das seções, os **textos** (títulos, descrições, ajudas, exemplos nos campos) e onde ficam os avisos.

## 2. A nova ordem (a ordem em que as coisas acontecem)
1. **De onde sai e retirada** — o CEP de onde você despacha e, se quiser, o endereço de retirada na loja.
2. **Melhor Envio (principal)** — explica que a cotação é **automática**, que precisa do CEP de origem e do **peso e das medidas
   de cada produto**, mostra a situação da conexão e os produtos que ainda estão sem medidas (com link para cada um).
3. **Tabela própria (opcional)** — os valores por faixa de CEP e peso, com o aviso "Usa o Melhor Envio? Então não precisa desta
   tabela" e um exemplo completo de faixa.
4. **Testar frete** — mostra o que o checkout ofereceria, com exemplos nos campos.

## 3. Os exemplos e os textos
- Cada campo ganha um exemplo (no próprio campo e/ou na ajuda): CEP de origem `01001-000`; retirada "Rua das Flores, 100 —
  Centro, São Paulo/SP (seg. a sex., 9h às 17h)"; nome da tabela `Motoboy SP`; frete grátis a partir de `300,00`; faixa **CEP
  `01000-000` a `05999-999`, até `5` kg, R$ `20,00`, `1` dia útil — Motoboy SP**; teste com CEP `04567-000`, quantidade 2,
  pedido de `350,00`, pacote de `0,5` kg e `10 × 15 × 20` cm.
- **Linguagem simples**, sem sigla técnica: "Melhor Envio" é explicado como "calcula o frete sozinho, com as transportadoras".
- **Duas frases do texto antigo estavam imprecisas, e o novo texto diz o que o código faz:**
  - Antes: "A faixa mais barata que cobre o CEP e o peso é a oferecida." Na verdade, `InternalTableProvider` usa a **primeira**
    faixa cadastrada que cobre o CEP e o peso (`rules.find`), e as faixas são guardadas na ordem em que foram cadastradas.
    Agora: "Se duas faixas cobrirem o mesmo CEP e peso, vale a que foi cadastrada primeiro: evite faixas que se sobrepõem."
    (Se a regra deveria ser "a mais barata", é decisão do dono e um PR de frete, não deste.)
  - Antes: "Frete grátis **acima de**". O código usa `subtotal >= valor` ("a partir de"). Agora: "Frete grátis **a partir de**".
- **A tabela é reserva do Melhor Envio:** `shipping.service` só consulta a tabela quando o Melhor Envio não está configurado,
  falha ou não responde (`internal_table` é pulada se o Melhor Envio devolveu opções). O texto diz isso, sem prometer o contrário.

## 4. Falhas e cenários
| Cenário | Como fica |
|---|---|
| Melhor Envio não configurado | A seção 2 explica que é configuração técnica (a credencial fica no servidor, não no painel) e que, enquanto isso, a tabela própria atende |
| Melhor Envio em modo teste | "Conectado ao ambiente de TESTE: os valores são de teste, não os reais" |
| Sem CEP de origem | A ajuda do campo diz que, sem ele, o Melhor Envio não calcula |
| Produto sem peso/medidas | Aviso na seção 2, com o nome e o link de cada um (até 5; o resto vira "e mais N") |
| Tabela desligada ou sem faixas | O selo mostra "Desligada"; a lista vazia explica o que fazer |
| Duas faixas que se sobrepõem | O texto avisa que vale a primeira cadastrada |
| Frete grátis vazio | "Vazio = sem frete grátis" (como antes) |
| Nenhuma opção cobre o CEP | A frase do topo continua: a compra fica bloqueada, nunca vira frete grátis |
| Celular | As seções empilham; campos em coluna; nada depende de mouse |
| Quem não tem `settings.write` | Não abre a página (a regra de sempre; a página continua exigindo o serviço) |

## 5. Rollback
Reverter o PR. Não há migration, dado, configuração nem rota nova; o frete cobrado no checkout não depende desta mudança.

## 6. Testes (escritos antes)
- `src/components/admin/__tests__/frete-page.test.ts` (lê o código das telas, como os de Financeiro e Custos): a ordem das
  quatro seções; as ações, os campos e os painéis de impacto **iguais aos de antes**; as âncoras; os exemplos; o aviso "Usa o
  Melhor Envio?…"; a explicação de peso e medidas; os dois textos corrigidos; e a trava dos nomes que os testes de ponta a ponta
  procuram por trecho.
- Os testes de ponta a ponta existentes (`fluxos-criticos`: "frete: testar CEP coberto e não coberto") continuam valendo e rodam no CI.
- Evidência: `docs/evidence/frete-mais-facil/`. Capturas antes/depois (computador e celular) em `coordenacao\capturas\frete\`.
