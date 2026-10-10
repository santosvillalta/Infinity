/**
 * Bloco 1 — prova ESTÁTICA de que o caminho de preparação de propostas não alcança escrita comercial. Complementa a
 * prova no banco (tests/db/ai-proposals.test.ts), que confere que nenhuma linha comercial muda.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(path.resolve(p), "utf8");
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");   // sem comentários
const ROUTES = ["src/app/(admin)/admin/ia/propostas/cancelar/route.ts", "src/app/(admin)/admin/ia/propostas/repreparar/route.ts", "src/app/(admin)/admin/ia/propostas/[id]/route.ts"];
const PREP = ["src/modules/ai/agent/proposal-tools.ts", "src/modules/ai/agent/proposals.service.ts", "src/modules/ai/agent/proposal-model.ts", ...ROUTES];
/** funções que GRAVAM dado comercial, mexem em pedido/pagamento ou falam com cliente — nenhuma pode ser importada aqui */
const WRITERS = /\b(createProduct|updateProduct|setProductStatus|archiveProduct|addImage|createOffer|updateOffer|recordMovement|recordInventoryCount|adjustStock|reverseMovement|reserve|consume|release|savePromotion|createPromotion|updatePromotion|pausePromotion|endPromotion|resumePromotion|discardDraft|setChannelPrice|setPriceTiers|setProductCost|changeOrderStatus|cancelOrder|registerShipment|refundOrder|requestRefund|cancelOrderPayment|convertQuoteToOrder|sendEmail|notify\w*|executeConfirmedTool|addSearchAlias|deactivateSearchAlias|updateSetting)\b/;

describe("Bloco 1 — sem caminho de execução comercial (análise estática)", () => {
  it("nenhum arquivo do caminho de preparação importa função de escrita comercial nem as ferramentas legadas", () => {
    for (const f of PREP) {
      const src = code(read(f));
      const imports = [...src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g)];
      for (const [, names, from] of imports) {
        expect(from, f).not.toMatch(/(^|\/)tools$|\/payments\/|\/notifications\/|\/orders\/|\/quotes\//);
        for (const n of names.split(",").map((x) => x.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]).filter(Boolean)) expect(n, `${f} importa ${n}`).not.toMatch(WRITERS);
      }
      expect(src, f).not.toMatch(/executeConfirmedTool|AI_TOOLS|\$executeRawUnsafe|\$queryRawUnsafe/);
    }
  });

  it("o catálogo de preparação só LÊ do banco; o service só escreve em ai_proposals (e auditoria)", () => {
    const tools = code(read("src/modules/ai/agent/proposal-tools.ts"));
    expect(tools).not.toMatch(/\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(|\$executeRaw|\$transaction/);
    const svc = code(read("src/modules/ai/agent/proposals.service.ts"));
    const writes = [...svc.matchAll(/(?:db|tx)\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g)].map((m) => m[1]);
    expect(new Set(writes)).toEqual(new Set(["aiProposal"]));
    for (const m of svc.matchAll(/\$executeRaw`([^`]*)`/g)) expect(m[1]).toMatch(/^\s*(SET LOCAL lock_timeout|SELECT pg_advisory_xact_lock|UPDATE ai_proposals|DELETE FROM ai_proposals)/);
  });

  it("não existe rota, botão nem estado de EXECUÇÃO", () => {
    const dir = path.resolve("src/app/(admin)/admin/ia/propostas");
    expect(readdirSync(dir).sort()).toEqual(["[id]", "cancelar", "repreparar"]);
    expect(existsSync(path.join(dir, "confirmar")) || existsSync(path.join(dir, "executar"))).toBe(false);
    const card = read("src/components/admin/ai-proposal-card.tsx") + read("src/components/admin/ai-chat.tsx");
    expect(code(card)).not.toMatch(/Confirmar e executar|\/propostas\/(confirmar|executar)|executing|succeeded/i);
    const sql = read("prisma/migrations/20261012120000_ai_proposals/migration.sql");
    expect(sql).toMatch(/CHECK \("status" IN \('awaiting_confirmation', 'expired', 'cancelled'\)\)/);
    expect(code(read("src/modules/ai/agent/proposals.service.ts"))).not.toMatch(/"executing"|"succeeded"|"needs_review"/);
  });

  it("as ferramentas legadas de aliases continuam fora do agente", () => {
    const dir = path.resolve("src/modules/ai/agent");
    const all = readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => code(read(path.join("src/modules/ai/agent", f)))).join("\n");
    expect(all).not.toMatch(/from ["']\.\.\/tools["']|executeConfirmedTool/);
  });
});
