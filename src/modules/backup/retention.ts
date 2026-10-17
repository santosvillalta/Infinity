/**
 * Nome dos backups e retenção (R-04; docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.1). O nome carrega a data (UTC), para a
 * retenção não depender do relógio nem dos metadados do destino. Retenção avô-pai-filho, no horário de Brasília (UTC−3, sem
 * horário de verão desde 2019, como o resto do projeto): N dias, N semanas (segunda a domingo), N meses — sempre guardando o
 * mais recente. Só objetos com nome de backup entram no plano (nada mais é apagado).
 */
const KEY_RE = /(?:^|\/)infinity-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z-[0-9a-f]{8}\.ibk$/;
const SP_OFFSET_MS = 3 * 3_600_000;

export function backupObjectKey(at: Date, rand: string, prefix = "infinity/") {
  const iso = at.toISOString();
  const stamp = `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
  if (!/^[0-9a-f]{8}$/.test(rand)) throw new Error("sufixo do backup inválido");
  return `${prefix}${iso.slice(0, 4)}/${iso.slice(5, 7)}/infinity-${stamp}-${rand}.ibk`;
}

export function parseBackupKey(key: string): Date | null {
  const m = KEY_RE.exec(key); if (!m) return null;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!));
  return Number.isNaN(d.getTime()) ? null : d;
}

export type RetentionPolicy = { daily: number; weekly: number; monthly: number };

const spDay = (d: Date) => new Date(d.getTime() - SP_OFFSET_MS).toISOString().slice(0, 10);
const spMonth = (d: Date) => spDay(d).slice(0, 7);
function spWeek(d: Date) {   // segunda-feira da semana (horário de Brasília)
  const local = new Date(d.getTime() - SP_OFFSET_MS); const wd = (local.getUTCDay() + 6) % 7;
  return new Date(local.getTime() - wd * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Revisão (B-2): nomes com data no FUTURO (mais de 1 h à frente) ficam fora do plano — nem contam como o mais recente nem empurram os
 * backups reais para fora da janela (quem só tem permissão de gravar não envenena a retenção); também não são apagados.
 */
export function planRetention(objects: { key: string }[], policy: RetentionPolicy, now: Date = new Date()): { keep: string[]; delete: string[] } {
  const limit = now.getTime() + 3_600_000;
  const backups = objects.map((o) => ({ key: o.key, at: parseBackupKey(o.key) })).filter((o): o is { key: string; at: Date } => o.at !== null && o.at.getTime() <= limit)
    .sort((a, b) => b.at.getTime() - a.at.getTime() || (a.key < b.key ? 1 : -1));
  const keep = new Set<string>();
  if (backups[0]) keep.add(backups[0].key);   // o mais recente nunca sai
  const bucket = (n: number, of: (d: Date) => string) => {
    const seen = new Set<string>();
    for (const b of backups) { if (seen.size >= n) break; const k = of(b.at); if (!seen.has(k)) { seen.add(k); keep.add(b.key); } }
  };
  bucket(Math.max(0, policy.daily), spDay); bucket(Math.max(0, policy.weekly), spWeek); bucket(Math.max(0, policy.monthly), spMonth);
  return { keep: backups.filter((b) => keep.has(b.key)).map((b) => b.key), delete: backups.filter((b) => !keep.has(b.key)).map((b) => b.key) };
}
