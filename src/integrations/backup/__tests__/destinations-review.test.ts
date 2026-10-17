/**
 * R-04 — revisão independente de f4502d3 (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §10), escrito ANTES da correção:
 *  - A-1: o envio ao S3 não pode sobrescrever um backup existente (`If-None-Match: *`; 412 → falha clara; provedor que não aceita
 *    o cabeçalho → falha clara);
 *  - M-7: no Drive, a retenção manda para a LIXEIRA (não apaga de vez);
 *  - M-3: token do Drive com escopo além de `drive.file` → recusado; o comando de autorização pede só `drive.file`, com PKCE;
 *  - M-1: a listagem traz a data de GRAVAÇÃO do provedor (para comparar com a data do nome).
 */
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { S3BackupDestination } from "../s3/s3-backup-destination";
import { GDriveBackupDestination } from "../gdrive/gdrive-backup-destination";

const dir = mkdtempSync(path.join(tmpdir(), "infbk-destrev-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const file = path.join(dir, "b.ibk"); writeFileSync(file, "cifrado de teste");
const md5 = createHash("md5").update("cifrado de teste").digest();
const KEY = "infinity/2026/10/infinity-20261017T060000Z-abcd1234.ibk";
const s3cfg = { endpoint: "https://s3.exemplo-provedor.com", bucket: "infinity-backup", accessKey: "a", secretKey: "s" };

describe("A-1 — S3 não sobrescreve", () => {
  it("o envio leva If-None-Match: * (o provedor recusa gravar por cima)", async () => {
    const sent: unknown[] = [];
    await new S3BackupDestination(s3cfg, { send: async (c: unknown) => { sent.push(c); return {}; } }).put(KEY, file, { bytes: 16, md5 });
    expect((sent[0] as PutObjectCommand).input).toMatchObject({ IfNoneMatch: "*" });
  });
  it("412 (já existe) → falha clara, sem tentar de novo por cima", async () => {
    const err = Object.assign(new Error("At least one of the pre-conditions you specified did not hold"), { name: "PreconditionFailed", $metadata: { httpStatusCode: 412 } });
    let calls = 0;
    const d = new S3BackupDestination(s3cfg, { send: async () => { calls++; throw err; } });
    await expect(d.put(KEY, file, { bytes: 16, md5 })).rejects.toThrow(/já existe/i);
    expect(calls).toBe(1);
  });
  it("provedor que não aceita gravação condicional (501) → falha clara", async () => {
    const err = Object.assign(new Error("not implemented"), { name: "NotImplemented", $metadata: { httpStatusCode: 501 } });
    const d = new S3BackupDestination(s3cfg, { send: async () => { throw err; } });
    await expect(d.put(KEY, file, { bytes: 16, md5 })).rejects.toThrow(/não aceita/i);
  });
  it("a listagem traz a data de gravação do provedor", async () => {
    const d = new S3BackupDestination(s3cfg, { send: async (c: unknown) => (c instanceof ListObjectsV2Command
      ? { Contents: [{ Key: KEY, Size: 9, LastModified: new Date("2026-10-20T10:00:00Z") }] } : {}) });
    const [o] = await d.list("infinity/");
    expect(o!.createdAt.toISOString()).toBe("2026-10-17T06:00:00.000Z");
    expect((o as unknown as { writtenAt?: Date }).writtenAt?.toISOString()).toBe("2026-10-20T10:00:00.000Z");
  });
});

describe("Google Drive — escopo e lixeira", () => {
  const CFG = { clientId: "cliente", clientSecret: "SEGREDO-NAO-PODE-VAZAR", refreshToken: "REFRESH-NAO-PODE-VAZAR", folderId: "pasta_de_teste_123" };
  function drive(scope: string) {
    const calls: { url: string; init: RequestInit }[] = [];
    const http = (async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      if (url.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600, scope }), { status: 200 });
      if (url.includes("/drive/v3/files?")) return new Response(JSON.stringify({ files: [{ id: "arq-1", size: "9", createdTime: "2026-10-17T06:00:00Z", appProperties: { infinityKey: KEY } }] }), { status: 200 });
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    return { http, calls };
  }
  it("M-3: token com escopo amplo (`drive`) → recusado, sem vazar segredo", async () => {
    const d = new GDriveBackupDestination(CFG, drive("https://www.googleapis.com/auth/drive").http);
    const err = await d.list("infinity/").catch((e: Error) => e);
    expect(String(err)).toMatch(/escopo/i);
    expect(String(err)).not.toMatch(/NAO-PODE-VAZAR/);
  });
  it("M-7: apagar = mandar para a LIXEIRA (PATCH trashed:true), nunca DELETE", async () => {
    const f = drive("https://www.googleapis.com/auth/drive.file"); const d = new GDriveBackupDestination(CFG, f.http);
    await d.delete(KEY);
    expect(f.calls.some((c) => c.init.method === "DELETE")).toBe(false);
    const patch = f.calls.find((c) => c.init.method === "PATCH" && c.url.includes("/files/arq-1"))!;
    expect(JSON.parse(String(patch.init.body))).toEqual({ trashed: true });
  });
});

describe("M-3 — comando de autorização do Drive", () => {
  it("URL só com o escopo drive.file, PKCE S256, retorno local e acesso offline", async () => {
    const A = await import("../gdrive/gdrive-auth");
    const u = new URL(A.buildAuthUrl({ clientId: "cliente", redirectUri: "http://127.0.0.1:53682", state: "estado", codeChallenge: "desafio" }));
    expect(u.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/drive.file");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:53682");
  });
  it("troca do código: escopo diferente de drive.file → recusa; certo → devolve o refresh token", async () => {
    const A = await import("../gdrive/gdrive-auth");
    const http = (scope: string) => (async () => new Response(JSON.stringify({ refresh_token: "novo-refresh", access_token: "x", scope }), { status: 200 })) as unknown as typeof fetch;
    const base = { clientId: "c", clientSecret: "s", code: "codigo", codeVerifier: "verificador", redirectUri: "http://127.0.0.1:53682" };
    await expect(A.exchangeCode({ ...base, http: http("https://www.googleapis.com/auth/drive") })).rejects.toThrow(/escopo/i);
    expect(await A.exchangeCode({ ...base, http: http("https://www.googleapis.com/auth/drive.file") })).toBe("novo-refresh");
  });
});
