/** A linha do guia na categoria, provada pela PÁGINA (r261, B-4): o identificador vem do banco, não da mão do teste; e a falha fica no log (N-4). */
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GUIDE_IDS, GUIDE_TEXT_DEFAULTS } from "@config/guides";

const CATEGORY_ID = "00000000-0000-4000-8000-00000000ca7e";
const state = vi.hoisted(() => ({ texts: null as unknown, broken: false }));
const doc = {
  kind: "peca", crumb: "Qual CI", title: "Qual CI o módulo usa", cardTitle: "Qual CI o módulo usa", cardSummary: "resumo", seoTitle: "Qual CI", seoDescription: "desc",
  slug: "qual-ci", answer: "a", checks: [], blocks: [{ type: "paragraph", text: "x" }],
};

vi.mock("@/lib/db", () => ({ db: {
  // como o banco: devolve SÓ os campos pedidos em `select`
  category: { findFirst: async ({ select }: { select: Record<string, boolean> }) => {
    const row: Record<string, unknown> = { id: "00000000-0000-4000-8000-00000000ca7e", name: "Insumos", slug: "endereco-trocado", description: null, seoTitle: null, seoDescription: null };
    return Object.fromEntries(Object.keys(select).map((k) => [k, row[k]]));
  } },
  setting: { findUnique: async () => ({ value: state.texts }) },
  guide: { findMany: async () => {
    if (state.broken) throw Object.assign(new Error("segredo cliente@exemplo.com"), { code: "P1001" });
    return [{ id: "00000000-0000-4000-8000-0000000000a2", slug: "qual-ci", published: doc, publishedAt: new Date("2026-12-23") }];
  } },
} }));
vi.mock("@/app/(storefront)/c/load-catalog", () => ({ hasQuery: () => false, loadCatalog: async () => ({ state: {}, result: {} }) }));
vi.mock("@/modules/settings/store-contact", () => ({ storeContact: async () => ({ whatsappUrl: null }) }));
vi.mock("@/components/store/partner/current-partner", () => ({ currentPricePartner: async () => null }));
vi.mock("@/components/store/catalog/catalog-view", () => ({ CatalogView: () => null }));

const findGuideLines = (node: ReactNode): unknown => {
  if (Array.isArray(node)) return node.map(findGuideLines).find((x) => x !== undefined);
  if (!isValidElement(node)) return undefined;
  const props = (node as ReactElement<{ guideLines?: unknown; children?: ReactNode }>).props;
  return props.guideLines ?? findGuideLines(props.children);
};
const render = async () => {
  const Page = (await import("@/app/(storefront)/c/[slug]/page")).default;
  return findGuideLines(await Page({ params: Promise.resolve({ slug: "endereco-trocado" }), searchParams: Promise.resolve({}) }));
};

beforeEach(() => {
  state.broken = false;
  state.texts = { ...GUIDE_TEXT_DEFAULTS, categoryLines: [{ guideId: GUIDE_IDS.ci, categories: [CATEGORY_ID], lead: "Dúvida?", link: "Veja o guia" }] };
});

describe("guias: linha na página da categoria", () => {
  it("categoria escolhida por identificador continua ligada mesmo com o endereço trocado", async () => {
    expect(await render()).toEqual([{ lead: "Dúvida?", link: "Veja o guia", href: "/guias/qual-ci" }]);
  });
  it("banco falhando: a página abre sem a linha e a falha vai para o log, sem a mensagem do erro", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    state.broken = true;
    expect(await render()).toEqual([]);
    expect(log).toHaveBeenCalledWith("[guides] leitura falhou (categoria): Error P1001");
    expect(JSON.stringify(log.mock.calls)).not.toContain("cliente@exemplo.com");
    log.mockRestore();
  });
});
