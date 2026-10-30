/**
 * Perguntas no terminal dos comandos do backup fora do PC (R-04): senha sem eco e confirmação "SIM". Ctrl+C numa pergunta = CANCELAR
 * (2ª conferência N-4): sem isso o terminal só "pausava" a pergunta e o processo saía sem apagar o que estava em claro.
 */
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { isProductionRuntime } from "@/lib/runtime-env";

export class CancelledError extends Error { override name = "CancelledError"; }

export function askSecret(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    process.stdout.write(question);
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => undefined;   // não ecoa
    rl.on("SIGINT", () => { rl.close(); process.stdout.write("\n"); reject(new CancelledError("Cancelado (Ctrl+C) — nada foi restaurado.")); });
    rl.question("", (a) => { rl.close(); process.stdout.write("\n"); resolve(a); });
  });
}

/** Pergunta COM eco (o que não é segredo, como o ID do cliente OAuth). Ctrl+C = cancelar. */
export function askLine(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.on("SIGINT", () => { rl.close(); process.stdout.write("\n"); reject(new CancelledError("Cancelado (Ctrl+C) — nada foi feito.")); });
    rl.question(question, (a) => { rl.close(); resolve(a); });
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

type Io = { input?: Readable; output?: Writable; interactive?: boolean; envVar?: string };

/**
 * Confirmação explícita: digitar a PALAVRA da ação (revisão do #88, S-2: "DECLARO" e "REVOGAR" no comando fiscal, para que o
 * "SIM" de uma ação nunca confirme outra). Sem terminal, só com a variável de ensaio DESTE comando (`envVar`) contendo a palavra
 * — e nunca em produção (2ª conferência N-10). Ctrl+C = não. Quem chama decide se o ensaio sem terminal é permitido (o fiscal
 * exige também um banco `_test`).
 */
export async function confirmWord(question: string, word: string, io: Io = {}) {
  if (!(io.interactive ?? interactive())) {
    if (isProductionRuntime()) { console.error("Sem terminal interativo em produção: a confirmação só vale digitada no terminal."); return false; }
    return (process.env[io.envVar ?? "BACKUP_RESTORE_CONFIRM"] ?? "") === word;
  }
  const rl = createInterface({ input: io.input ?? process.stdin, output: io.output ?? process.stdout, terminal: true });
  const a = await new Promise<string>((r) => { rl.on("SIGINT", () => r("")); rl.question(question, r); });
  rl.close();
  return a.trim() === word;
}

/** Confirmação "SIM" (restore do backup). Sem terminal, só `BACKUP_RESTORE_CONFIRM=SIM`, e nunca em produção. */
export const confirmYes = (question: string, io: Io = {}) => confirmWord(question, "SIM", io);

/** Há um terminal de verdade nos dois lados (entrada e saída)? */
export const isInteractive = interactive;
