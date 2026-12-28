/**
 * R-230 — regra: o que roda DENTRO de uma transação usa só o cliente da própria transação, nunca o `db` global (que ocuparia outra
 * conexão do conjunto). Lê o código de `src` com o compilador do TypeScript e segue as chamadas a partir de cada `$transaction`.
 *
 * Enxerga: chamada direta, função passada adiante, função vinda de `await import`, parâmetro `= db`, `x ?? db` e `x ? … : db…` (vale só
 * quando quem chama não passa x), e o corpo entregue a um ajudante que abre a transação (`locked(async (tx) => …)`).
 * Não enxerga: chamada por interface, função recebida em parâmetro por outro caminho (opções como `beforeEdit`) nem chamada externa
 * (`fetch`) com a transação aberta — nesses casos a revisão confere à mão.
 */
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const rel = (f: string) => path.relative(ROOT, f).replace(/\\/g, "/");

/** Caminhos já conhecidos, fora do que o cliente da loja aciona. Só diminui: caminho novo falha, caminho corrigido tem de sair daqui. */
const PENDENTES = [
  "src/modules/marketplace/ml-connection.service.ts > withRefreshLock",
  "src/modules/security-alerts/alerts.service.ts > scanSecurityAlerts",
];

type Guard = { index: number; prop?: string };
type Use = { path: string; guard?: Guard };
type Fn = ts.FunctionLikeDeclaration;

function analyze() {
  const cfg = ts.getParsedCommandLineOfConfigFile(path.join(ROOT, "tsconfig.json"), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} })!;
  const files = cfg.fileNames.filter((f) => /^src\//.test(rel(f)) && !/__tests__|\/generated\//.test(rel(f)));
  const program = ts.createProgram(files, cfg.options);
  const checker = program.getTypeChecker();
  const sources = program.getSourceFiles().filter((s) => /^src\//.test(rel(s.fileName)) && !/__tests__|\/generated\//.test(rel(s.fileName)));
  const at = (n: ts.Node) => `${rel(n.getSourceFile().fileName)}:${n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line + 1}`;

  const dbModule = program.getSourceFiles().find((s) => rel(s.fileName) === "src/lib/db.ts")!;
  const dbSymbol = checker.getExportsOfModule(checker.getSymbolAtLocation(dbModule)!).find((s) => s.name === "db")!;
  const real = (s: ts.Symbol | undefined) => (s && s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s);
  const symbolOf = (id: ts.Identifier) => real(ts.isShorthandPropertyAssignment(id.parent) && id.parent.name === id
    ? checker.getShorthandAssignmentValueSymbol(id.parent) : checker.getSymbolAtLocation(id));
  const isDb = (n: ts.Node): boolean => ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && symbolOf(n) === dbSymbol;
  const inside = (n: ts.Node, box: ts.Node) => n.getSourceFile() === box.getSourceFile() && n.pos >= box.pos && n.end <= box.end;

  /** A função por trás de um nome chamado ou passado adiante. */
  function functionOf(expr: ts.Expression): Fn | null {
    if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) return expr;
    const name = ts.isPropertyAccessExpression(expr) ? expr.name : expr;
    if (!ts.isIdentifier(name)) return null;
    for (const d of symbolOf(name)?.declarations ?? []) {
      if (!/^src\//.test(rel(d.getSourceFile().fileName)) || /\/generated\//.test(rel(d.getSourceFile().fileName))) continue;
      if ((ts.isFunctionDeclaration(d) || ts.isMethodDeclaration(d)) && d.body) return d;
      if ((ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d) || ts.isPropertyDeclaration(d)) && d.initializer
        && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) return d.initializer;
    }
    return null;
  }

  /** O que a chamada resolve pelo tipo: pega a função desestruturada de `await import(…)`. */
  function declaredBy(call: ts.CallExpression): Fn | null {
    const d = checker.getResolvedSignature(call)?.declaration;
    if (!d || !/^src\//.test(rel(d.getSourceFile().fileName)) || /\/generated\//.test(rel(d.getSourceFile().fileName))) return null;
    return (ts.isFunctionDeclaration(d) || ts.isMethodDeclaration(d) || ts.isArrowFunction(d) || ts.isFunctionExpression(d)) && d.body ? d : null;
  }

  /** De qual parâmetro de `fn` vem esta expressão (`x` ou `x.prop`). */
  function parameterOf(fn: Fn, expr: ts.Node): Guard | null {
    const base = ts.isPropertyAccessExpression(expr) ? expr.expression : expr;
    if (!ts.isIdentifier(base)) return null;
    const symbol = symbolOf(base);
    const index = fn.parameters.findIndex((p) => ts.isIdentifier(p.name) && symbolOf(p.name) === symbol);
    return index < 0 ? null : { index, prop: ts.isPropertyAccessExpression(expr) ? expr.name.text : undefined };
  }
  /** `db` só usado quando o parâmetro não veio: `x ?? db`, `x || db`, `x ? … : db…`. */
  function guardOf(fn: Fn, ref: ts.Node): Guard | undefined {
    for (let n: ts.Node = ref; n !== fn && n.parent; n = n.parent) {
      const p = n.parent;
      if (ts.isBinaryExpression(p) && p.right === n && (p.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || p.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
        const g = parameterOf(fn, p.left); if (g) return g;
      }
      if (ts.isConditionalExpression(p) && p.whenFalse === n) { const g = parameterOf(fn, p.condition); if (g) return g; }
    }
    return undefined;
  }
  const comparison = (n: ts.Node) => ts.isBinaryExpression(n.parent) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(n.parent.operatorToken.kind);

  const memo = new Map<Fn, Use[]>();
  function usesOf(fn: Fn, stack: Set<Fn>): Use[] {
    const known = memo.get(fn); if (known) return known;
    if (stack.has(fn)) return [];
    stack.add(fn);
    const out: Use[] = [];
    fn.parameters.forEach((p, index) => { if (p.initializer && isDb(p.initializer)) out.push({ path: `parâmetro com padrão db (${at(p)})`, guard: { index } }); });
    if (fn.body) walk(fn, fn.body, out, stack);
    stack.delete(fn);
    if (stack.size === 0) memo.set(fn, out);
    return out;
  }
  /** Os usos de uma chamada, já descontado o que os argumentos passados resolvem. */
  function fromCall(caller: Fn, callee: Fn, args: readonly ts.Expression[] | null, label: string, stack: Set<Fn>): Use[] {
    const out: Use[] = [];
    for (const use of usesOf(callee, stack)) {
      if (!use.guard) { out.push({ path: `${label} → ${use.path}` }); continue; }
      if (args === null) continue;                                   // passada adiante: quem chama decide os argumentos
      let arg: ts.Expression | undefined = args[use.guard.index];
      if (arg && use.guard.prop && ts.isObjectLiteralExpression(arg)) {
        const prop = arg.properties.find((p) => p.name && p.name.getText() === use.guard!.prop);
        arg = !prop ? undefined : ts.isPropertyAssignment(prop) ? prop.initializer : ts.isShorthandPropertyAssignment(prop) ? prop.name : arg;
      }
      if (!arg || isDb(arg) || arg.getText() === "undefined") { out.push({ path: `${label} (sem cliente) → ${use.path}` }); continue; }
      const through = parameterOf(caller, arg);                       // repassa um parâmetro opcional: a condição sobe
      if (through && caller.parameters[through.index]!.questionToken) out.push({ path: `${label} → ${use.path}`, guard: through });
    }
    return out;
  }
  function walk(fn: Fn, node: ts.Node, out: Use[], stack: Set<Fn>) {
    if (ts.isTypeNode(node)) return;
    if (isDb(node)) { if (!comparison(node)) out.push({ path: `db em ${at(node)}`, guard: guardOf(fn, node) }); return; }
    if (ts.isCallExpression(node)) {
      const callee = functionOf(node.expression) ?? declaredBy(node);
      if (callee && callee !== fn && !inside(callee, fn)) out.push(...fromCall(fn, callee, node.arguments, `${node.expression.getText().slice(0, 40)}() ${at(node)}`, stack));
      for (const a of node.arguments) if (ts.isIdentifier(a)) {
        const passed = functionOf(a);
        if (passed && !inside(passed, fn)) out.push(...fromCall(fn, passed, null, `passa ${a.text} ${at(node)}`, stack));
      }
    }
    ts.forEachChild(node, (child) => walk(fn, child, out, stack));
  }

  const nameOfOwner = (n: ts.Node): string => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
      if ((ts.isFunctionDeclaration(p) || ts.isMethodDeclaration(p)) && p.name) return p.name.getText();
      if (ts.isVariableDeclaration(p) && p.initializer && ts.isArrowFunction(p.initializer)) return p.name.getText();
    }
    return "?";
  };
  const calls: ts.CallExpression[] = [];
  for (const sf of sources) { const visit = (n: ts.Node) => { if (ts.isCallExpression(n)) calls.push(n); ts.forEachChild(n, visit); }; visit(sf); }

  const roots: { at: string; owner: string; body: Fn }[] = [];
  const unresolved: string[] = [];
  /** Se `expr` é um parâmetro de uma função que envolve `from`, os corpos que os chamadores dela entregam; senão null. */
  function handedTo(from: ts.Node, expr: ts.Expression): ts.Expression[] | null {
    if (!ts.isIdentifier(expr)) return null;
    const symbol = symbolOf(expr);
    for (let p: ts.Node | undefined = from.parent; p; p = p.parent) {
      if (!ts.isFunctionLike(p)) continue;
      const index = p.parameters.findIndex((x) => ts.isIdentifier(x.name) && symbolOf(x.name) === symbol);
      if (index < 0) continue;
      let callers = calls.filter((c) => functionOf(c.expression) === p);
      // método de um objeto usado por interface (`store.withRefreshLock(…)`): os chamadores são achados pelo nome
      if (!callers.length && ts.isMethodDeclaration(p)) { const name = p.name.getText(); callers = calls.filter((c) => ts.isPropertyAccessExpression(c.expression) && c.expression.name.text === name); }
      return callers.map((c) => c.arguments[index]).filter((a): a is ts.Expression => !!a);
    }
    return null;
  }
  const addRoots = (where: string, owner: string, passed: ts.Expression[]) => {
    const bodies = passed.map((a) => functionOf(a));
    if (!bodies.length || bodies.some((b) => !b)) unresolved.push(where);
    for (const b of bodies) if (b) roots.push({ at: at(b), owner, body: b });
  };
  for (const call of calls) {
    if (!ts.isPropertyAccessExpression(call.expression) || call.expression.name.text !== "$transaction") continue;
    const first = call.arguments[0];
    if (!first || ts.isArrayLiteralExpression(first)) continue;
    const owner = `${rel(call.getSourceFile().fileName)} > ${nameOfOwner(call)}`;
    const body = functionOf(first);
    if (!body) { addRoots(at(call), owner, handedTo(call, first) ?? []); continue; }   // `$transaction(work)`
    roots.push({ at: at(call), owner, body });
    // ajudante: `db.$transaction(async (tx) => { …; return fn(tx); })` — os corpos são os `fn` que os chamadores entregam
    const inner = (n: ts.Node) => {
      if (ts.isCallExpression(n) && !functionOf(n.expression)) { const passed = handedTo(call, n.expression); if (passed) addRoots(at(call), owner, passed); }
      ts.forEachChild(n, inner);
    };
    inner(body);
  }

  const findings: { owner: string; at: string; path: string }[] = [];
  for (const root of roots) {
    const out: Use[] = [];
    if (root.body.body) walk(root.body, root.body.body, out, new Set());
    for (const use of out) findings.push({ owner: root.owner, at: root.at, path: use.path });
  }
  return { roots, findings, unresolved };
}

describe("R-230: dentro de uma transação, só o cliente da própria transação", () => {
  const result = analyze();

  it("a leitura achou as transações de src e resolveu todos os corpos", () => {
    expect(result.roots.length).toBeGreaterThan(200);
    expect(result.unresolved).toEqual([]);
  });

  it("os corpos entregues a um ajudante entram na conta", () => {
    expect(result.roots.filter((r) => r.owner === "src/modules/guides/guides.service.ts > locked").length).toBeGreaterThan(3);
  });

  it("nenhum caminho novo chega ao db global", () => {
    const news = result.findings.filter((f) => !PENDENTES.includes(f.owner)).map((f) => `${f.at}: ${f.path}`);
    expect([...new Set(news)]).toEqual([]);
  });

  it("os pendentes listados ainda existem (corrigiu? tire da lista)", () => {
    expect([...new Set(result.findings.map((f) => f.owner).filter((o) => PENDENTES.includes(o)))].sort()).toEqual([...PENDENTES].sort());
  });
});
