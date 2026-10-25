# Tema escuro sem peças brancas e com contraste — lote L2

> [Índice da documentação](../README.md) › **Funcionalidades**

> Lote **L2** da auditoria de design de 24/10/2026 (Visual 3). O dono aprovou o lote pela prévia. Branch `claude/visual3-l2-tema-escuro`,
> base `main` `d8d191e` (já com o #113, que pôs `color-scheme` no painel). Escrito ANTES do código. Precisa do "sim" do dono nas capturas
> antes/depois (computador e celular, claro e escuro), registrado no PR pela coordenação.

## 1. O problema (visto nas capturas)
- **Loja no escuro:** os controles nativos do navegador (bolinhas de escolha, caixinhas de marcar) aparecem **brancos**, porque a loja não
  declara `color-scheme`. Em "Nova conversa" (Dúvida/Problema/Reclamação), as três bolinhas parecem **todas marcadas**.
- **Painel no escuro:** o texto cinza de apoio das telas mais antigas tem contraste baixo em 22 telas (axe-core), abaixo do mínimo de 4,5:1:
  - `text-slate-500`: 3,2–3,5:1;
  - `text-slate-600`: 2,2:1 (Busca → termo);
  - `text-amber-700`: 3,2:1.

  O #113 já resolveu os controles nativos e as barras de rolagem do **painel**; o contraste do texto continua.

## 2. O que muda (só CSS, num bloco próprio no fim do `src/app/globals.css`)
1. **Loja:** `color-scheme: light` no claro e `dark` no escuro, no `.store`. Os controles nativos passam a seguir o tema.
2. **Painel, só no escuro:** três tons de texto do Tailwind são remapeados dentro do `.adm`, do mesmo jeito que o painel já remapeia a
   escala `slate` (bloco "Painel admin — tokens semânticos"):

   | Tom | Antes | Depois | Contraste sobre o fundo do cartão (#212226) |
   |---|---|---|---|
   | `slate-500` | #6c6f77 | #9b9da4 | 3,2:1 → 5,9:1 |
   | `slate-600` | #53565d | #a9abb1 | 2,2:1 → 6,9:1 |
   | `amber-700` | #bb4d00 | #f0b45a | 3,2:1 → 8,6:1 |

   Esses três tons aparecem no painel **só como cor de texto** (conferido no código): nenhum fundo, borda ou gráfico muda. O tema claro
   não muda.

**Bloco separado:** o L1 (#119) e o L6 (#125), ainda na fila, também mexem no `globals.css`, em outros trechos. Este lote só acrescenta um
bloco no fim, para a junção ficar limpa.

## 3. Impacto
- **Loja:** controles nativos no escuro (formulários de conta, atendimento, checkout).
- **Painel:** texto de apoio no escuro de todas as telas antigas.
- **Testes:** novo `src/components/__tests__/l2-tema-escuro.test.ts`. Ele lê o CSS e calcula o contraste dos tons novos contra os três
  fundos do painel escuro; também confere que os tons só aparecem como `text-*`.

## 4. Cenários de falha
| Falha | Efeito | Como notar |
|---|---|---|
| Um desses tons passa a ser usado como fundo no painel | fundo claro no escuro | teste: só `text-` usa esses tons |
| Algum controle nativo da loja fica estranho no escuro | campo com aparência diferente | capturas do escuro (computador e celular) |

## 5. Rollback
Reverter o PR. Só CSS, sem dado, migration ou configuração.
