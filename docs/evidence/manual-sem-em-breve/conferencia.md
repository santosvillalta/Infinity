# Manual do dono sem "em breve" — conferência frase por frase (18/10/2026)

Só documentação. Base: `main` `afc7fb1`, branch `claude/manual-sem-em-breve`. Arquivos tocados: `docs/07-lancamento/MANUAL_DO_DONO.md`,
`docs/README.md` (a linha do Manual) e 3 linhas de `docs/07-lancamento/PLANO_DE_EMERGENCIA.md` (que ainda dizia que os alertas por e-mail
"chegam quando o PR de alertas entrar"). Nenhum código, schema, migration, RISK_REGISTER ou dado.

## Trechos que diziam "em breve" (antes) e o que virou (depois)
| Onde estava | O que dizia | Agora |
|---|---|---|
| Abertura | "o que ainda não entrou fica marcado em breve"; "o menu está sendo reorganizado" | só o capítulo 12 (PR #64) é marcado "depende do PR #64"; tabela "Onde fica cada coisa no painel" (os 8 grupos do menu) |
| Cap. 2, passo 4 | e-mail "Pedido enviado": "em breve vira está a caminho…" (#68) | o que o e-mail "Pedido N enviado: está a caminho" diz de verdade; regra de texto da transportadora/serviço/código (passo 3) |
| Cap. 8 (item "Dados da empresa") | contatos "em breve" no rodapé dos e-mails (#68) | quais e-mails levam e quais **não** levam o WhatsApp/e-mail da empresa (R-121) |
| Cap. 8 (item "Em breve") | 2FA no painel, sessão que expira, senha de novo, alertas por e-mail, plano de emergência | 8.1 a 8.6: entrar com código do celular (#69), ações que pedem o código, celular perdido, alertas (#70), emergência (#72) |
| Rodapé do Manual | "segurança e emergência (em breve, capítulo 8)" e "relatórios financeiros" como futuros | removidos; capítulo 11 (faturamento e lucro, #77); cap. 6 ganha "Falar com o cliente" na pós-venda (#79) |
| Novo, cap. 12 | — | aviso de venda por e-mail (#64), marcado "depende do PR #64" (conferido contra a branch do #64) |

Já estavam no Manual e foram só conferidos: backup fora do PC (#81, cap. 10). Corrigido de passagem: o cap. 7 dizia "Bloqueado" onde a
tela Status da loja mostra "Falta configurar" (`config/labels.ts`).

## Método
1. Cada frase nova ou alterada foi conferida contra o **código** (telas, serviços, `config/`, `scripts/ops/`), não só contra os documentos de desenho.
2. Autorrevisão com o modelo Opus (agente independente, só leitura), ~135 frases, capítulo 12 contra `origin/claude/owner-sale-notice`.
3. Resultado do revisor: ~113 OK; 22 com problema (7 erros ou promessas fortes demais, 9 parciais, 6 de ambiguidade/lacuna). **Os 22 foram corrigidos** no texto.

## Os 22 achados e a correção
| # | Achado | Correção |
|---|---|---|
| 1 | "o Status da loja confere o worker" — não confere | o painel não mostra worker parado; quem cuida do servidor confere |
| 2 | "o painel recusa frase de aviso" — só recusa site/e-mail/telefone/sinais (`: ! ? $`) | texto diz exatamente isso e pede só o nome |
| 3 | alerta mostra "e-mail mascarado", "valores mascarados", "MUDOU — confira" | quem = nome da pessoa (login errado: conta mascarada); nome/razão social/CNPJ inteiros; frase real do "MUDOU" |
| 4 | "o estorno à mão só vai ao pagador" como garantia | virou orientação de processo ("o sistema não confere") |
| 5 | e-mail da pós-venda "diz o mesmo" | é o e-mail da **conversa** da solicitação |
| 6 | tabela do Financeiro "dias sem venda como zero" | só o gráfico; a tabela lista os dias com venda |
| 7 | aviso "Esta ação pede a verificação…" para quem não ativou | quem não ativou é levado à ativação; frase trocada |
| 8 | "lista os 10 mais recentes" em todo alerta | só nos de aparelho novo, usuários, empresa e 2FA |
| 9 | "sessões encerradas" geram alerta | só "Encerrar todas as sessões do painel" e a derrubada por código errado |
| 10 | toda ação traz a linha "Confirmação" | só as que pedem o código |
| 11 | primeiro acesso: ordem e onde fica a chave | troca a senha, entra de novo, ativação abre sozinha; "Não consegue escanear?" |
| 12 | frete incompleto: "no máximo R$ X" | "no máximo isso" / "a loja bancou pelo menos isso" |
| 13 | "o dado some do e-mail" | só vale para expedições antigas; código inválido vira "ainda não informado" |
| 14 | "mudar a categoria" (eram duas ações) e "preço ativo" | as duas ações e o preço ativo listados |
| 15 | `ops:admin-reset-2fa` "num terminal interativo" | mantido como orientação ("deve rodar"), a senha aparece uma vez |
| 16 | resumo do pedido de orçamento/manutenção | orçamento: itens; manutenção: defeitos e fotos |
| 17 | regra de ouro na ordem inversa dos passos | "desative e, depois, derrube as sessões" |
| 18 | faltavam duas dicas da emergência | dois códigos diferentes em sequência; alerta de "aparelho novo" depois de encerrar todas |
| 19 | "viu a conversa" | inclui abrir a página do pedido/orçamento |
| 20 | frase de margem no parágrafo de Custos | movida para "Mais na tela" |
| 21 | README dizia que só o cap. 12 é marcado | "e uma frase do 8.5" |
| 22 | linguagem para o dono leigo | "versão atual do sistema"; sessão, IP, worker e auditoria explicados na primeira vez |

## Provas rodadas
- Âncoras internas do Manual: 23 de 23 batem com um título.
- `check-links` da documentação: OK (1014 arquivos de texto conferidos).
- Sonda `link-style` (`src/components/__tests__/link-style.test.ts`): 13 de 13.
- `tsc --noEmit`: limpo (nenhum código mudou).
- Busca de caminho local do PC em `docs/evidence` e nos arquivos tocados: nenhum.
- Nenhum "em breve", "quando ficar pronto" ou placeholder restante no Manual, exceto a marca deliberada "depende do PR #64".

## Para quem integrar
- Quando o #64 entrar na `main`: tirar a marca "depende do PR #64" (abertura, 8.5, cap. 12 e índice) e acrescentar "avisos por e-mail para a loja" à lista "loja" do 8.2.
- Fora do escopo (achado do revisor): a tela **Usuários** mostra "2 etapas pendente (obrigatória)" só para administrador; para financeiro, estoque e
  atendimento sem 2FA mostra "Sem 2 etapas" em tom neutro, embora o 2FA seja obrigatório para os quatro papéis. O Manual (8.1) está certo; é a tela que pode confundir.
- Rollback: reverter o commit (só texto).
