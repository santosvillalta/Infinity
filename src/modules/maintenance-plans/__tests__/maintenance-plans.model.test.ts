import { describe, expect, it } from "vitest";
import { DEFAULT_MAINTENANCE_PLANS, maintenancePlanLimits as L } from "@config/maintenance-plans";
import { parseMaintenancePlans, resolveMaintenancePlans } from "../maintenance-plans.model";

const doc = () => structuredClone(DEFAULT_MAINTENANCE_PLANS);

describe("pacotes da manutenção: o que o dono salva", () => {
  it("os valores padrão (prévia aprovada) passam na validação, sem preço", () => {
    expect(parseMaintenancePlans(doc())).toEqual(DEFAULT_MAINTENANCE_PLANS);
    expect(JSON.stringify(DEFAULT_MAINTENANCE_PLANS)).not.toMatch(/R\$|pre[çc]o|\d+ ?%/i);
  });

  it("limpa espaços e linhas; tira itens vazios", () => {
    const d = doc(); d.plans[0].name = "  Essencial \n plus  "; d.plans[0].items = ["  Item  um ", "   ", "dois"];
    const r = parseMaintenancePlans(d);
    expect(r.plans[0].name).toBe("Essencial plus");
    expect(r.plans[0].items).toEqual(["Item um", "dois"]);
  });

  it("texto puro: recusa HTML (< e >) e caracteres de controle", () => {
    for (const bad of ["<script>alert(1)</script>", "Revisão <b>todo</b> mês", "a\u0007b"]) {
      const d = doc(); d.plans[1].frequency = bad;
      expect(() => parseMaintenancePlans(d), bad).toThrow(/Frequência/);
    }
    const d = doc(); d.excludes = "Peças > 10 kg";
    expect(() => parseMaintenancePlans(d)).toThrow(/Não inclui/);
  });

  it("limites de tamanho e de quantidade, com o nome do campo na mensagem", () => {
    const long = doc(); long.plans[0].audience = "x".repeat(L.text.audience + 1);
    expect(() => parseMaintenancePlans(long)).toThrow(/Para quem é/);
    const many = doc(); many.plans[0].items = Array.from({ length: L.items.max + 1 }, (_, i) => `item ${i}`);
    expect(() => parseMaintenancePlans(many)).toThrow(/itens/);
    const none = doc(); none.plans = [];
    expect(() => parseMaintenancePlans(none)).toThrow(/pacote/);
    const noName = doc(); noName.plans[2].name = "  ";
    expect(() => parseMaintenancePlans(noName)).toThrow(/Nome/);
  });

  it("não aceita campo de preço nem nada fora do modelo", () => {
    const d = { ...doc(), plans: doc().plans.map((p) => ({ ...p, price: "R$ 300" })) };
    expect(() => parseMaintenancePlans(d)).toThrow();
    expect(() => parseMaintenancePlans({ ...doc(), extra: 1 })).toThrow();
  });

  it("ids repetidos ou fora do formato são recusados (cada pacote tem o seu)", () => {
    const d = doc(); d.plans[1].id = d.plans[0].id;
    expect(() => parseMaintenancePlans(d)).toThrow(/repetido/);
    const e = doc(); e.plans[0].id = "../x";
    expect(() => parseMaintenancePlans(e)).toThrow();
  });
});

describe("pacotes da manutenção: o que a loja lê", () => {
  it("sem nada salvo, ou salvo estragado, valem os padrões (nunca quebra a página)", () => {
    expect(resolveMaintenancePlans(undefined)).toEqual({ doc: DEFAULT_MAINTENANCE_PLANS, isDefault: true });
    expect(resolveMaintenancePlans({ plans: "x" })).toEqual({ doc: DEFAULT_MAINTENANCE_PLANS, isDefault: true });
  });
  it("salvo e válido: vale o do dono", () => {
    const d = doc(); d.plans[0].name = "Básico";
    expect(resolveMaintenancePlans(d)).toEqual({ doc: { ...d }, isDefault: false });
  });
});

describe("pacotes padrão: só o que o dono confirmou (revisão do #129)", () => {
  it("sem superlativo nem promessa não confirmada", () => {
    const all = JSON.stringify(DEFAULT_MAINTENANCE_PLANS);
    expect(all).not.toMatch(/m[áa]xim|com fotos|mais escolhido/i);
    expect(all).toContain("Relatório técnico assinado");
    expect(all).toContain("Prioridade no atendimento");
  });
});
