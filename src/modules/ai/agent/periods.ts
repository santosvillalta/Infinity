/**
 * Períodos da consulta por IA (Infinity AI R1). Convenção do projeto: fuso de apresentação America/Sao_Paulo (UTC−3,
 * sem horário de verão desde 2019 — mesma constante de `insights.service`), semana começando na SEGUNDA.
 * UM instante de referência (`now`) por pergunta. Período parcial (hoje, semana atual, mês atual) é comparado com o
 * MESMO TRECHO do período anterior — nunca semana parcial × semana completa — e a nota diz isso.
 */
import { z } from "zod";
import { formatBRL } from "@/lib/money";

const DAY = 86_400_000;
const SP_OFFSET_MS = 3 * 3_600_000;
export const PERIODS = ["hoje", "semana_atual", "semana_passada", "7d", "30d", "mes_atual", "mes_passado", "mes_especifico"] as const;
export type PeriodCode = (typeof PERIODS)[number];
export const periodArg = z.enum(PERIODS);
/** mês civil "AAAA-MM" (só com periodo = mes_especifico) */
export const monthArg = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
/** Valida a combinação período + mês: mes_especifico exige um mês fechado ou o atual, até 24 meses atrás. */
export function checkMonth(periodo: PeriodCode, mes: string | undefined, now: Date): string | null {
  if (periodo !== "mes_especifico") return mes === undefined ? null : "mes só vale com periodo = mes_especifico";
  if (!mes) return "mes_especifico exige mes (AAAA-MM)";
  const cur = monthKey(now); const min = monthKey(spMonthStart(now, -24));
  if (mes > cur) return "mês no futuro";
  if (mes < min) return "mês anterior ao limite de 24 meses";
  return null;
}
export const monthKey = (d: Date) => { const l = new Date(d.getTime() - SP_OFFSET_MS); return `${l.getUTCFullYear()}-${String(l.getUTCMonth() + 1).padStart(2, "0")}`; };
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const monthLabel = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} de ${key.slice(0, 4)}`;

export type Span = { from: Date; to: Date; label: string; days: number };
export type ResolvedPeriod = { code: PeriodCode; current: Span; previous: Span; partial: boolean; comparisonNote: string; month?: string };

const spDayStart = (d: Date) => { const l = new Date(d.getTime() - SP_OFFSET_MS); return new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate()) + SP_OFFSET_MS); };
const spMonthStart = (d: Date, delta = 0) => { const l = new Date(d.getTime() - SP_OFFSET_MS); return new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth() + delta, 1) + SP_OFFSET_MS); };

export const fmtDate = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
export const fmtDateTime = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
export const shortSpan = (sp: Span) => `${fmtDate(sp.from)} a ${fmtDate(sp.to)}`;
const span = (from: Date, to: Date): Span => ({ from, to, days: Math.max(1, Math.ceil((to.getTime() - from.getTime()) / DAY)), label: `${fmtDateTime(from)} a ${fmtDateTime(to)}` });

export function resolvePeriod(code: PeriodCode, now: Date, mes?: string): ResolvedPeriod {
  const today = spDayStart(now);
  const wd = new Date(today.getTime() - SP_OFFSET_MS).getUTCDay();          // 0 = domingo
  const monday = new Date(today.getTime() - ((wd + 6) % 7) * DAY);
  switch (code) {
    case "hoje":
      return { code, partial: true, current: span(today, now), previous: span(new Date(today.getTime() - DAY), new Date(now.getTime() - DAY)),
        comparisonNote: "Hoje até agora comparado com ontem até o mesmo horário." };
    case "semana_atual":
      return { code, partial: true, current: span(monday, now), previous: span(new Date(monday.getTime() - 7 * DAY), new Date(now.getTime() - 7 * DAY)),
        comparisonNote: "Semana atual (segunda-feira até agora) comparada com o MESMO TRECHO da semana anterior — não com a semana anterior inteira." };
    case "semana_passada":
      return { code, partial: false, current: span(new Date(monday.getTime() - 7 * DAY), new Date(monday.getTime() - 1)), previous: span(new Date(monday.getTime() - 14 * DAY), new Date(monday.getTime() - 7 * DAY - 1)),
        comparisonNote: "Semana passada completa (segunda a domingo) comparada com a semana anterior a ela, também completa." };
    case "7d":
    case "30d": {
      const n = code === "7d" ? 7 : 30;
      return { code, partial: false, current: span(new Date(now.getTime() - n * DAY), now), previous: span(new Date(now.getTime() - 2 * n * DAY), new Date(now.getTime() - n * DAY - 1)),
        comparisonNote: `Últimos ${n} dias (janela móvel até agora) comparados com os ${n} dias imediatamente anteriores.` };
    }
    case "mes_atual": {
      const m1 = spMonthStart(now); const prev1 = spMonthStart(now, -1);
      const prevTo = new Date(Math.min(prev1.getTime() + (now.getTime() - m1.getTime()), m1.getTime() - 1));
      return { code, partial: true, current: span(m1, now), previous: span(prev1, prevTo),
        comparisonNote: "Mês atual até agora comparado com o MESMO NÚMERO DE DIAS do início do mês anterior." };
    }
    case "mes_especifico": {
      if (!mes) throw new Error("mes_especifico sem mes");
      const y = Number(mes.slice(0, 4)); const m = Number(mes.slice(5, 7)) - 1;
      const m1 = new Date(Date.UTC(y, m, 1) + SP_OFFSET_MS); const next = new Date(Date.UTC(y, m + 1, 1) + SP_OFFSET_MS); const prev1 = new Date(Date.UTC(y, m - 1, 1) + SP_OFFSET_MS);
      const isCurrent = mes === monthKey(now);
      if (isCurrent) {
        const prevTo = new Date(Math.min(prev1.getTime() + (now.getTime() - m1.getTime()), m1.getTime() - 1));
        return { code, month: mes, partial: true, current: span(m1, now), previous: span(prev1, prevTo), comparisonNote: `${monthLabel(mes)} até agora comparado com o MESMO NÚMERO DE DIAS do mês anterior.` };
      }
      return { code, month: mes, partial: false, current: span(m1, new Date(next.getTime() - 1)), previous: span(prev1, new Date(m1.getTime() - 1)),
        comparisonNote: `${monthLabel(mes)} completo comparado com o mês anterior a ele, também completo.` };
    }
    case "mes_passado": {
      const m1 = spMonthStart(now); const prev1 = spMonthStart(now, -1); const prev2 = spMonthStart(now, -2);
      return { code, partial: false, current: span(prev1, new Date(m1.getTime() - 1)), previous: span(prev2, new Date(prev1.getTime() - 1)),
        comparisonNote: "Mês passado completo comparado com o mês anterior a ele, também completo." };
    }
  }
}

// ------------------------------------------------------------------ formatação (pt-BR) — o modelo só pode repetir ESTES textos
export const fmtMoney = (cents: number) => formatBRL(cents);
export const fmtInt = (n: number) => Math.round(n).toLocaleString("pt-BR");
export const fmtPct = (ratio: number) => `${(ratio * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
/** variação relativa entre períodos; null quando a base é zero (não há percentual honesto) */
export const relChange = (cur: number, prev: number) => (prev > 0 ? (cur - prev) / prev : null);
