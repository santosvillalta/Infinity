/**
 * R-04 — 3ª conferência de 989ca1d (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §12), escrito ANTES da correção:
 *  - N3-1: sem poder listar as versões e sem `--versao`, `--objeto` RECUSA (não baixa a versão atual às cegas);
 *  - N3-4: marcador de exclusão como versão atual (alguém "apagou") → nenhuma versão é a atual → recusa sem `--versao`;
 *  - N3-3: a limpeza por sinal tenta de novo e, se não conseguir apagar, manda o técnico apagar a pasta.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ListObjectVersionsCommand } from "@aws-sdk/client-s3";
import { fetchBackupObject, versionChoice } from "../restore-source";
import { cleanupOnSignal } from "../temp-guard";
import { S3BackupDestination } from "@/integrations/backup/s3/s3-backup-destination";

const dir = mkdtempSync(path.join(tmpdir(), "infbk-rev3-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const KEY = "infinity/2026/10/infinity-20261017T060000Z-abcd1234.ibk";
const fake = (versions: () => Promise<unknown[]>) => {
  const gets: unknown[] = [];
  return { gets, d: { id: "s3" as const, versions, list: async () => [], put: async () => undefined, delete: async () => undefined,
    get: async (_k: string, out: string, opts?: unknown) => { gets.push(opts ?? {}); writeFileSync(out, "cifrado"); } } };
};

describe("N3-1 — sem poder listar as versões", () => {
  it("sem --versao → RECUSA sem baixar, dizendo a permissão que falta (ou --arquivo pelo painel)", async () => {
    const f = fake(async () => { throw Object.assign(new Error("Access Denied"), { name: "AccessDenied" }); });
    const err = await fetchBackupObject(f.d as never, KEY, undefined, path.join(dir, "n31.ibk")).catch((e: Error) => e);
    expect(String(err)).toMatch(/ListBucketVersions/);
    expect(String(err)).toMatch(/--arquivo/);
    expect(f.gets).toEqual([]);
  });
});

describe("N3-4 — marcador de exclusão", () => {
  it("nenhuma versão é a atual (a atual é um marcador de exclusão) → recusa sem --versao, mesmo com uma versão só", () => {
    const only = [{ versionId: "v1", writtenAt: new Date("2026-10-17T06:04:00Z"), latest: false }];
    expect(versionChoice(only).refuse).toMatch(/marcador|apagad/i);
    expect(versionChoice(only, "v1")).toMatchObject({ versionId: "v1" });
  });
  it("o S3 lê os marcadores: com o marcador como atual, nenhuma versão volta como `latest`", async () => {
    const d = new S3BackupDestination({ endpoint: "https://s3.exemplo-provedor.com", bucket: "infinity-backup", accessKey: "a", secretKey: "s" },
      { send: async (c: unknown) => (c instanceof ListObjectVersionsCommand ? {
        Versions: [{ Key: KEY, VersionId: "v1", LastModified: new Date("2026-10-17T06:04:00Z"), IsLatest: false }],
        DeleteMarkers: [{ Key: KEY, VersionId: "dm1", LastModified: new Date("2026-10-17T09:00:00Z"), IsLatest: true }] } : {}) });
    const vs = await d.versions(KEY);
    expect(vs.map((v) => [v.versionId, v.latest])).toEqual([["v1", false]]);
    const err = await fetchBackupObject(d, KEY, undefined, path.join(dir, "n34.ibk")).catch((e: Error) => e);
    expect(String(err)).toMatch(/marcador|apagad/i);
  });
});

describe("N3-3 — limpeza por sinal que não consegue apagar", () => {
  const proc = () => Object.assign(new EventEmitter(), { exitCode: undefined as number | undefined, exit(c: number) { this.exitCode = c; } });
  it("tenta de novo (arquivo preso por um instante) e apaga", () => {
    let calls = 0; const warns: string[] = [];
    const p = proc();
    const off = (cleanupOnSignal as unknown as (paths: () => string[], proc: unknown, o: unknown) => () => void)(() => ["X"], p,
      { rm: () => { calls++; if (calls < 3) throw Object.assign(new Error("busy"), { code: "EBUSY" }); }, warn: (m: string) => warns.push(m) });
    p.emit("SIGINT");
    expect(calls).toBe(3);
    expect(warns).toEqual([]);
    expect(p.exitCode).toBe(130);
    off();
  });
  it("não conseguiu → manda o técnico apagar ESTA pasta (dado em claro)", () => {
    const warns: string[] = [];
    const p = proc();
    const off = (cleanupOnSignal as unknown as (paths: () => string[], proc: unknown, o: unknown) => () => void)(() => ["pasta-com-o-dump"], p,
      { rm: () => { throw Object.assign(new Error("busy"), { code: "EBUSY" }); }, warn: (m: string) => warns.push(m) });
    p.emit("SIGINT");
    expect(warns.join("\n")).toMatch(/APAGUE/);
    expect(warns.join("\n")).toContain("pasta-com-o-dump");
    expect(p.exitCode).toBe(130);
    off();
  });
});
