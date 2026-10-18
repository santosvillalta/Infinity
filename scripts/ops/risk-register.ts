/**
 * Leitor do `docs/06-riscos-e-bugs/RISK_REGISTER.md` (decisão do dono, 18/10/2026): o resumo por severidade deixa de ser contado à mão
 * (toda junção de PR conflitava na tabela de contagem) e passa a ser GERADO das próprias linhas (`pnpm risk:summary`). Um risco se
 * registra adicionando só a SUA linha; nenhuma linha compartilhada muda.
 *
 * Regras (escritas também no topo do RISK_REGISTER):
 *  - linha de risco = começa com `| R-<número> |`; o id é único no arquivo; linha que PARECE risco fora desse formato exato
 *    (`|R-140|`, `| **R-140** |`) é acusada, nunca ignorada (revisão do #83, M-1);
 *  - severidade: nas tabelas `## CRITICAL`/`## HIGH`/`## MEDIUM`/`## LOW` é a da seção; nas outras tabelas é a 2ª coluna
 *    (`Sev.`), que começa com CRITICAL, HIGH, MEDIUM ou LOW (texto livre depois);
 *  - FECHADO (corrigido, resolvido, implementado e integrado) = a severidade riscada na 2ª coluna (`~~MEDIUM~~ …`), ou, nas tabelas por
 *    seção, o título riscado (`~~…~~`), SEMPRE com o motivo depois do riscado (o que fechou e onde); qualquer outra linha está
 *    ABERTA (inclusive "mitigado", "corrigido no código + requer configuração", "CI pendente").
 */
export const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export type Severity = (typeof SEVERITIES)[number];
export type RiskRow = { id: string; num: number; severity: Severity; open: boolean; line: number; section: string };
export type RiskSummary = Record<Severity, { open: string[]; closed: string[] }>;

const ROW = /^\| (R-(\d+)) \|([^|]*)\|/;
/** Revisão do #83 (M-1): começa como um risco ("|R-140|", "| **R-140** |"…) mas não no formato exato → acusar, nunca ignorar. */
const LOOKS_LIKE_ROW = /^\|\s*\**\s*R-\d+/;
const SEV_WORD = /(~~\s*)?\b(CRITICAL|HIGH|MEDIUM|LOW)\b(\s*~~)?/g;
/** O que sobra da coluna sem o riscado, o negrito e os separadores: o motivo de ter fechado (exigido — regra da skill). */
const reasonOf = (cell: string) => cell.replace(/\*\*/g, "").replace(/~~[^~]*~~/g, "").replace(/[→—–\s-]+/g, " ").trim();

/** Severidade e situação a partir da 2ª coluna de uma tabela com coluna de severidade. */
export function parseSeverityCell(cell: string): { severity: Severity; open: boolean } | null {
  const plain = cell.replace(/\*\*/g, "").trim();
  const words = [...plain.matchAll(SEV_WORD)].map((m) => ({ sev: m[2] as Severity, struck: Boolean(m[1] && m[3]) }));
  if (!words.length || plain.search(SEV_WORD) !== 0 && !plain.startsWith("~~")) return null;   // a coluna COMEÇA pela severidade
  const live = words.find((w) => !w.struck);
  if (live) return { severity: live.sev, open: true };
  return { severity: words[words.length - 1]!.sev, open: false };
}

export function parseRiskRegister(text: string): { rows: RiskRow[]; problems: string[] } {
  const rows: RiskRow[] = []; const problems: string[] = []; const seen = new Map<string, number>();
  let section = ""; let sectionSeverity: Severity | null = null;
  text.replace(/\r\n/g, "\n").split("\n").forEach((l, i) => {
    const line = i + 1;
    if (l.startsWith("## ")) {
      section = l.slice(3).trim();
      sectionSeverity = (SEVERITIES as readonly string[]).includes(section) ? (section as Severity) : null;
      return;
    }
    const m = ROW.exec(l);
    if (!m) {
      if (LOOKS_LIKE_ROW.test(l)) problems.push(`linha ${line}: parece um risco mas não está no formato exato "| R-123 | …" (um espaço de cada lado, sem negrito) — o resumo não a contaria`);
      return;
    }
    const id = m[1]!, num = Number(m[2]), cell = m[3]!.trim();
    if (seen.has(id)) problems.push(`${id} repetido (linhas ${seen.get(id)} e ${line})`);
    seen.set(id, line);
    const noReason = () => problems.push(`${id} (linha ${line}): fechado sem motivo — depois do riscado, diga o que fechou e onde (PR ou commit)`);
    if (sectionSeverity) {
      const open = !cell.startsWith("~~");
      if (!open && reasonOf(cell).length < 3) noReason();
      rows.push({ id, num, severity: sectionSeverity, open, line, section }); return;
    }
    const s = parseSeverityCell(cell);
    if (!s) { problems.push(`${id} (linha ${line}): a 2ª coluna tem de começar pela severidade (CRITICAL, HIGH, MEDIUM ou LOW; riscada = fechado)`); return; }
    if (!s.open && reasonOf(cell).length < 3) noReason();
    rows.push({ id, num, ...s, line, section });
  });
  return { rows, problems };
}

export function summarize(rows: RiskRow[]): RiskSummary {
  const out = Object.fromEntries(SEVERITIES.map((s) => [s, { open: [] as string[], closed: [] as string[] }])) as RiskSummary;
  for (const r of [...rows].sort((a, b) => a.num - b.num)) out[r.severity][r.open ? "open" : "closed"].push(r.id);
  return out;
}

/** "R-10, R-11, R-12, R-14" → "R-10 – R-12, R-14". */
export function compactIds(ids: string[]): string {
  const nums = ids.map((x) => Number(x.slice(2))).sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < nums.length; ) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j]! + 1) j++;
    const a = `R-${String(nums[i]).padStart(2, "0")}`, b = `R-${String(nums[j]).padStart(2, "0")}`;
    parts.push(j - i >= 2 ? `${a} – ${b}` : j === i ? a : `${a}, ${b}`);
    i = j + 1;
  }
  return parts.join(", ");
}

export function renderSummary(s: RiskSummary): string {
  const lines = ["| Severidade | Abertos | Quais |", "|---|---|---|"];
  for (const sev of SEVERITIES) lines.push(`| ${sev} | ${s[sev].open.length} | ${compactIds(s[sev].open) || "—"} |`);
  const closed = SEVERITIES.reduce((n, sev) => n + s[sev].closed.length, 0);
  lines.push("", `Fechados (severidade ou título riscados): ${closed}.`);
  return lines.join("\n");
}
