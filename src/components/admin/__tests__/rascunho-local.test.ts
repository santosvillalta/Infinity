import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ERROR_TEXT } from "@/lib/error-screen";

/** R-234 parte B: o rascunho local está LIGADO nos quatro lugares combinados, só neles, e a limpeza ao sair existe. Leitura de código (sem navegador). */
const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : "ARQUIVO AUSENTE");
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = path.join(d, n); return statSync(p).isDirectory() ? (n === "__tests__" || n === "node_modules" ? [] : walk(p)) : /\.tsx?$/.test(n) ? [p] : []; });

const GUARD = "src/components/admin/draft-guard.tsx";
const LAYOUT = "src/app/(admin)/admin/layout.tsx";

describe("peças do rascunho", () => {
  it("o componente existe, é de cliente e só guarda pelo módulo testado (nada de cookie nem rede; o armazenamento da ABA só para a marca de envio)", () => {
    const s = read(GUARD);
    expect(s).not.toBe("ARQUIVO AUSENTE");
    expect(s.startsWith('"use client"')).toBe(true);
    expect(s).toMatch(/from "@\/lib\/draft-store"/);
    expect(s).toMatch(/isDraftableField\(/);
    expect(s).not.toMatch(/document\.cookie|fetch\(|XMLHttpRequest|sendBeacon|indexedDB/);
    expect(s).toMatch(/window\.localStorage/);
    expect((s.match(/window\.sessionStorage/g) ?? []).length).toBe(1);        // r286 M1: só no auxiliar `sessionStore`, para a marca "este texto acabou de ser enviado"
  });
  it("não restaura sozinho: `apply` só roda dentro de `restore` (botão)", () => {
    const s = read(GUARD);
    const usos = s.match(/latest\.current\.apply\(/g) ?? [];
    expect(usos.length).toBe(1);
    expect(s).toMatch(/const restore = useCallback\(\(\) => \{[\s\S]{0,800}latest\.current\.apply\(r\.fields\)/);
    expect(s).toMatch(/Restaurar meu texto/); expect(s).toMatch(/Descartar/);
  });
  it("sem internet: aviso do desenho e Salvar desligado", () => {
    const s = read(GUARD);
    expect(s).toMatch(/Sem internet\./); expect(s).toMatch(/Não clique em Salvar agora/);
    expect(s).toContain("Os textos longos que você digitou estão guardados neste aparelho."); expect(s).not.toMatch(/neste computador/);   // "computador" não serve no celular; só os textos longos ficam guardados
    expect(s).toMatch(/b\.disabled = true/);
    expect(s).toMatch(/e\.preventDefault\(\)/);
  });
});

describe("o painel dá a pessoa certa e limpa ao sair", () => {
  it("o layout põe a pessoa (id da sessão do servidor) no contexto e roda a limpeza", () => {
    const s = read(LAYOUT);
    expect(s).toMatch(/<DraftScope userId=\{user\.id\}>/);
    expect(s).toMatch(/<DraftLifecycle \/>/);
  });
  it("r284 retoques: envio sem resposta é AVISO amarelo (a loja não sabe se salvou) e o aviso de texto não guardado fica colado ao campo, ligado por aria-describedby", () => {
    expect(read("src/lib/offline-action.ts")).toMatch(/unconfirmed: true/);
    expect(read("src/lib/admin-action.ts")).toMatch(/unconfirmed\?: boolean/);
    expect(read("src/components/admin/product-form.tsx")).toMatch(/<Alert kind=\{state\.unconfirmed \? "warn" : "error"\}>\{state\.error\}<\/Alert>/);
    expect(read("src/components/admin/partner-form.tsx")).toMatch(/<Feedback kind=\{state\.unconfirmed \? "warning" : "error"\} className="self-start">\{state\.error\}<\/Feedback>/);
    const g = read("src/components/admin/draft-guard.tsx");
    expect(g).toMatch(/insertAdjacentElement\("afterend", p\)/);
    expect(g).toMatch(/setAttribute\("aria-describedby"/);
    expect(g.slice(g.indexOf("export function DraftNotices"), g.indexOf("export function FormDraftGuard"))).not.toMatch(/data-draft-skipped/);
  });
  it("r284 M1: a tela de entrada (sessão vencida) NÃO apaga rascunho; só quem entra apaga o que não é dele", () => {
    const s = read(LAYOUT);
    expect(s).not.toMatch(/DraftSweepWhenSignedOut/);
    expect(read("src/components/admin/draft-guard.tsx")).not.toMatch(/DraftSweepWhenSignedOut/);
    expect(read("src/components/admin/draft-guard.tsx")).toMatch(/clearDraftsOfOthers\(storage\(\), userId\)/);
  });
  it("r286 M2: Restaurar TROCA — grava o que está na tela antes, não pula campo mexido, e recusa só se o digitado não ficou guardado", () => {
    const g = read(GUARD);
    const restore = g.slice(g.indexOf("const restore = useCallback"), g.indexOf("const discard = useCallback"));
    expect(restore.indexOf("flush();")).toBeGreaterThan(-1); expect(restore.indexOf("flush();")).toBeLessThan(restore.indexOf("apply(r.fields)"));
    expect(restore).toMatch(/canOverwrite\(/); expect(restore).toMatch(/c\.accept\(\)/);
    expect(g).not.toMatch(/el\.value !== el\.defaultValue/);                 // antes, um toque no campo fazia Restaurar não trazer nada
    expect(g).toMatch(/data-draft-kept/);
  });
  it("r286 B2: salvar ou responder no guia não fecha a faixa (a oferta continua até a pessoa decidir)", () => {
    const g = read(GUARD);
    expect(g.slice(g.indexOf("const succeeded = useCallback"), g.indexOf("const lastResult"))).toMatch(/setRecover\(c\.offer\(\)\)/);
    expect(read("src/components/admin/guides/guide-editor.tsx")).toMatch(/guard\.succeeded\(\{ payload: sent\.current \}\)/);
  });
  it("r287 B2/M1: o 2º clique em Restaurar troca mesmo; qualquer envio e qualquer tela sem resposta apagam a marca", () => {
    const g = read(GUARD);
    expect(g).toMatch(/keptRef\.current/);
    expect(g.slice(g.indexOf("const restore = useCallback"), g.indexOf("const discard = useCallback"))).toMatch(/!keptRef\.current && !c\.canOverwrite/);
    expect(g).toMatch(/const onSubmit = \(e: Event\) => \{ clearPending\(sessionStore\(\)\);/);
    expect(g).toMatch(/\[q, pathname, userId\]/);
    expect(g).toMatch(/c\.succeeded\(fields \?\? c\.sent \?\? screen, screen\)/);
  });
  it("r286 M1/M3/B3: o envio leva a própria identidade e o dono é quem tem a sessão agora (sem estado de módulo, sem eventos entre abas)", () => {
    const g = read(GUARD); const st = read("src/lib/draft-store.ts");
    expect(g).toMatch(/resolveSubmitted\(storage\(\), sessionStore\(\), userId, q, Date\.now\(\)\)/);
    expect(g).not.toMatch(/settleSubmitted|revokeDrafts|SIGNOUT_KEY|addEventListener\("storage"/);
    expect(g).toMatch(/claimOwner\(storage\(\), userId\)/);
    expect(st).not.toMatch(/^let revoked|settleSubmitted|revokeDrafts/m);
    expect(st).toMatch(/export function mayWrite/);
    expect(read("src/components/errors/admin-error.tsx")).toMatch(/clearPending\(window\.sessionStorage\)/);   // a tela de erro apaga a marca: a resposta de outra tela não pode atingir o texto
  });
  it("os dois formulários de \"Sair\" são marcados para a limpeza", () => {
    for (const f of ["src/components/admin/account-actions.tsx", "src/components/admin/account-actions-compact.tsx"]) {
      expect(read(f)).toMatch(/<form[^>]*data-sign-out/);
    }
  });
});

describe("ligado só onde combinado: produto, políticas, parceiros e guias", () => {
  it("produto", () => { expect(read("src/components/admin/product-form.tsx")).toMatch(/<FormDraftGuard name="produto" result=\{state\} \/>/); });
  it("sair da página (pagehide) só grava se há digitação pendente: recarregar não renova as 12 horas", () => { const g = read("src/components/admin/draft-guard.tsx"); expect(g).toMatch(/const onLeave = \(\) => \{ if \(timer\.current\) flush\(\); \};/); expect(g).toMatch(/addEventListener\("pagehide", onLeave\)/); expect(g).not.toMatch(/addEventListener\("pagehide", flush\)/); });
  it("produto — tela de EDITAR (formulário próprio, fora do product-form)", () => { expect(read("src/app/(admin)/admin/produtos/[id]/page.tsx")).toMatch(/<form action=\{A\.updateProductAction\}[^>]*><H \/><FormDraftGuard name="produto-editar" \/>/); });
  it("políticas (um rascunho por política)", () => { expect(read("src/app/(admin)/admin/politicas/page.tsx")).toMatch(/<FormDraftGuard name=\{`politica-\$\{atual\.key\}`\} \/>/); });
  it("parceiros", () => { expect(read("src/components/admin/partner-form.tsx")).toMatch(/<FormDraftGuard name=\{editing \? `parceiro-editar-\$\{id\}` : "parceiro-novo"\} result=\{state\} \/>/); });
  it("guias (o conteúdo inteiro, em modo controlado)", () => {
    const s = read("src/components/admin/guides/guide-editor.tsx");
    expect(s).toMatch(/useDraftGuard\(/); expect(s).toMatch(/name: "guia"/);
  });
  it("nenhum outro arquivo usa o rascunho (formulários com dado de cliente ficam de fora)", () => {
    const usam = walk("src").filter((f) => !f.replace(/\\/g, "/").endsWith("src/components/admin/draft-guard.tsx") && !f.includes(`${path.sep}lib${path.sep}draft-store`)
      && /FormDraftGuard|useDraftGuard/.test(readFileSync(f, "utf8"))).map((f) => f.replace(/\\/g, "/")).sort();
    expect(usam).toEqual([
      "src/app/(admin)/admin/politicas/page.tsx",
      "src/app/(admin)/admin/produtos/[id]/page.tsx",
      "src/components/admin/guides/guide-editor.tsx",
      "src/components/admin/partner-form.tsx",
      "src/components/admin/product-form.tsx",
    ]);
  });
  it("o formulário de política tem campo de código do aplicativo: o rascunho não pode levá-lo (só a caixa `text`)", () => {
    const s = read("src/app/(admin)/admin/politicas/page.tsx");
    expect(s).toMatch(/<StepUpField/);
    expect(s).toMatch(/<Textarea id="texto-politica" name="text"/);
  });
});

describe("textos que dependem do rascunho", () => {
  it("a tela de erro do PAINEL promete as 12 horas só para os textos longos; a loja e a tela de último recurso nunca", () => {
    expect(ERROR_TEXT.admin.body).toMatch(/12 horas/);
    expect(ERROR_TEXT.admin.body).toMatch(/guardado neste aparelho/);
    expect(ERROR_TEXT.admin.offline).toMatch(/12 horas/);
    for (const k of ["store", "global"] as const) expect(JSON.stringify(ERROR_TEXT[k])).not.toMatch(/12 horas|texto longo/);
  });
  it("o erro genérico das ações do painel não manda \"verificar os logs\" a quem não é técnico", () => {
    const s = read("src/lib/admin-action.ts");
    expect(s).not.toMatch(/Verifique os logs/);
    expect(s).toMatch(/Algo deu errado do nosso lado/);
  });
});

describe("ação do painel sem internet não vira tela de erro", () => {
  it("existe um envoltório único (`offlineAction`) e produto e parceiro o usam", () => {
    const o = read("src/lib/offline-action.ts");
    expect(o).toMatch(/unstable_rethrow/);
    expect(o).toMatch(/Não recebemos a confirmação\. Veja em outra aba se o \$\{item\} já aparece na lista antes de tentar de novo\. O que você digitou continua aqui\./);   // r284 B3: não afirma que nada foi enviado
    expect(o).not.toMatch(/Não deu para enviar/);
    expect(read("src/components/admin/product-form.tsx")).toMatch(/useActionState<ActionState, FormData>\(offlineAction\(action, "produto"\), \{\}\)/);
    expect(read("src/components/admin/partner-form.tsx")).toMatch(/useActionState\(offlineAction\(action, "parceiro"\), \{\}\)/);
  });
});
