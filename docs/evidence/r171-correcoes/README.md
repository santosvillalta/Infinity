# Evidência — correções da revisão independente do #171 (perguntas públicas)

Revisão: `coordenacao/r171-revisao.md` (Fable 5.1, `af05b35a`, APROVADO COM RESSALVAS). Corrigido num commit próprio sobre a branch do PR 3
(empilhada sobre o #171, que entrou no pacote como estava, com o interruptor desligado).

| Achado | O que mudou | Prova |
|---|---|---|
| M-1 — datas e medidas recusadas como telefone | `text-guard.ts`: a barra `/` deixou de continuar a sequência de dígitos (telefone não usa barra; o CNPJ com barra tem regex própria) | `before-m1.log` (falha com "30/10/2026") → `after-m1.log` (9/9): "30/10/2026", "01/01/2025", "1000/1000", "1920/1080", "320/160 mm", "14:30" passam; telefones continuam recusados |
| M-2 — pendente sem decisão guardada sem prazo | limpeza `productQuestions`: pendente há mais de 90 dias pelo `created_at` é encerrada (`removed`, `decided_at`) com o texto apagado; desenho §6 e Política para colar atualizados | `before-m2-b6.log` (1 falha) → `after-m2-b6.log` (20/20) |
| B-3 — tela de exclusão/cópia sem as perguntas | `minha-conta/privacidade`: o arquivo cita perguntas e avaliações; a exclusão diz o que continua na loja sem o nome e como apagar antes | revisão do texto (sem teste) |
| B-6 — 3 testes de borda | produto despublicado esconde a pergunta; "minhas perguntas" não traz as de outra pessoa; "responder em particular" sem `support.reply` é recusado | passaram já no código do #171 (lacunas de cobertura, não defeitos) — `after-m2-b6.log` |

As demais baixas (B-1, B-2, B-4, B-5, B-7) ficam registradas para um PR de acompanhamento, sem efeito com o interruptor desligado.
