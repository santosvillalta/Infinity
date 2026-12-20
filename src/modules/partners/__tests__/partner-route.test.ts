/** r250 B-11 (R-221): a ROTA do link — redirecionamento, cabeçalhos, cookie e o caminho de erro (banco fora: segue sem cookie e sem erro). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { env } from "@config/env";
const h = vi.hoisted(() => ({ find: vi.fn() }));
vi.mock("@/modules/partners/partners.service", () => ({ partnerForLink: h.find }));
import { GET } from "@/app/parceiro/[slug]/route";
import { decodePartnerCookie } from "../partner-cookie";

const SITE = new URL(env.NEXT_PUBLIC_SITE_URL || "http://interno.test").origin;
const go = (slug: string, qs = "") => GET(new NextRequest(`http://interno.test/parceiro/${slug}${qs}`), { params: Promise.resolve({ slug }) });
beforeEach(() => { h.find.mockReset().mockResolvedValue({ slug: "rgbtech", cookieDays: 7 }); });
const common = (r: Response) => {
  expect(r.status).toBe(307);
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
};

describe("GET /parceiro/<apelido>", () => {
  it("parceiro ativo: 307 no domínio público, sem cache, sem indexação e o cookie assinado (httpOnly, Lax)", async () => {
    const r = await go("rgbtech", "?para=%2Fp%2Ffita%3Futm_source%3Dig");
    common(r);
    expect(r.headers.get("location")).toBe(`${SITE}/p/fita?utm_source=ig`);
    const ck = r.headers.get("set-cookie")!;
    expect(ck).toMatch(/^infinity_parceiro=rgbtech\./);
    expect(ck).toMatch(/HttpOnly/i); expect(ck).toMatch(/SameSite=lax/i); expect(ck).toMatch(/Max-Age=604800/); expect(ck).toMatch(/Path=\//);
    expect(decodePartnerCookie(decodeURIComponent(ck.split(";")[0].split("=").slice(1).join("=")))?.slug).toBe("rgbtech");
  });
  it("inexistente, pausado ou banco fora: o MESMO destino e cabeçalhos, sem cookie", async () => {
    for (const f of [() => h.find.mockResolvedValue(null), () => h.find.mockRejectedValue(new Error("banco fora"))]) {
      f(); const r = await go("nada", "?para=%2Fcarrinho");
      common(r);
      expect(r.headers.get("location")).toBe(`${SITE}/carrinho`);
      expect(r.headers.get("set-cookie")).toBeNull();
    }
  });
  it("destino de fora nunca sai no Location", async () => {
    for (const bad of ["//mal.example", "/x/..//mal.example", "https://mal.example", "/\\mal.example"]) {
      const r = await go("rgbtech", `?para=${encodeURIComponent(bad)}`);
      expect(r.headers.get("location")).toBe(`${SITE}/`);
    }
  });
});
