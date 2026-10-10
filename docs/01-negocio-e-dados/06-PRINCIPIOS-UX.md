# 06 — Princípios de UX e arquitetura ("simples por fora, robusto por dentro")

> [Índice da documentação](../README.md) › **Negócio e dados**

> Princípio permanente do projeto, definido pelo proprietário. Vale para toda tela e toda decisão de produto a partir da Etapa 9; as telas das Etapas 6–8 serão revisadas por este critério na Etapa 21.

## 1. Complexidade interna ≠ complexidade de uso
O backend mantém histórico de custos e preços, auditoria, reservas, movimentos, bundles, aliases, canais, regras de preço, jobs, idempotência, concorrência e permissões. **O usuário não enxerga essa estrutura de uma vez.** A interface não reproduz o modelo de dados.

## 2. O que cada tela administrativa deve ter
- poucos campos; linguagem simples (sem jargão de banco/contabilidade); ações claras; **bons valores padrão**;
- busca e filtros fáceis; o importante visível; o avançado escondido atrás de "mais opções";
- nunca exigir do usuário algo que o sistema pode determinar sozinho (canal, vigência, autor, motivo, histórico).

Exemplo canônico — alterar preço:
```
Produto: Pixel P3.9        Oferta: 100 unidades
Preço atual: R$ 49,75      Novo preço: [________]      [Salvar]
```
O backend cuida de canal (`site`), histórico (`price_history`), auditoria, validação, vigência e permissão.

## 3. Tarefas rotineiras que precisam ser rápidas
Cadastrar/editar produto · alterar preço · consultar estoque · registrar entrada/saída · consultar pedidos · consultar custo · ver lucro/margem · criar promoção · acompanhar vendas.

## 4. Planilhas não são o núcleo
`custos-mestre.xlsx` e `gestao-lucro.xlsx` são fonte inicial, referência de validação e ferramenta externa do proprietário. Após a importação, o **PostgreSQL é a fonte de verdade**: produtos, preços, estoque, pedidos, custos e indicadores existem e mudam no sistema, sem tocar na planilha. Importação = operação de migração, nunca dependência operacional; nenhuma tela replica a planilha.

## 5. Regra de desempate
Entre duas soluções tecnicamente equivalentes, escolher a que mantém a mesma segurança/robustez e exige **menos decisões e menos preenchimento**. Simplificar escondendo complexidade atrás de serviços — nunca removendo regras do backend.

## 6. Checklist por tela (aplicado nas revisões)
1. Um objetivo claro por tela. 2. ≤ 6 campos visíveis por padrão. 3. Defaults preenchidos. 4. Erro em português simples, dizendo o que fazer. 5. Nada de IDs/UUIDs digitados à mão (selecionar, buscar). 6. Ação principal destacada, uma só.
