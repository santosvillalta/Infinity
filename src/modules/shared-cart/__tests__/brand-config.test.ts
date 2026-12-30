/**
 * O carrinho por link serve outras lojas: nome e arquivos da marca vêm de `config/store.ts`, nunca escritos no meio do código.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { unavailableText } from "@/app/(admin)/admin/carrinhos/format";

const ROOT = path.resolve(__dirname, "../../../..");
const PLACES = ["src/modules/shared-cart", "src/components/store/shared-cart", "src/components/admin/shared-cart-builder.tsx", "src/components/admin/shared-cart-share.tsx",
  "src/app/(storefront)/separado", "src/app/(admin)/admin/carrinhos"];
function files(p: string): string[] {
  const full = path.join(ROOT, p);
  if (!statSync(full).isDirectory()) return [full];
  return readdirSync(full).filter((n) => n !== "__tests__").flatMap((n) => files(`${p}/${n}`));
}

describe("carrinho por link — marca na configuração", () => {
  it("nenhum nome de loja nem caminho de arquivo da marca no código", () => {
    const achados = PLACES.flatMap(files).flatMap((f) => readFileSync(f, "utf8").split(/\r?\n/)
      .flatMap((linha, i) => (/infinity|["'`/]brand\/|separado-reserva|og-[a-z]+\.png/i.test(linha) ? [`${path.relative(ROOT, f).replace(/\\/g, "/")}:${i + 1}`] : [])));
    expect(achados).toEqual([]);
  });
});

describe("carrinho por link — aviso de produto indisponível no cartão", () => {
  it("singular e plural; nada quando está tudo disponível", () => {
    expect(unavailableText(0)).toBeNull();
    expect(unavailableText(1)).toBe("1 produto indisponível agora");
    expect(unavailableText(3)).toBe("3 produtos indisponíveis agora");
  });
});
