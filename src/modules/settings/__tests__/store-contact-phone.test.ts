import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("../settings.service", () => ({ getSetting: async (k: string, fb: unknown) => (k in h.settings ? h.settings[k] : fb) }));
import { storeContact } from "../store-contact";

describe("storeContact — telefone por extenso a partir do número configurado (Merchant, 18/11/2026)", () => {
  beforeEach(() => { h.settings = {}; });
  it("usa o número do painel (store.whatsapp_number), com ou sem 55", async () => {
    for (const n of ["11970364657", "5511970364657", "(11) 97036-4657"]) {
      h.settings = { "store.whatsapp_number": n };
      const c = await storeContact();
      expect(c.phoneDisplay, n).toBe("(11) 97036-4657");
      expect(c.phoneTel, n).toBe("tel:+5511970364657");
    }
  });
  it("outro número configurado vira outro telefone — nada fixo no código", async () => {
    h.settings = { "store.whatsapp_number": "21987654321" };
    expect((await storeContact()).phoneDisplay).toBe("(21) 98765-4321");
  });
  it("sem número (placeholder ou vazio) não aparece telefone", async () => {
    for (const n of ["[CONFIGURAR_WHATSAPP]", ""]) {
      h.settings = { "store.whatsapp_number": n };
      const c = await storeContact();
      expect(c.phoneDisplay).toBeNull(); expect(c.phoneTel).toBeNull();
    }
  });
});
