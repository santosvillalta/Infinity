/**
 * R-04 — 2ª conferência de e584b78 (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §11), escrito ANTES da correção:
 *  - N-1: o S3 lista as VERSÕES de um nome e baixa uma versão escolhida (`VersionId`); Drive e pasta não têm versões → recusa clara;
 *  - N-6: no Drive, enviar um nome que já existe → recusa sem enviar; baixar/apagar com DUPLICATA → recusa (possível adulteração).
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import { GetObjectCommand, ListObjectVersionsCommand } from "@aws-sdk/client-s3";
import { S3BackupDestination } from "../s3/s3-backup-destination";
import { GDriveBackupDestination } from "../gdrive/gdrive-backup-destination";
import { DirBackupDestination } from "../dir/dir-backup-destination";

const dir = mkdtempSync(path.join(tmpdir(), "infbk-destrev2-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const KEY = "infinity/2026/10/infinity-20261017T060000Z-abcd1234.ibk";
const s3cfg = { endpoint: "https://s3.exemplo-provedor.com", bucket: "infinity-backup", accessKey: "a", secretKey: "s" };
type Versions = { versions?: (key: string) => Promise<{ versionId: string; writtenAt: Date; latest: boolean }[]> };
type GetV = { get: (key: string, out: string, o?: { versionId?: string }) => Promise<void> };

describe("N-1 — versões no S3", () => {
  it("lista as versões SÓ daquele nome (não as de nomes parecidos), da mais antiga para a mais nova, marcando a atual", async () => {
    const sent: unknown[] = [];
    const d = new S3BackupDestination(s3cfg, { send: async (c: unknown) => { sent.push(c); return c instanceof ListObjectVersionsCommand ? { Versions: [
      { Key: KEY, VersionId: "v2", LastModified: new Date("2026-10-17T09:00:00Z"), IsLatest: true },
      { Key: `${KEY}.outro`, VersionId: "x1", LastModified: new Date("2026-10-17T07:00:00Z"), IsLatest: true },
      { Key: KEY, VersionId: "v1", LastModified: new Date("2026-10-17T06:04:00Z"), IsLatest: false }] } : {}; } }) as unknown as Versions;
    expect(typeof d.versions).toBe("function");
    const vs = await d.versions!(KEY);
    expect(vs.map((v) => v.versionId)).toEqual(["v1", "v2"]);
    expect(vs.map((v) => v.latest)).toEqual([false, true]);
    expect((sent[0] as ListObjectVersionsCommand).input).toMatchObject({ Bucket: "infinity-backup", Prefix: KEY });
  });
  it("baixa a versão pedida (VersionId); sem versão, a atual", async () => {
    const sent: unknown[] = [];
    const d = new S3BackupDestination(s3cfg, { send: async (c: unknown) => { sent.push(c); return { Body: Readable.from([Buffer.from("cifrado")]) }; } }) as unknown as GetV;
    await d.get(KEY, path.join(dir, "v1.ibk"), { versionId: "v1" });
    await d.get(KEY, path.join(dir, "atual.ibk"));
    expect((sent[0] as GetObjectCommand).input).toMatchObject({ Key: KEY, VersionId: "v1" });
    expect((sent[1] as GetObjectCommand).input.VersionId).toBeUndefined();
  });
  it("Drive e pasta não têm versões: pedir uma versão → recusa clara", async () => {
    const root = path.join(dir, "destino"); mkdirSync(path.join(root, "infinity", "2026", "10"), { recursive: true });
    writeFileSync(path.join(root, ...KEY.split("/")), "cifrado");
    await expect((new DirBackupDestination(root) as unknown as GetV).get(KEY, path.join(dir, "d.ibk"), { versionId: "v1" })).rejects.toThrow(/vers/i);
    const g = new GDriveBackupDestination({ clientId: "c", clientSecret: "s", refreshToken: "r", folderId: "pasta_de_teste_123" },
      (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch) as unknown as GetV;
    await expect(g.get(KEY, path.join(dir, "g.ibk"), { versionId: "v1" })).rejects.toThrow(/vers/i);
  });
});

describe("N-6 — Google Drive: nome repetido e duplicata", () => {
  const CFG = { clientId: "cliente", clientSecret: "segredo", refreshToken: "refresh", folderId: "pasta_de_teste_123" };
  function drive(files: { id: string; key: string }[]) {
    const calls: { url: string; init: RequestInit }[] = [];
    const http = (async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      if (url.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600, scope: "https://www.googleapis.com/auth/drive.file" }), { status: 200 });
      if (url.includes("/drive/v3/files?")) return new Response(JSON.stringify({ files: files.map((f) => ({ id: f.id, size: "7", createdTime: "2026-10-17T06:04:00Z", appProperties: { infinityKey: f.key } })) }), { status: 200 });
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    return { http, calls };
  }
  const file = path.join(dir, "b.ibk"); writeFileSync(file, "cifrado");
  const md5 = createHash("md5").update("cifrado").digest();
  it("enviar um nome que já existe no Drive → recusa SEM iniciar o envio", async () => {
    const f = drive([{ id: "arq-1", key: KEY }]);
    await expect(new GDriveBackupDestination(CFG, f.http).put(KEY, file, { bytes: 7, md5 })).rejects.toThrow(/já existe/i);
    expect(f.calls.some((c) => c.url.includes("/upload/"))).toBe(false);
  });
  it("baixar ou apagar um nome com DUPLICATA → recusa (possível adulteração), nada vai para a lixeira", async () => {
    const f = drive([{ id: "arq-1", key: KEY }, { id: "arq-plantado", key: KEY }]);
    const d = new GDriveBackupDestination(CFG, f.http);
    await expect(d.get(KEY, path.join(dir, "dup.ibk"))).rejects.toThrow(/mais de um/i);
    await expect(d.delete(KEY)).rejects.toThrow(/mais de um/i);
    expect(f.calls.some((c) => c.init.method === "PATCH")).toBe(false);
  });
});
