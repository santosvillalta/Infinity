/**
 * Foto do DESENHO da animação do topo (marca, passo 7), tirada na `main` antes de trocar de onde vêm as cores: cada chamada ao canvas
 * (estilo, cor da sombra, brilho de fundo, traços) de uma bateria de quadros vira um hash. Pega o azul do brilho, a tinta do miolo
 * e qualquer número que mude. `HERO_LOGO_UPDATE=1` regrava a foto (só se a arte mudar DE PROPÓSITO).
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { drawLogoFrame, layoutFor, logoPose, type LogoTheme } from "../hero-logo/logo-light";

const FILE = path.join(__dirname, "hero-logo-golden.json");

/** Contexto 2D falso que anota TUDO: cada propriedade gravada e cada chamada (com argumentos), inclusive o que acontece nos degradês. */
function recorder(log: unknown[]) {
  const wrap = (name: string): unknown => new Proxy({}, {
    get: (_o, k: string) => (...a: unknown[]) => { log.push([name, k, a]); },
  });
  const store: Record<string, unknown> = {};
  return new Proxy(store, {
    get(o, k: string) {
      if (k in o) return o[k];
      if (k.startsWith("create")) return (...a: unknown[]) => { log.push([k, a]); return wrap(k); };
      return (...a: unknown[]) => { log.push([k, a]); };
    },
    set(o, k: string, v) { o[k] = v; log.push(["set", k, typeof v === "string" ? v : String(v)]); return true; },
  }) as unknown as CanvasRenderingContext2D;
}

const TIMES = [0, 0.5, 1, 1.5, 2, 2.5, 2.85, 3, 4, 5, 9, 9.5, 10, 11, 12, 18.5, 19, 20];
const TILTS = [{ yaw: 0, pitch: 0 }, { yaw: 0.2, pitch: -0.1 }];
const BATCH = [{ theme: "dark" as LogoTheme, h: 300 }, { theme: "light" as LogoTheme, h: 300 }, { theme: "dark" as LogoTheme, h: 120 }, { theme: "light" as LogoTheme, h: 120 }];

function now() {
  const out: Record<string, string> = {};
  let calls = 0;
  for (const { theme, h } of BATCH) {
    const log: unknown[] = [];
    for (const t of TIMES) for (const tilt of TILTS) for (const px of [1, 2]) drawLogoFrame(recorder(log), logoPose(t), theme, layoutFor(h), tilt, px);
    calls += log.length;
    out[`${theme}-${h}`] = createHash("sha256").update(JSON.stringify(log)).digest("hex");
  }
  out["chamadas"] = String(calls);
  return out;
}

describe("animação do topo (foto da main)", () => {
  it("o desenho de cada quadro é igual à foto guardada", () => {
    const cur = now();
    if (process.env.HERO_LOGO_UPDATE) { writeFileSync(FILE, JSON.stringify(cur, null, 1) + "\n"); return; }
    expect(cur).toEqual(JSON.parse(readFileSync(FILE, "utf8")));
  });
  it("a foto tem conteúdo: muitas chamadas, e as cores da marca aparecem no desenho", () => {
    const log: unknown[] = [];
    drawLogoFrame(recorder(log), logoPose(3), "light", layoutFor(300));
    const txt = JSON.stringify(log).toLowerCase();
    for (const c of ["#ff3355", "#1fe07a", "#2d6bff", "#0b1220", "rgba(45,107,255"]) expect(txt, c).toContain(c);
    expect(Number(now()["chamadas"])).toBeGreaterThan(1000);
  });
});
