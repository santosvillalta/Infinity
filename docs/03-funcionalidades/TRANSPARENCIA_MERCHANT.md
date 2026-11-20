# Transparência para o Google Merchant (Arquiteto 41, 19/11/2026)

> [Índice da documentação](../README.md) › **Funcionalidades**

O Merchant Center reprovou os 17 produtos por "Deturpação" (18/11/2026). Parte da correção foi no painel (nome da loja "Infinity LED", endereço completo, página Sobre). Este PR cuida do que está no **código**, sem migration, sem dinheiro/estoque/acesso.

## O que mudou
| Item | Como | Por quê |
|---|---|---|
| Telefone por extenso | `formatBrPhone` (`src/modules/settings/phone-format.ts`) formata o número de `store.whatsapp_number` (com ou sem 55) como "(11) 97036-4657" e `tel:+55…`; `storeContact()` devolve `phoneDisplay`/`phoneTel`. Aparece no **rodapé** e no **Contato**, além do botão do WhatsApp. Número ausente/placeholder/inválido → nada aparece. | o cliente (e o Google) precisa ver um telefone escrito; **nada fixo no código** — troca no painel Empresa e vale na hora |
| Compatibilidade | produto **sem** compatibilidade cadastrada não mostra a seção "Compatibilidade e aplicação" nem o atalho "Compatibilidade"; no lugar, só "Não sabe se serve no seu painel? Envie o código da peça e a Infinity confirma" com o link de atendimento que já existe (`askHref`). Com dado cadastrado, tudo como antes. | todo produto mostrava "A compatibilidade deste item ainda não foi cadastrada" — texto que parece página incompleta |
| Logo | `BrandLogo` usa `storeDefaults.name` ("Infinity LED") como nome acessível padrão e o rodapé passa o nome configurado no painel; some o "Infinity Technology" do HTML da loja | o nome da loja é "Infinity LED" |

## Fora do código (não feito aqui, de propósito)
- **Alt da foto da gôndola ("…ao CEO Nestlé")**: não está no repositório — é o texto alternativo da foto cadastrada em *Trabalhos* no painel. Troque lá (dado comercial: este PR não mexe em dados).
- **Marca "Novastar" → "NovaStar"**: é o nome da marca cadastrada; o jeito certo é renomear em *Marcas* no painel (vale na página, no JSON-LD e no feed de uma vez). Não normalizei na exibição para não ter duas fontes do nome.
- Os arquivos `public/brand/*.svg` (logo como imagem) continuam com o título original da marca.

## Falhas consideradas
Número só com 8 dígitos, estrangeiro ou "[CONFIGURAR…]" → sem telefone (não mostra link quebrado); DDD com zero recusado; produto com compatibilidade continua com seção e atalho; telefone e convite têm alvo de toque de 44 px (min-h-11) no celular.

## Testes
`phone-format.test.ts`, `store-contact-phone.test.ts` (número do painel → telefone), `brand-logo.test.ts` (nome acessível), `tests/e2e/transparencia.spec.ts` (1440 e 390: sem seção "não cadastrada", sem atalho morto, logo sem "Infinity Technology", telefone por extenso/`tel:` — o E2E do telefone só roda onde o número está configurado — o seed do E2E usa o placeholder —; por isso a renderização do tel: no rodapé e no Contato é coberta sem banco por `contact-phone.test.ts`, que testa o componente `ContactPhone` usado nos dois lugares).

## Rollback
Reverter o PR (nenhum dado ou configuração muda).
