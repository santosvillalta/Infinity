import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * r239 M1: se o binário nativo do sharp faltar (imagem sem libvips, outra arquitetura, `--ignore-scripts`), o `import("sharp")` LANÇA. A promessa da rota é
 * "nunca 500, nunca imagem quebrada": a loja continua exibindo o ORIGINAL. Aqui o módulo `sharp` é trocado por um que falha ao carregar.
 */
let root: string;
beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "fotos-sem-sharp-"));
  await mkdir(path.join(root, "products", "p1"), { recursive: true });
  await writeFile(path.join(root, "products", "p1", "a.png"), Buffer.from("conteudo-do-original"));
  vi.resetModules();
  vi.doMock("sharp", () => { throw Object.assign(new Error("Could not load the \"sharp\" module using the linux-x64 runtime"), { code: "ERR_DLOPEN_FAILED" }); });
  vi.doMock("@/integrations/storage/local/local-storage", () => ({ uploadRoot: () => root }));
});
afterAll(async () => { vi.doUnmock("sharp"); vi.doUnmock("@/integrations/storage/local/local-storage"); vi.resetModules(); await rm(root, { recursive: true, force: true }); });

describe("sharp indisponível", () => {
  it("o módulo do serviço carrega (não lança no import) e serve() devolve o ORIGINAL", async () => {
    const { createVariantService, resetSharpLoadForTests } = await import("../service");
    resetSharpLoadForTests();
    const r = await createVariantService({ root }).serve(["products", "p1", "a.png"], 480);
    expect(r.kind).toBe("original");
    if (r.kind === "original") { expect(r.data.toString()).toBe("conteudo-do-original"); expect(r.contentType).toBe("image/png"); }
  });
  it("a rota /fotos responde 200 com o original e cache curto — nunca 500", async () => {
    const { GET } = await import("@/app/fotos/[v]/[w]/[...path]/route");
    const parts = ["products", "p1", "a.png"];
    const r = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ v: "v1", w: "480", path: parts }) });
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await r.text()).toBe("conteudo-do-original");
  });
  it("não cria a pasta de variantes", async () => {
    const { readdir } = await import("node:fs/promises");
    expect(await readdir(root)).toEqual(["products"]);
  });
});
