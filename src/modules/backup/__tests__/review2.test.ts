/**
 * R-04 — 2ª conferência de e584b78 (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §11), escrito ANTES da correção:
 *  - N-5: a cifra em fluxo aceita escritas simultâneas sem repetir nonce (fila dentro da classe);
 *  - N-1: com mais de uma VERSÃO do mesmo nome a restauração recusa seguir sem `--versao`; aviso de datas a partir de 6 h;
 *  - N-4: Ctrl+C na pergunta do "SIM" = cancelar; sinal durante a restauração apaga o temporário; sobras velhas com a marca são
 *    apagadas, e só elas (N-11);
 *  - N-10: `BACKUP_RESTORE_CONFIRM=SIM` não vale em produção.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { decryptFile, EncryptWriter, generateBackupKeyPair, protectPrivateKey, unprotectPrivateKey } from "../crypto";

const dir = mkdtempSync(path.join(tmpdir(), "infbk-rev2-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
type Mod = Record<string, unknown>;
const load = async (p: string) => (await import(p).catch(() => ({}))) as Mod;

describe("N-5 — cifra em fluxo com escritas simultâneas", () => {
  it("várias escritas ao mesmo tempo (sem await entre elas) → decifra igual ao conteúdo na ordem, sem nonce repetido", async () => {
    const kp = generateBackupKeyPair();
    const out = path.join(dir, "paralelo.ibk");
    const w = await EncryptWriter.open(out, kp.publicKey, { chunkSize: 64 });
    const parts = Array.from({ length: 40 }, (_, i) => randomBytes(50 + (i % 7) * 13));
    await Promise.all(parts.map((p) => w.write(p)));
    await w.close();
    const back = path.join(dir, "paralelo.out");
    const { privateKey } = unprotectPrivateKey(protectPrivateKey(kp.privateKeyRaw, "senha-de-teste-bem-comprida", kp.publicKey), "senha-de-teste-bem-comprida");
    await decryptFile(out, back, privateKey);
    expect(readFileSync(back).equals(Buffer.concat(parts))).toBe(true);
  });
});

describe("N-1 — versões do mesmo nome e datas", () => {
  const KEY = "infinity/2026/10/infinity-20261017T060000Z-abcd1234.ibk";
  const v = (id: string, iso: string, latest = false) => ({ versionId: id, writtenAt: new Date(iso), latest });
  it("uma versão só → segue; mais de uma sem --versao → RECUSA e recomenda a mais antiga; --versao existente → usa; inexistente → recusa", async () => {
    const m = await load("../restore-source");
    const choose = m.versionChoice as (vs: unknown[], requested?: string) => { versionId?: string; refuse?: string };
    expect(typeof choose).toBe("function");
    expect(choose([v("v1", "2026-10-17T06:04:00Z", true)]).refuse).toBeUndefined();
    const two = [v("v2", "2026-10-17T09:00:00Z", true), v("v1", "2026-10-17T06:04:00Z")];
    const r = choose(two);
    expect(r.refuse).toMatch(/versões|versão/i);
    expect(r.refuse).toMatch(/--versao v1/);   // a mais antiga
    expect(choose(two, "v1")).toMatchObject({ versionId: "v1" });
    expect(choose(two, "v9").refuse).toMatch(/não existe/i);
  });
  it("data do NOME × data de GRAVAÇÃO: 7 h de diferença já avisa (antes só 1 dia); 1 h não", async () => {
    const m = await load("../restore-source");
    const warn = m.writtenAtWarning as (key: string, at?: Date) => string | null;
    expect(typeof warn).toBe("function");
    expect(warn(KEY, new Date("2026-10-17T13:00:00Z"))).toMatch(/ATENÇÃO/);
    expect(warn(KEY, new Date("2026-10-17T07:00:00Z"))).toBeNull();
  });
});

describe("N-4 / N-11 — temporários da restauração e do backup", () => {
  it("sinal durante a restauração → apaga as pastas guardadas e sai com 130", async () => {
    const m = await load("../temp-guard");
    const guard = m.cleanupOnSignal as (paths: () => string[], proc?: unknown) => () => void;
    expect(typeof guard).toBe("function");
    const a = path.join(dir, "guard-a"), b = path.join(dir, "guard-b.parcial");
    mkdirSync(a); writeFileSync(path.join(a, "db.dump"), "em claro"); mkdirSync(b);
    const proc = Object.assign(new EventEmitter(), { exitCode: undefined as number | undefined, exit(c: number) { this.exitCode = c; } });
    const off = guard(() => [a, b], proc);
    proc.emit("SIGINT");
    expect(existsSync(a) || existsSync(b)).toBe(false);
    expect(proc.exitCode).toBe(130);
    off();
    expect(proc.listenerCount("SIGINT") + proc.listenerCount("SIGTERM") + proc.listenerCount("SIGHUP")).toBe(0);
  });
  it("varredura: só pasta com o formato exato E a marca do próprio processo, e (se pedido) mais velha que o limite", async () => {
    const m = await load("../temp-guard");
    const sweep = m.sweepTemp as (root: string, prefix: string, o?: { olderThanMs?: number }) => Promise<number>;
    const marker = m.TEMP_MARKER as string;
    expect(typeof sweep).toBe("function");
    const root = path.join(dir, "varre"); mkdirSync(root);
    const mk = (n: string, withMarker: boolean, hoursOld = 0) => {
      const p = path.join(root, n); mkdirSync(p); writeFileSync(path.join(p, "x"), "dados");
      if (withMarker) writeFileSync(path.join(p, marker), "");
      const t = new Date(Date.now() - hoursOld * 3_600_000); utimesSync(p, t, t);
      return p;
    };
    const old = mk("infinity-restore-Ab12Cd", true, 7), fresh = mk("infinity-restore-Qq11Ww", true, 1);
    const notes = mk("infinity-restore-notas", false, 9), noMarker = mk("infinity-restore-Zz99Yy", false, 9);
    expect(await sweep(root, "infinity-restore-", { olderThanMs: 6 * 3_600_000 })).toBe(1);
    expect([existsSync(old), existsSync(fresh), existsSync(notes), existsSync(noMarker)]).toEqual([false, true, true, true]);
  });
});

describe("N-4 / N-10 — a pergunta do SIM", () => {
  const tty = () => {
    const input = Object.assign(new PassThrough(), { isTTY: true }); const output = Object.assign(new PassThrough(), { isTTY: true });
    output.resume(); return { input, output, interactive: true };
  };
  it("Ctrl+C na pergunta = NÃO (cancelar), mesmo com BACKUP_RESTORE_CONFIRM=SIM no ambiente", async () => {
    const { confirmYes } = (await import("../../../../scripts/ops/backup-tty")) as unknown as { confirmYes: (q: string, io?: unknown) => Promise<boolean> };
    process.env.BACKUP_RESTORE_CONFIRM = "SIM";
    try {
      const io = tty(); const p = confirmYes("SIM? ", io);
      setTimeout(() => io.input.write("\x03"), 50);
      await expect(p).resolves.toBe(false);
    } finally { delete process.env.BACKUP_RESTORE_CONFIRM; }
  }, 3000);
  it("no terminal, digitar SIM confirma", async () => {
    const { confirmYes } = (await import("../../../../scripts/ops/backup-tty")) as unknown as { confirmYes: (q: string, io?: unknown) => Promise<boolean> };
    const io = tty(); const p = confirmYes("SIM? ", io);
    setTimeout(() => io.input.write("SIM\r"), 50);
    await expect(p).resolves.toBe(true);
  }, 3000);
  it("N-10: sem terminal, em PRODUÇÃO, BACKUP_RESTORE_CONFIRM=SIM é ignorado", async () => {
    const { confirmYes } = (await import("../../../../scripts/ops/backup-tty")) as unknown as { confirmYes: (q: string, io?: unknown) => Promise<boolean> };
    const saved = { NODE_ENV: process.env.NODE_ENV, APP_ENV: process.env.APP_ENV };
    Object.assign(process.env, { NODE_ENV: "production", APP_ENV: "", BACKUP_RESTORE_CONFIRM: "SIM" });
    try { await expect(confirmYes("SIM? ", { interactive: false })).resolves.toBe(false); }
    finally {
      for (const [k, val] of Object.entries(saved)) { if (val === undefined) delete process.env[k]; else process.env[k] = val; }
      delete process.env.BACKUP_RESTORE_CONFIRM;
    }
  });
});
