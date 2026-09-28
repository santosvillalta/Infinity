/**
 * MOTOR DE PRIORIDADE DO ATENDIMENTO (Etapa 26A.2) — função PURA e determinística. Entradas permitidas: tipo, assunto,
 * situação, `waitingSince` (quando a equipe passou a DEVER resposta), elevação manual e "agora". O TEXTO da mensagem
 * não é entrada (não é manipulável por "URGENTE", maiúsculas, tamanho, palavrões — e não expõe PII/prompt injection).
 *
 * Relógio: só conta em `waiting_staff`. Equipe respondeu → para (waiting_customer); cliente respondeu → recomeça da
 * resposta dele; resolvido → sem escalada. Elevação manual só SOBE: efetiva = max(calculada, manual).
 * Configuração em `config/support.ts: supportPriority`. Testes: `__tests__/priority.test.ts`.
 */
import { categoryLabel, intentLabel, SUPPORT_LEVELS, supportPriority as P, type SupportLevel, type SupportStatus } from "@config/support";

export type PriorityInput = {
  intent: string | null; category: string; status: SupportStatus;
  waitingSince: Date | null; override?: SupportLevel | null; now: Date;
};
export type PriorityResult = {
  level: SupportLevel;               // efetiva (o que a fila usa)
  calculated: SupportLevel;          // só do sistema
  manual: SupportLevel | null;       // elevação vigente (só se ACIMA do calculado)
  points: number; waitingMs: number | null;
  reasons: string[];                 // explicação humana, sem número de pontuação
};

export const levelRank = (l: SupportLevel) => SUPPORT_LEVELS.indexOf(l);
const maxLevel = (a: SupportLevel, b: SupportLevel) => (levelRank(a) >= levelRank(b) ? a : b);

export function levelForPoints(points: number): SupportLevel {
  let out: SupportLevel = "normal";
  for (const l of SUPPORT_LEVELS) if (points >= P.levelMinPoints[l]) out = l;
  return out;
}

/** "há 9 h", "há 2 dias" — espera legível (sem prometer prazo). */
export function waitLabel(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "há menos de 1 min";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} dias`;
}

export function computePriority(i: PriorityInput): PriorityResult {
  const reasons: string[] = [];
  let points = 0;
  const ip = i.intent ? P.intentPoints[i.intent as keyof typeof P.intentPoints] ?? 0 : 0;
  if (ip > 0) { points += ip; reasons.push(intentLabel(i.intent)!.toLowerCase()); }
  const cp = P.categoryPoints[i.category as keyof typeof P.categoryPoints] ?? 0;
  if (cp > 0) { points += cp; reasons.push(`assunto: ${categoryLabel(i.category).toLowerCase()}`); }
  let waitingMs: number | null = null;
  if (i.status === "waiting_staff" && i.waitingSince) {
    waitingMs = Math.max(0, i.now.getTime() - i.waitingSince.getTime());
    const hours = waitingMs / 3_600_000;
    const wp = P.waitThresholdsHours.filter((t) => hours >= t).length;
    if (wp > 0) { points += wp; reasons.push(`aguardando a equipe ${waitLabel(waitingMs)}`); }
  }
  // fora de "aguardando equipe" ninguém está devendo resposta: sem escalada (tipo/assunto seguem só como informação)
  const calculated = i.status === "waiting_staff" ? levelForPoints(points) : "normal";
  const manual = i.override && i.status !== "resolved" && levelRank(i.override) > levelRank(calculated) ? i.override : null;
  if (manual) reasons.push("elevada manualmente pela equipe");
  return { level: manual ? maxLevel(calculated, manual) : calculated, calculated, manual, points, waitingMs, reasons };
}

/** Ordem da fila: prioridade efetiva ↓, espera ↓ (mais antigo primeiro; sem espera por último), número ↑. Determinística. */
export function compareQueue(a: { p: PriorityResult; waitingSince: Date | null; number: bigint | number | string }, b: typeof a): number {
  const r = levelRank(b.p.level) - levelRank(a.p.level);
  if (r) return r;
  const wa = a.waitingSince?.getTime() ?? Number.POSITIVE_INFINITY; const wb = b.waitingSince?.getTime() ?? Number.POSITIVE_INFINITY;
  if (wa !== wb) return wa < wb ? -1 : 1;
  const na = BigInt(a.number); const nb = BigInt(b.number);
  return na < nb ? -1 : na > nb ? 1 : 0;
}
