/**
 * "Entrar com o Google" (docs/05-seguranca/LOGIN_GOOGLE.md): o botão só existe com a chave ligada E o provedor configurado
 * (`googleSignInAvailable()`), em "Minha conta" e em "Criar conta"; as rotas respondem 404 com a chave desligada; a volta
 * apaga o cookie do state (uso único) e, na falha, volta para /entrar com a mensagem neutra.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(f, "utf8");

describe("telas e rotas do login com o Google", () => {
  it("/entrar e /criar-conta só mostram o botão com googleSignInAvailable()", () => {
    for (const f of ["src/app/(storefront)/entrar/page.tsx", "src/app/(storefront)/criar-conta/page.tsx"]) {
      expect(read(f), f).toMatch(/google=\{googleSignInAvailable\(\)\}/);
    }
    const forms = read("src/components/store/account/auth-forms.tsx");
    expect(forms).toMatch(/\{google && <GoogleSignInLink back=\{back\} \/>\}/);
    expect(forms).toContain("Entrar com o Google");
    expect(forms).toContain("Não foi possível entrar com o Google. Tente de novo ou entre com e-mail e senha.");
  });
  it("rotas: 404 com a chave desligada; a volta apaga o cookie do state e, na falha, vai para /entrar?google=erro", () => {
    const startRoute = read("src/app/(storefront)/entrar/google/route.ts");
    const back = read("src/app/(storefront)/entrar/google/retorno/route.ts");
    expect(startRoute).toMatch(/reason === "disabled"[\s\S]*status: 404/);
    expect(back).toMatch(/reason === "disabled"[\s\S]*status: 404/);
    expect(back).toMatch(/cookies\.delete\(/);
    expect(back).toContain("/entrar?google=erro");
  });
});
