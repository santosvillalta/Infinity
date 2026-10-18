/**
 * Caminhos LOCAIS do PC em texto que vai para o repositório (V-44, revisões do #81/#82/#83): pasta do usuário do Windows
 * (`C:\Users\<nome>\`, também escapada em JSON), a mesma no Git Bash/WSL (`/c/Users/`, `/mnt/c/Users/`), no macOS (`/Users/<nome>/`),
 * `AppData` (onde moram o scratchpad e o Temp das sessões) e `.claude/worktrees` (pasta de trabalho das sessões). No PC do dono
 * (Windows), também o NOME do usuário logado como palavra inteira — lido de `os.userInfo()`/`USERNAME`, nunca escrito aqui.
 *
 * Devolve só ARQUIVO:LINHA e o NOME do padrão — nunca o conteúdo da linha (a mensagem não pode reimprimir o que vazou).
 * Placeholder entre sinais de menor/maior (`C:\Users\<voce>\`) não conta: é instrução, não caminho de alguém.
 */
import { userInfo } from "node:os";

export type LocalPathHit = { file: string; line: number; pattern: string };

// uma ou mais barras de qualquer tipo: \ (Windows), \\ e \\\\ (JSON escapado), /. Uma CLASSE só (revisão do #90, N-1): a versão
// `(?:\\{1,4}|/)+` tinha alternativas sobrepostas e o retrocesso crescia exponencialmente numa linha "X:" com dezenas de barras
const SEP = String.raw`[\\/]+`;
const PATTERNS: [string, RegExp][] = [
  ["pasta do usuário do Windows", new RegExp(String.raw`[A-Za-z]:${SEP}Users${SEP}(?!<)[^\\/\s"'<>|]+`, "i")],
  ["pasta do usuário no Git Bash/WSL", new RegExp(String.raw`(?:^|[^A-Za-z0-9_.-])/(?:mnt/)?[a-z]/Users/(?!<)[^/\s"'<>]+`, "i")],
  ["pasta do usuário no macOS", /(?:^|[\s"'(=])\/Users\/(?!<|Shared\/)[^/\s"'<>]+\//],
  ["pasta AppData", new RegExp(String.raw`AppData${SEP}`, "i")],
  // os rótulos não podem casar com os próprios padrões: a saída do teste vai para docs/evidence
  ["pasta de trabalho do Claude", new RegExp(String.raw`\.claude${SEP}worktrees`, "i")],
];

/** Nomes genéricos de máquina/CI que não identificam ninguém (no runner Linux o usuário é root/runner). */
const GENERIC_USERS = new Set(["root", "runner", "admin", "administrator", "administrador", "user", "usuario", "usuário", "ubuntu",
  "node", "postgres", "docker", "default", "guest", "public", "github", "actions"]);

/** O nome do usuário logado, só no Windows e só se identificar alguém (3+ caracteres, não genérico). */
export function currentUserName(platform: string = process.platform, env: Record<string, string | undefined> = process.env,
  info: () => string = () => userInfo().username): string | null {
  if (platform !== "win32") return null;
  let name = env.USERNAME ?? "";
  try { name = info() || name; } catch { /* sem conta de sistema: fica o do ambiente */ }
  name = name.trim();
  if (name.length < 3 || GENERIC_USERS.has(name.toLowerCase())) return null;
  return name;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Varre um texto. `userName` (opcional) é procurado como palavra inteira ("ana" não casa dentro de "banana"). */
export function findLocalPaths(file: string, text: string, userName: string | null = null): LocalPathHit[] {
  const extra: [string, RegExp][] = userName ? [["nome do usuário do PC", new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escapeRe(userName)}(?![\\p{L}\\p{N}_])`, "iu")]] : [];
  const hits: LocalPathHit[] = [];
  text.split(/\r?\n/).forEach((l, i) => {
    for (const [pattern, re] of [...PATTERNS, ...extra]) if (re.test(l)) hits.push({ file, line: i + 1, pattern });
  });
  return hits;
}

/** Mensagem curta: até `max` ocorrências, só arquivo:linha e o padrão. */
export function formatHits(hits: LocalPathHit[], max = 20): string {
  const shown = hits.slice(0, max).map((h) => `${h.file}:${h.line} — ${h.pattern}`);
  return [...shown, ...(hits.length > max ? [`… e mais ${hits.length - max}`] : [])].join("\n");
}
