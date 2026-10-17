/** Pergunta uma senha no terminal SEM mostrar o que é digitado (comandos do backup fora do PC, R-04). */
import { createInterface } from "node:readline";

export function askSecret(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    process.stdout.write(question);
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => undefined;   // não ecoa
    rl.question("", (a) => { rl.close(); process.stdout.write("\n"); resolve(a); });
  });
}

/** Senha da chave: no terminal (sem eco). Sem terminal, só por BACKUP_KEY_PASSPHRASE — para ensaio automatizado, nunca no servidor. */
export async function passphrase(question: string) {
  if (process.stdin.isTTY && process.stdout.isTTY) return askSecret(question);
  const p = process.env.BACKUP_KEY_PASSPHRASE ?? "";
  if (!p) { console.error("Sem terminal interativo: rode num terminal (a senha é perguntada sem aparecer na tela)."); process.exit(2); }
  return p;
}
