# Páginas institucionais e de erro no molde da loja — lote L5

> [Índice da documentação](../README.md) › **Funcionalidades**

> Lote **L5** da auditoria de design de 24/10/2026 (Visual 3). O dono aprovou o lote pela prévia. Branch
> `claude/visual3-l5-institucionais`, base `main` `e92c969`. Escrito ANTES do código. Precisa do "sim" do dono nas capturas
> antes/depois (computador e celular, claro e escuro), registrado no PR pela coordenação.

## 1. O problema (visto nas capturas da `main`)
- **Institucionais** (Sobre, Contato, Privacidade, Trocas, Envio, Garantia, Termos): parecem de outro site.
  - o título é pequeno e fica colado no cabeçalho, sem trilha;
  - o texto fica solto sobre o fundo, com centenas de pixels vazios até o rodapé;
  - no Contato, "Assunto geral" e "Nota fiscal" são texto solto ao lado de dois cartões, e o WhatsApp, o canal principal da loja, é só
    uma palavra sublinhada.
- **404 geral** (endereço que não existe): tem só o logotipo, sem menu, busca nem rodapé. O 404 de produto já tem busca e caminhos.
- **"Link vencido"** (`/conta/nao-fui-eu`, `/conta/cancelar-exclusao`): é só um cartão com uma frase, sem ícone e sem botão de volta.

## 2. O que muda (só molde; **nenhum texto legal ou de conteúdo é escrito ou alterado**)
1. **Institucionais** (`src/app/(storefront)/institucional/[slug]/page.tsx`):
   - trilha "Início › título";
   - linha curta acima do título: "Políticas da loja" nas políticas e "A Infinity" em Sobre e Contato;
   - título grande;
   - o conteúdo vai para um **cartão de leitura** centralizado (largura confortável para ler).

   No fim de cada página entra o bloco **"Ficou com alguma dúvida?"**:
   - botão "Falar no WhatsApp", só quando o número existe em Dados da empresa;
   - "Outros contatos", fora da própria página de Contato.

   O texto da página continua vindo do painel (Políticas) exatamente como hoje. O aviso "Este conteúdo está em elaboração…"
   **continua igual**, porque é conteúdo do dono e a coordenação trata disso com ele.
2. **Contato:**
   - "Assunto geral" e "Nota fiscal" viram cartões iguais aos outros dois;
   - o WhatsApp vira botão com ícone, e o e-mail continua como link;
   - mesmos textos, canais e `data-testid`.
3. **404 geral** (`src/app/not-found.tsx`):
   - o cabeçalho leve ganha os links principais (Produtos, Manutenção, Orçamento);
   - o corpo passa a ser **o mesmo do 404 de produto**: busca e os 3 caminhos (o componente é reaproveitado);
   - entra um rodapé simples com as políticas e o atendimento.

   Continua **sem consultar o banco**. Endereços inexistentes chegam muito de robôs, e o layout completo da loja faria 4 consultas por
   acesso.
4. **"Link vencido"** (componente novo `src/components/store/account/expired-link-notice.tsx`, usado pelas duas páginas):
   - ícone;
   - a **mesma frase** de hoje;
   - botões "Ir para a loja" e "Falar com o atendimento".

   O caminho do link válido (o formulário) não muda.

**Fica de fora (precisa de rota, fora deste lote):** o 404 de endereço inexistente **dentro de `/admin`** mostra a página da loja. Para
cair dentro do painel, é preciso uma rota "pega-tudo" em `/admin` (ou o `middleware`), o que mexe em rota e acesso. Fica anotado para
a coordenação decidir. O 404 de registro inexistente do painel (`notFound()`) já aparece dentro do painel.

## 3. Impacto
- **Loja:** as 7 institucionais, o 404 geral e as 2 telas de link vencido. Painel: nenhum.
- **Testes:**
  - novo `src/components/store/__tests__/l5-institucionais.test.ts`, que lê as telas: molde, textos iguais, `data-testid` mantidos e 404 sem banco;
  - continuam valendo `stats-notice.test.ts` (canal de privacidade) e `seo.service.test.ts` (página indexável) e o E2E
    `lgpd-estatistica` (canal, escolha).
- **SEO:** a trilha é só visual. `generateMetadata` e as regras de indexação do #114 não mudam.

## 4. Cenários de falha
| Falha | Efeito | Como notar |
|---|---|---|
| Um texto legal ou o aviso "em elaboração" muda sem querer | conteúdo do dono alterado | teste confere as frases exatas |
| O botão do WhatsApp aparece sem número configurado | link vazio | teste: o botão só existe com `contact.whatsappUrl` |
| O 404 geral passa a consultar o banco | carga extra com robôs | teste: `not-found.tsx` não importa services nem o layout da loja |

## 5. Rollback
Reverter o PR. Só molde, um componente de aviso e um reaproveitamento, sem dado, migration ou configuração.
