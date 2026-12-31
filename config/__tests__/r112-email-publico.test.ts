/**
 * #112 — o nginx da fase 0 deixa `/email/*.png` FORA da senha de porta (o proxy de imagens do Gmail/Outlook não a tem;
 * `scripts/deploy/05-proxy.sh`). Guarda: em `public/email/` só pode existir imagem PNG de verdade (assinatura do arquivo) e
 * com nome simples — nada que vire porta aberta sem querer (HTML, script, SVG com script, subpasta). E o logo que os e-mails usam
 * (`EMAIL_LOGO_PATH`) tem de estar lá e casar com a regra do nginx.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { brandVisualFiles } from "../brand-visual";

const ROOT = path.resolve(__dirname, "../..");
// lido do código-fonte (importar o módulo puxaria o banco para um teste sem banco)
// o caminho do selo mora em config/brand-visual.ts (passo 7 da marca); o layout dos e-mails tem de usar exatamente ele
const EMAIL_LOGO_PATH: string = brandVisualFiles.emailMark;
const LAYOUT_USES_IT = /EMAIL_LOGO_PATH(?:: string)? = brandVisualFiles\.emailMark;/.test(readFileSync(path.join(ROOT, "src/modules/notifications/email-layout.ts"), "utf8"));
const DIR = path.join(ROOT, "public", "email");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// a mesma regra do 05-proxy.sh (`location ~ ^/email/[A-Za-z0-9._-]+\.png\z`), em JS
const NGINX = /^\/email\/[A-Za-z0-9._-]+\.png$/;

describe("#112 — public/email/ só com PNG (fica fora da senha de porta)", () => {
  it("todo item de public/email/ é arquivo PNG de verdade, com nome simples", () => {
    const ruins = readdirSync(DIR).filter((n) => {
      const p = path.join(DIR, n);
      if (!statSync(p).isFile() || !/^[A-Za-z0-9._-]+\.png$/.test(n)) return true;
      return !readFileSync(p).subarray(0, 8).equals(PNG);
    });
    expect(ruins, `em public/email/ só PNG (o nginx serve esta pasta SEM senha): ${ruins.join(", ")}`).toEqual([]);
  });

  it("a regra do nginx no 05-proxy.sh é a esperada (só .png, ancorada com \\z)", () => {
    const proxy = readFileSync(path.join(ROOT, "scripts", "deploy", "05-proxy.sh"), "utf8");
    expect(proxy).toContain("location ~ ^/email/[A-Za-z0-9._-]+\\.png\\z {");
  });

  it("o logo dos e-mails existe em public/email/ e casa com a regra do nginx", () => {
    expect(LAYOUT_USES_IT).toBe(true);
    expect(EMAIL_LOGO_PATH).toMatch(NGINX);
    expect(statSync(path.join(ROOT, "public", EMAIL_LOGO_PATH)).isFile()).toBe(true);
  });
});
