# Nome da loja "Infinity LED", termo "receiver card" e filtro de Produtos (Arq 36, 11/11/2026)

> [Índice da documentação](../README.md) › **Funcionalidades**

## 1. Decisões do dono (10/11/2026)
- Nome da loja: **"Infinity LED"** (não "Infinity Technology").
- Termo da peça: **"receiver card"** no lugar de "placa receptora" (que continua como sinônimo na busca).

## 2. O que mudou no código
| Onde | Antes | Depois |
|---|---|---|
| `config/store.ts` `storeDefaults.name` (sufixo do `<title>` "… \| Nome", Open Graph, cabeçalho do painel, emissor do 2FA, nome inicial do seed) | Infinity Technology | Infinity LED |
| `DEFAULT_OG_IMAGE.alt` (`seo.service.ts`) | texto fixo | `storeDefaults.name` |
| Nome de reserva quando `store.name` falta (`store-contact.ts`, `email-layout.ts`, aviso de orçamento, WhatsApp do orçamento no painel) | texto fixo | `storeDefaults.name` |
| Rodapés fixos dos e-mails (atendimento, venda, avaliação, pergunta, nota fiscal, alertas de segurança) | "Infinity Technology — …" | `${storeDefaults.name} — …` |
| `EMAIL_FROM` padrão (`config/env.ts`, `.env.example`, `scripts/deploy/06-env.sh`) | Infinity Technology <…> | Infinity LED <…> |
| Início: selo acima do título | texto fixo | nome de **Empresa** (`store.name`) |
| Início, catálogo `/c` (descrição para o Google) e texto de apresentação | placas receptoras | receiver cards |
| Manutenção: palpite da peça (`config/maintenance.ts`) | Acho que é a placa receptora | Acho que é a receiver card |
| Ilustração do cartão sem foto (`artForCategory`) | categoria "Receiver Card" caía no desenho de módulo | reconhece receiver/receiving → desenho de placa |
| Prévia sem banco (`home-demo.ts`) | Placa receptora … | Receiver card … |

Ficou **igual de propósito**: o **logo** (o vetor diz "infinity technology"; trocar a arte é decisão visual do dono), o `aria-label`
do logo, o User-Agent enviado ao Melhor Envio (identificação técnica da integração), o texto do analista da Infinity AI (pausado) e
o nome do canal no seed.

## 3. O que é DADO (não muda com o deploy) — passo a passo do dono
1. **Nome da loja:** Painel › **Empresa** › "Nome da loja (nome fantasia)" = `Infinity LED` › Salvar (pede o código do aplicativo).
   Hoje está "Infinity Led" (L-e-d minúsculo); é este campo que aparece no feed do Google Shopping, no título da home, nos e-mails e
   no selo do início.
2. **Remetente dos e-mails:** o `EMAIL_FROM` do servidor (`.env.production`) é configuração de infraestrutura; o Arquiteto de
   servidor troca o nome para "Infinity LED" com a autorização do dono (o domínio e o endereço continuam os mesmos).
3. **Sinônimo na busca:** Painel › **Busca inteligente** › vocabulário › termo `placa receptora`, tipo "Sinônimo", destino a
   categoria **Receiver Card** › Salvar. Em 11/11 a busca do site por "placa receptora" achava 3 produtos (os que têm o termo no nome)
   e deixava de fora o DH7508-S e o kit; com o sinônimo, a categoria inteira aparece.

## 4. Filtro da lista de Produtos (erro de 10/11, digest 4073915450)
- **Causa:** com a Situação em "Todas", o formulário manda `status=` vazio; o filtro (`productListFilterSchema`) só aceitava ausente
  ou um valor válido → ZodError → "Application error". Acontecia em **qualquer** "Filtrar" com "Todas", não só com "Só os que precisam
  de revisão". Leitura do log: `coordenacao\evidencias\leitura-erro-admin-produtos-2026-11-10.md`.
- **Correção:** vazio (ou só espaços) = sem filtro, no schema (vale para todo chamador); valor inválido continua recusado. Os links de
  página agora mantêm busca, situação e "precisam de revisão" e omitem o que estiver vazio (antes a página 2 perdia o filtro de
  revisão e mandava `status=` vazio).
- **Teste:** `src/modules/products/__tests__/product-list-filter.test.ts`.

## 5. Impacto, falhas consideradas e rollback
- Sem migration, sem dado alterado, sem regra de preço/estoque/pedido. Títulos de produto com até 45 caracteres passam a ganhar o
  sufixo " | Infinity LED" (+15; antes " | Infinity Technology", +22, só até 38): títulos do dono (`seoTitle`) nunca são cortados.
- 2FA: contas que já têm o aplicativo configurado continuam funcionando (o emissor é só o rótulo no aplicativo); contas novas
  aparecem como "Infinity LED".
- **Rollback:** reverter o commit (nada a desfazer no banco).
