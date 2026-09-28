import { describe, expect, it } from "vitest";
import { compareQueue, computePriority, levelForPoints, type PriorityInput } from "../priority";

const now = new Date("2026-10-01T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
const p = (x: Partial<PriorityInput>) => computePriority({ intent: "question", category: "product", status: "waiting_staff", waitingSince: now, now, ...x });

describe("26A.2 — motor de prioridade", () => {
  it("recentes: dúvida normal, problema normal, reclamação atenção (nunca nasce acima de Atenção)", () => {
    expect(p({ intent: "question" }).level).toBe("normal");
    expect(p({ intent: "problem" }).level).toBe("normal");
    expect(p({ intent: "complaint" }).level).toBe("attention");
    // pior caso sem espera: reclamação + assunto de dinheiro = 3 pontos → ainda Atenção
    expect(p({ intent: "complaint", category: "refund" }).level).toBe("attention");
  });
  it("espera aumenta a prioridade, degrau por degrau (tempo corrido desde waitingSince)", () => {
    const lv = [0, 4, 12, 24, 48, 72].map((h) => p({ intent: "problem", category: "delivery", waitingSince: ago(h) }).level);
    expect(lv).toEqual(["normal", "attention", "attention", "high", "high", "urgent"]);
    const r = p({ intent: "complaint", category: "refund", waitingSince: ago(9) });
    expect(r.level).toBe("high");                                   // exemplo da spec: reclamação + reembolso + 9 h
    expect(r.reasons).toEqual(["reclamação", "assunto: reembolso", "aguardando a equipe há 9 h"]);
  });
  it("aguardando cliente e resolvido NÃO escalam (ninguém da equipe está devendo resposta)", () => {
    expect(p({ intent: "complaint", category: "refund", status: "waiting_customer", waitingSince: ago(200) }).level).toBe("normal");
    expect(p({ intent: "complaint", category: "refund", status: "resolved", waitingSince: ago(200) }).level).toBe("normal");
    expect(p({ status: "waiting_customer", waitingSince: ago(200) }).waitingMs).toBeNull();
  });
  it("resposta da equipe PARA o relógio; resposta do cliente o REINICIA a partir dela", () => {
    const antes = p({ intent: "problem", waitingSince: ago(30) });
    const equipeRespondeu = p({ intent: "problem", status: "waiting_customer", waitingSince: null });
    const clienteVoltou = p({ intent: "problem", waitingSince: ago(0.5) });
    expect(antes.level).toBe("high");
    expect(equipeRespondeu.level).toBe("normal");
    expect(clienteVoltou.level).toBe("normal");                      // recomeçou: meia hora, não 30 h
  });
  it("elevação manual sobe e explica; não reduz abaixo do calculado; some quando resolvido", () => {
    const up = p({ override: "urgent" });
    expect([up.level, up.calculated, up.manual]).toEqual(["urgent", "normal", "urgent"]);
    expect(up.reasons).toContain("elevada manualmente pela equipe");
    const low = p({ intent: "problem", waitingSince: ago(80), override: "attention" });   // calculado urgente
    expect([low.level, low.manual]).toEqual(["urgent", null]);
    expect(p({ status: "resolved", override: "urgent" }).level).toBe("normal");
  });
  it("não depende do texto: a entrada nem tem campo de mensagem; tipo desconhecido/legado = 0 ponto", () => {
    expect(p({ intent: null }).level).toBe("normal");
    expect(p({ intent: "URGENTE-PROCESSO" }).points).toBe(0);
    const base: PriorityInput = { intent: "question", category: "product", status: "waiting_staff", waitingSince: ago(1), now };
    const gritando = { ...base, message: "URGENTE!!! VOU ABRIR PROCESSO, ABSURDO".repeat(50), body: "URGENTE" } as PriorityInput;
    expect(computePriority(gritando)).toEqual(computePriority(base));
  });
  it("níveis por pontos e ordenação determinística: prioridade ↓, espera mais antiga, número", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 9].map(levelForPoints)).toEqual(["normal", "normal", "attention", "attention", "high", "high", "urgent", "urgent"]);
    const mk = (n: number, h: number | null, intent = "question") => ({ number: BigInt(n), waitingSince: h == null ? null : ago(h), p: p({ intent, waitingSince: h == null ? null : ago(h) }) });
    const q = [mk(5, 1), mk(3, 1), mk(9, 50, "problem"), mk(1, null), mk(7, 2)].sort(compareQueue).map((x) => Number(x.number));
    expect(q).toEqual([9, 7, 3, 5, 1]);                               // 9 alta; depois normais por espera; empate → número
    expect([...q]).toEqual([mk(5, 1), mk(3, 1), mk(9, 50, "problem"), mk(1, null), mk(7, 2)].reverse().sort(compareQueue).map((x) => Number(x.number)));
  });
});
