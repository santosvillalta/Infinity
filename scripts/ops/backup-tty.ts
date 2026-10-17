/** Perguntas no terminal dos comandos do backup fora do PC (R-04): senha sem eco e confirmação "SIM". */
import { createInterface } from "node:readline";
import { isProductionRuntime } from "@/lib/runtime-env";

export function askSecret(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    process.stdout.write(question);
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => undefined;   // não ecoa
    rl.question("", (a) => { rl.close(); process.stdout.write("\n"); resolve(a); });
  });
}

const interactive = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);

/**
 * Senha da chave: no terminal (sem eco). Sem terminal, só por BACKUP_KEY_PASSPHRASE — para ENSAIO automatizado; recusada em
 * produção (revisão B-5: a senha da chave nunca fica no ambiente do servidor).
 */
export async function passphrase(question: string) {
  if (interactive()) return askSecret(question);
  const p = process.env.BACKUP_KEY_PASSPHRASE ?? "";
  if (!p || isProductionRuntime()) { console.error("Sem terminal interativo: rode num terminal (a senha é perguntada sem aparecer na tela)."); process.exit(2); }
  return p;
}

/** Confirmação explícita: digitar SIM. Sem terminal, só com BACKUP_RESTORE_CONFIRM=SIM (ensaio). */
export async function confirmYes(question: string) {
  if (!interactive()) return (process.env.BACKUP_RESTORE_CONFIRM ?? "") === "SIM";
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await new Promise<string>((r) => rl.question(question, r)); rl.close();
  return a.trim() === "SIM";
}
