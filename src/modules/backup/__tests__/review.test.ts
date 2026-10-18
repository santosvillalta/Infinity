/**
 * R-04 — revisão independente de f4502d3 (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §10), escrito ANTES da correção:
 *  - A-2: o arquivo da chave privada nunca dentro de uma árvore git; extensão própria `.chave-backup`;
 *  - M-4: scrypt N ≥ 2^17; senha gerada pela ferramenta; senha própria só com 16+ caracteres;
 *  - M-6: cifra em FLUXO (o pacote nunca fica em claro no disco) — escrever em pedaços dá o mesmo resultado decifrado;
 *  - M-2: a impressão da chave pública (`keyId`) é a mesma do cabeçalho do backup;
 *  - B-2: retenção ignora nomes com data no futuro; B-3: bloco do cabeçalho com tamanho absurdo → recusa antes de alocar.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import * as C from "../crypto";
import * as K from "../key-file";
import { backupObjectKey, planRetention } from "../retention";

const dir = mkdtempSync(path.join(tmpdir(), "infbk-rev-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const api = C as unknown as Record<string, unknown>;
const PASS = "senha-propria-bem-comprida-2026";

describe("A-2 — onde o arquivo da chave privada pode nascer", () => {
  it("dentro de uma árvore git (há `.git` numa pasta acima) → recusa; fora → aceita; a extensão `.chave-backup` é acrescentada", () => {
    const repo = path.join(dir, "projeto"); mkdirSync(path.join(repo, ".git", "x"), { recursive: true }); mkdirSync(path.join(repo, "sub"), { recursive: true });
    expect(K.keyFilePathProblem(path.join(repo, "sub", "minha.chave-backup"))).toMatch(/git|projeto/i);
    expect(K.keyFilePathProblem(path.join(dir, "documentos", "minha.chave-backup"))).toBeNull();
    expect(K.normalizeKeyFilePath(path.join(dir, "chave"))).toBe(path.join(dir, "chave.chave-backup"));
    expect(K.normalizeKeyFilePath(path.join(dir, "chave.chave-backup"))).toBe(path.join(dir, "chave.chave-backup"));
  });
});

describe("M-4 — força do arquivo da chave", () => {
  it("scrypt com N ≥ 2^17; senha própria com menos de 16 caracteres é recusada", () => {
    const k = C.generateBackupKeyPair();
    expect(() => C.protectPrivateKey(k.privateKeyRaw, "so-12-chars!", k.publicKey)).toThrow(/16/);
    const file = JSON.parse(C.protectPrivateKey(k.privateKeyRaw, PASS, k.publicKey)) as { N: number };
    expect(file.N).toBeGreaterThanOrEqual(2 ** 17);
  });
  it("a ferramenta gera uma senha forte (≥ 24 caracteres, alfabeto sem ambiguidade) e diferente a cada vez", () => {
    const gen = api.generatePassphrase as () => string;
    expect(typeof gen).toBe("function");
    const a = gen(), b = gen();
    expect(a.replace(/-/g, "").length).toBeGreaterThanOrEqual(24);
    expect(a).toMatch(/^[A-HJ-NP-Z2-9-]+$/);
    expect(a).not.toBe(b);
  });
});

describe("M-6 — cifra em fluxo", () => {
  it("escrever o pacote em pedaços de tamanhos variados dá o mesmo conteúdo decifrado (e o mesmo formato do .ibk)", async () => {
    const W = api.EncryptWriter as { open(out: string, pub: string, o?: { chunkSize?: number }): Promise<{ write(b: Buffer): Promise<void>; close(): Promise<{ bytes: number; sha256: string; md5: Buffer }> }> };
    expect(W).toBeDefined();
    const k = C.generateBackupKeyPair(); const priv = C.unprotectPrivateKey(C.protectPrivateKey(k.privateKeyRaw, PASS, k.publicKey), PASS).privateKey;
    for (const total of [0, 64, 65, 64 * 3, 1000]) {
      const plain = randomBytes(total); const out = path.join(dir, `s${total}.ibk`);
      const w = await W.open(out, k.publicKey, { chunkSize: 64 });
      for (let off = 0; off < total;) { const n = Math.min(total - off, 1 + Math.floor(Math.random() * 150)); await w.write(plain.subarray(off, off + n)); off += n; }
      const info = await w.close();
      expect(info.bytes).toBe(readFileSync(out).length);
      await C.decryptFile(out, `${out}.out`, priv);
      expect(readFileSync(`${out}.out`).equals(plain), `total ${total}`).toBe(true);
    }
  });
});

describe("M-2 — impressão da chave pública", () => {
  it("publicKeyId(pública) = keyId gravada no cabeçalho do backup", async () => {
    const k = C.generateBackupKeyPair(); const f = path.join(dir, "kid"); writeFileSync(f, "x");
    await C.encryptFile(f, `${f}.ibk`, k.publicKey);
    const raw = readFileSync(`${f}.ibk`); const header = JSON.parse(raw.subarray(11, 11 + raw.readUInt32BE(7)).toString()) as { keyId: string };
    expect((api.publicKeyId as (p: string) => string)(k.publicKey)).toBe(header.keyId);
  });
});

describe("B-3 — cabeçalho com bloco absurdo", () => {
  it("chunk de 2 GiB no cabeçalho → recusa como cabeçalho inválido, sem alocar", async () => {
    const k = C.generateBackupKeyPair(); const priv = C.unprotectPrivateKey(C.protectPrivateKey(k.privateKeyRaw, PASS, k.publicKey), PASS).privateKey;
    const header = Buffer.from(JSON.stringify({ v: 1, alg: "X25519-HKDF-SHA256-AES256GCM-STREAM", epk: randomBytes(32).toString("base64url"), salt: randomBytes(32).toString("base64url"),
      chunk: 2 ** 31, keyId: (api.publicKeyId as (p: string) => string)(k.publicKey) }));
    const len = Buffer.alloc(4); len.writeUInt32BE(header.length);
    const f = path.join(dir, "grande.ibk"); writeFileSync(f, Buffer.concat([Buffer.from("INFBK1\n"), len, header, randomBytes(64)]));
    await expect(C.decryptFile(f, `${f}.out`, priv)).rejects.toThrow(/inválid/i);
  });
});

describe("B-2 — retenção não se deixa envenenar por datas no futuro", () => {
  it("nome com data no futuro não conta como o mais recente nem empurra os reais para fora (e não é apagado)", () => {
    const now = new Date("2026-10-17T12:00:00Z");
    const real = [backupObjectKey(new Date("2026-10-15T06:00:00Z"), "aaaaaaaa"), backupObjectKey(new Date("2026-10-16T06:00:00Z"), "bbbbbbbb")];
    const future = [backupObjectKey(new Date("2027-01-01T06:00:00Z"), "cccccccc"), backupObjectKey(new Date("2027-01-02T06:00:00Z"), "dddddddd")];
    const p = (planRetention as unknown as (o: { key: string }[], pol: object, now: Date) => { keep: string[]; delete: string[] })(
      [...real, ...future].map((key) => ({ key })), { daily: 2, weekly: 0, monthly: 0 }, now);
    expect(p.keep).toEqual([real[1], real[0]]);
    expect(p.delete).toEqual([]);
  });
});
