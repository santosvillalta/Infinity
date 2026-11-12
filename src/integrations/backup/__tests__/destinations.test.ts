/**
 * R-04 — destinos do backup (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.1): S3-compatível (cliente simulado) e Google Drive
 * (fetch simulado). Sem rede: confere o que é pedido ao provedor — integridade (Content-MD5 / MD5 devolvido), nomes, listagem,
 * renovação do token — e que nenhum segredo vai para mensagem de erro.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { S3BackupDestination } from "../s3/s3-backup-destination";
import { GDriveBackupDestination } from "../gdrive/gdrive-backup-destination";
import { DestinationFullError } from "@/modules/backup/ports/backup-destination";

const dir = mkdtempSync(path.join(tmpdir(), "infbk-dest-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const file = path.join(dir, "b.ibk"); writeFileSync(file, "conteúdo cifrado de teste");
const body = readFileSync(file); const md5 = createHash("md5").update(body).digest();
const KEY = "infinity/2026/10/infinity-20261017T060000Z-abcd1234.ibk";

describe("S3-compatível", () => {
  const sent: unknown[] = [];
  const client = { send: async (c: unknown) => {
    sent.push(c);
    if (c instanceof ListObjectsV2Command) return (c.input.ContinuationToken
      ? { Contents: [{ Key: "infinity/2026/10/infinity-20261016T060000Z-00000002.ibk", Size: 7 }], IsTruncated: false }
      : { Contents: [{ Key: KEY, Size: 9 }], IsTruncated: true, NextContinuationToken: "pagina-2" });
    if (c instanceof GetObjectCommand) return { Body: Readable.from([Buffer.from("baixado")]) };
    return {};
  } };
  const s3 = new S3BackupDestination({ endpoint: "https://s3.exemplo-provedor.com", bucket: "infinity-backup", accessKey: "a", secretKey: "s" }, client);

  it("envio com Content-MD5 do arquivo inteiro, tamanho e bucket certos", async () => {
    await s3.put(KEY, file, { bytes: body.length, md5 });
    const put = sent.find((c) => c instanceof PutObjectCommand) as PutObjectCommand;
    expect(put.input).toMatchObject({ Bucket: "infinity-backup", Key: KEY, ContentLength: body.length, ContentMD5: md5.toString("base64") });
  });
  it("lista todas as páginas e tira a data do nome", async () => {
    const l = await s3.list("infinity/");
    expect(l.map((o) => o.key)).toEqual([KEY, "infinity/2026/10/infinity-20261016T060000Z-00000002.ibk"]);
    expect(l[0]!.createdAt.toISOString()).toBe("2026-10-17T06:00:00.000Z");
  });
  it("baixa para um arquivo e apaga por nome", async () => {
    const out = path.join(dir, "baixado"); await s3.get(KEY, out); expect(readFileSync(out, "utf8")).toBe("baixado");
    await s3.delete(KEY); expect(sent.some((c) => c instanceof DeleteObjectCommand && c.input.Key === KEY)).toBe(true);
  });
  it("arquivo maior que 5 GB → recusa (sem envio em partes)", async () => {
    await expect(s3.put(KEY, file, { bytes: 6 * 1024 ** 3, md5 })).rejects.toThrow(/5 GB/);
  });
});

describe("Google Drive", () => {
  type Call = { url: string; init: RequestInit & { duplex?: string } };
  /** `initError`/`putError`: resposta de erro do Drive no início ou no corpo do envio (o Google devolve `{ error: { code, message, errors: [{ reason }] } }`). */
  type DriveError = { status: number; message: string; reason?: string };
  const driveErrorResponse = (e: DriveError) => new Response(JSON.stringify({ error: { code: e.status, message: e.message, errors: e.reason ? [{ message: e.message, domain: "usageLimits", reason: e.reason }] : [] } }), { status: e.status });
  function fakeDrive(opts: { md5?: string; tokenError?: boolean; initError?: DriveError; putError?: DriveError } = {}) {
    const calls: Call[] = []; let tokens = 0;
    const http = (async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        tokens++;
        return opts.tokenError ? new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })
          : new Response(JSON.stringify({ access_token: `tok-${tokens}`, expires_in: 3600, scope: "https://www.googleapis.com/auth/drive.file" }), { status: 200 });
      }
      if (url.includes("uploadType=resumable")) return opts.initError ? driveErrorResponse(opts.initError) : new Response("", { status: 200, headers: { Location: "https://www.googleapis.com/upload/drive/v3/files?upload_id=sessao-1" } });
      if (url.includes("upload_id=sessao-1") && opts.putError) return driveErrorResponse(opts.putError);
      if (url.includes("upload_id=sessao-1")) {
        const chunks: Buffer[] = []; for await (const c of Readable.fromWeb(init.body as never)) chunks.push(Buffer.from(c as Uint8Array));
        const got = Buffer.concat(chunks);
        return new Response(JSON.stringify({ id: "arq-1", size: String(got.length), md5Checksum: opts.md5 ?? createHash("md5").update(got).digest("hex") }), { status: 200 });
      }
      if (url.includes("/drive/v3/files?") && (!init.method || init.method === "GET")) {
        const page = new URL(url).searchParams.get("pageToken");
        return new Response(JSON.stringify(page
          ? { files: [{ id: "arq-2", size: "7", createdTime: "2026-10-16T06:00:00Z", appProperties: { infinityKey: "infinity/2026/10/infinity-20261016T060000Z-00000002.ibk" } }] }
          : { nextPageToken: "p2", files: [{ id: "arq-1", size: "9", createdTime: "2026-10-17T06:00:00Z", appProperties: { infinityKey: KEY } }, { id: "outro", size: "1", createdTime: "2026-01-01T00:00:00Z" }] }), { status: 200 });
      }
      if (init.method === "DELETE" || init.method === "PATCH") return new Response("{}", { status: 200 });
      if (url.includes("alt=media")) return new Response("baixado do drive", { status: 200 });
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;
    return { http, calls, tokens: () => tokens };
  }
  const CFG = { clientId: "cliente", clientSecret: "SEGREDO-NAO-PODE-VAZAR", refreshToken: "REFRESH-NAO-PODE-VAZAR", folderId: "pasta_de_teste_123" };

  // um backup NOVO (o KEY já está na pasta simulada; nome repetido é recusado antes do envio — 2ª conferência N-6)
  const NEW_KEY = "infinity/2026/10/infinity-20261018T060000Z-ef567890.ibk";
  it("envio retomável na pasta, com o nome completo guardado; o MD5 devolvido confere", async () => {
    const f = fakeDrive(); const d = new GDriveBackupDestination(CFG, f.http);
    await d.put(NEW_KEY, file, { bytes: body.length, md5 });
    const initCall = f.calls.find((c) => c.url.includes("uploadType=resumable"))!;
    expect(JSON.parse(String(initCall.init.body))).toEqual({ name: "infinity-20261018T060000Z-ef567890.ibk", parents: ["pasta_de_teste_123"], appProperties: { infinityKey: NEW_KEY } });
    expect((initCall.init.headers as Record<string, string>).Authorization).toBe("Bearer tok-1");
    const form = f.calls.find((c) => c.url.startsWith("https://oauth2.googleapis.com/token"))!.init.body as URLSearchParams;
    expect(form.get("grant_type")).toBe("refresh_token");
    expect(f.tokens()).toBe(1);   // token reaproveitado no envio
  });
  it("MD5 devolvido diferente → manda o arquivo enviado para a lixeira e falha", async () => {
    const f = fakeDrive({ md5: "0".repeat(32) }); const d = new GDriveBackupDestination(CFG, f.http);
    await expect(d.put(NEW_KEY, file, { bytes: body.length, md5 })).rejects.toThrow(/não confere/);
    expect(f.calls.some((c) => c.init.method === "PATCH" && c.url.endsWith("/files/arq-1"))).toBe(true);
  });
  it("autorização recusada → erro claro, sem token nem segredo na mensagem", async () => {
    const d = new GDriveBackupDestination(CFG, fakeDrive({ tokenError: true }).http);
    const err = await d.put(KEY, file, { bytes: body.length, md5 }).catch((e: Error) => e);
    expect(String(err)).toMatch(/autorização/);
    expect(String(err)).not.toMatch(/NAO-PODE-VAZAR/);
  });
  it("lista só os backups (com o nome guardado), todas as páginas; baixa e apaga pelo nome", async () => {
    const f = fakeDrive(); const d = new GDriveBackupDestination(CFG, f.http);
    expect((await d.list("infinity/")).map((o) => o.key)).toEqual([KEY, "infinity/2026/10/infinity-20261016T060000Z-00000002.ibk"]);
    const out = path.join(dir, "do-drive"); await d.get(KEY, out); expect(readFileSync(out, "utf8")).toBe("baixado do drive");
    await d.delete(KEY); expect(f.calls.some((c) => c.init.method === "PATCH" && c.url.endsWith("/files/arq-1"))).toBe(true);
  });
  // 12/11/2026: o Drive das cópias encheu e o backup falhou de 07 a 10/11 sem o alerta dizer a causa — a cota cheia vira um erro TIPADO,
  // com a frase em linguagem simples (o alerta e a prontidão a mostram); outros 403 (limite de pedidos, permissão) NÃO viram "sem espaço"
  const FULL = /Google Drive das cópias está sem espaço — libere espaço ou amplie o plano/;
  it("cota do Drive cheia (403 storageQuotaExceeded) no início do envio → DestinationFullError com a frase em português", async () => {
    const d = new GDriveBackupDestination(CFG, fakeDrive({ initError: { status: 403, reason: "storageQuotaExceeded", message: "The user's Drive storage quota has been exceeded." } }).http);
    const err = await d.put(NEW_KEY, file, { bytes: body.length, md5 }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(DestinationFullError);
    expect((err as DestinationFullError).code).toBe("destination_full");
    expect(String(err)).toMatch(FULL);
    expect(String(err)).not.toMatch(/NAO-PODE-VAZAR|tok-/);
  });
  it("cota cheia que o Drive só avisa no corpo do envio → o mesmo erro tipado", async () => {
    const d = new GDriveBackupDestination(CFG, fakeDrive({ putError: { status: 403, reason: "storageQuotaExceeded", message: "The user's Drive storage quota has been exceeded." } }).http);
    await expect(d.put(NEW_KEY, file, { bytes: body.length, md5 })).rejects.toBeInstanceOf(DestinationFullError);
  });
  it("403 sem a razão estruturada mas com a mensagem de cota → também é 'sem espaço'", async () => {
    const d = new GDriveBackupDestination(CFG, fakeDrive({ initError: { status: 403, message: "The user's Drive storage quota has been exceeded." } }).http);
    await expect(d.put(NEW_KEY, file, { bytes: body.length, md5 })).rejects.toThrow(FULL);
  });
  it("outros 403/429 (limite de pedidos, permissão) NÃO são tratados como 'sem espaço' — a mensagem genérica continua", async () => {
    for (const e of [{ status: 403, reason: "userRateLimitExceeded", message: "User rate limit exceeded." }, { status: 403, reason: "insufficientFilePermissions", message: "The user does not have sufficient permissions for this file." },
      { status: 429, reason: "rateLimitExceeded", message: "Too many requests" }]) {
      const d = new GDriveBackupDestination(CFG, fakeDrive({ initError: e }).http);
      const err = await d.put(NEW_KEY, file, { bytes: body.length, md5 }).catch((x: Error) => x);
      expect(err, e.reason).not.toBeInstanceOf(DestinationFullError);
      expect(String(err), e.reason).toMatch(new RegExp(`Google Drive respondeu ${e.status}`));
    }
  });
  it("id da pasta com caracteres estranhos (injeção na busca) → recusa na criação", () => {
    expect(() => new GDriveBackupDestination({ ...CFG, folderId: "x' or name contains '" }, fakeDrive().http)).toThrow(/FOLDER_ID/);
  });
});
