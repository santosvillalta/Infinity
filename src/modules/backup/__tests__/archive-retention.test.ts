/**
 * R-04 — pacote do backup e retenção (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.1 e §6), escrito ANTES do código.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ArchiveWriter, ENTRY, readArchive } from "../archive";
import { planRetention, backupObjectKey, parseBackupKey } from "../retention";

const dir = mkdtempSync(path.join(tmpdir(), "infbk-ar-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("pacote", () => {
  it("ida e volta: dump, arquivos e manifesto no fim, com SHA-256 de cada entrada", async () => {
    const f = path.join(dir, "a.bin"); writeFileSync(f, "conteúdo do arquivo");
    const out = path.join(dir, "pacote");
    const w = await ArchiveWriter.open(out);
    const dump = await w.addBuffer(ENTRY.DB, "db.dump", Buffer.from("dump de teste"));
    const file = await w.addFile(ENTRY.FILE, "private/x/a.bin", f);
    await w.addBuffer(ENTRY.MANIFEST, "manifest.json", Buffer.from(JSON.stringify({ ok: 1 })));
    await w.close();
    expect(dump.size).toBe(13); expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    const seen: { type: number; name: string; body: string }[] = [];
    await readArchive(out, async (e, read) => { seen.push({ type: e.type, name: e.name, body: (await read()).toString() }); });
    expect(seen).toEqual([{ type: ENTRY.DB, name: "db.dump", body: "dump de teste" }, { type: ENTRY.FILE, name: "private/x/a.bin", body: "conteúdo do arquivo" },
      { type: ENTRY.MANIFEST, name: "manifest.json", body: '{"ok":1}' }]);
  });
  it("pacote cortado (sem a marca de fim) → recusa", async () => {
    const out = path.join(dir, "pacote2");
    const w = await ArchiveWriter.open(out); await w.addBuffer(ENTRY.DB, "db.dump", Buffer.from("x".repeat(50))); await w.close();
    const raw = readFileSync(out); writeFileSync(out, raw.subarray(0, raw.length - 10));
    await expect(readArchive(out, async (_e, read) => { await read(); })).rejects.toThrow(/cortad|incomplet/i);
  });
  it("nome de entrada com `..` ou absoluto → recusa (não escapa da pasta de destino)", async () => {
    const w = await ArchiveWriter.open(path.join(dir, "pacote3"));
    await expect(w.addBuffer(ENTRY.FILE, "../fora.txt", Buffer.from("x"))).rejects.toThrow(/nome/i);
    await expect(w.addBuffer(ENTRY.FILE, "/etc/passwd", Buffer.from("x"))).rejects.toThrow(/nome/i);
    await w.close();
  });
});

describe("retenção (14 diários, 8 semanais, 12 mensais; horário de Brasília)", () => {
  const at = (iso: string) => ({ key: backupObjectKey(new Date(iso), "abcd1234"), createdAt: new Date(iso) });
  it("nome do objeto carrega a data, e a data volta do nome", () => {
    const k = backupObjectKey(new Date("2026-10-17T06:00:00Z"), "abcd1234");
    expect(k).toBe("infinity/2026/10/infinity-20261017T060000Z-abcd1234.ibk");
    expect(parseBackupKey(k)?.toISOString()).toBe("2026-10-17T06:00:00.000Z");
    expect(parseBackupKey("outra-coisa.txt")).toBeNull();
  });
  it("40 dias de backups diários: guarda 14 dias + 1 por semana (8) + 1 por mês (12) e nunca o mais recente", () => {
    const objs = Array.from({ length: 40 }, (_, i) => at(new Date(Date.UTC(2026, 8, 8 + i, 6)).toISOString()));
    const p = planRetention(objs, { daily: 14, weekly: 8, monthly: 12 }, new Date("2026-10-18T00:00:00Z"));
    const newest = objs[objs.length - 1]!.key;
    expect(p.keep).toContain(newest);
    expect(p.keep.length + p.delete.length).toBe(40);
    // os 14 dias mais recentes ficam
    for (const o of objs.slice(-14)) expect(p.keep).toContain(o.key);
    expect(p.delete.length).toBeGreaterThan(0);
  });
  it("janela zero ainda guarda o mais recente; objetos que não são do backup nunca entram no plano", () => {
    const objs = [at("2026-10-01T06:00:00Z"), at("2026-10-02T06:00:00Z"), { key: "infinity/leia-me.txt", createdAt: new Date("2020-01-01") }];
    const p = planRetention(objs, { daily: 0, weekly: 0, monthly: 0 }, new Date("2026-10-18T00:00:00Z"));
    expect(p.keep).toEqual([objs[1]!.key]);
    expect(p.delete).toEqual([objs[0]!.key]);
  });
});
