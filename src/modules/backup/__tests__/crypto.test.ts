/**
 * R-04 — criptografia do backup (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §6), escrito ANTES do código: o servidor cifra com a
 * chave PÚBLICA; só a privada (num arquivo protegido por senha) abre. Qualquer bloco adulterado, cortado, trocado de lugar,
 * cabeçalho mexido ou chave errada → recusa.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { decryptFile, encryptFile, generateBackupKeyPair, protectPrivateKey, publicKeyProblem, unprotectPrivateKey } from "../crypto";

const dir = mkdtempSync(path.join(tmpdir(), "infbk-crypto-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const CHUNK = 64;   // blocos pequenos: cobre os limites sem arquivos grandes
const PASS = "senha-de-teste-bem-comprida";
const kp = generateBackupKeyPair();
// uma vez só: com scrypt N=2^17 (revisão M-4) cada abertura do arquivo da chave leva ~0,5 s
let privOnce: ReturnType<typeof unprotectPrivateKey>["privateKey"] | undefined;
const priv = () => (privOnce ??= unprotectPrivateKey(protectPrivateKey(kp.privateKeyRaw, PASS, kp.publicKey), PASS).privateKey);
let n = 0;
async function roundtrip(plain: Buffer) {
  const i = path.join(dir, `p${++n}`), o = `${i}.ibk`, back = `${i}.out`; writeFileSync(i, plain);
  const info = await encryptFile(i, o, kp.publicKey, { chunkSize: CHUNK });
  await decryptFile(o, back, priv());
  return { info, enc: readFileSync(o), back: readFileSync(back), o };
}
async function decryptBytes(enc: Buffer, key = priv()) { const f = path.join(dir, `x${++n}`); writeFileSync(f, enc); await decryptFile(f, `${f}.out`, key); return readFileSync(`${f}.out`); }

describe("ida e volta", () => {
  for (const size of [0, 1, CHUNK - 1, CHUNK, CHUNK + 1, 3 * CHUNK + 5]) {
    it(`${size} bytes`, async () => {
      const plain = randomBytes(size);
      const r = await roundtrip(plain);
      expect(r.back.equals(plain)).toBe(true);
      expect(r.enc.subarray(0, 7).toString()).toBe("INFBK1\n");
      expect(r.info.bytes).toBe(r.enc.length);
      expect(r.info.sha256).toMatch(/^[0-9a-f]{64}$/);
    });
  }
  it("cada backup usa chave nova: o mesmo conteúdo cifra diferente", async () => {
    const plain = randomBytes(100);
    expect((await roundtrip(plain)).enc.equals((await roundtrip(plain)).enc)).toBe(false);
  });
});

describe("recusa (fail-closed)", () => {
  const plain = randomBytes(3 * CHUNK + 5);
  it("byte trocado em qualquer bloco, no cabeçalho ou na tag", async () => {
    const { enc } = await roundtrip(plain);
    const headerEnd = 11 + enc.readUInt32BE(7);
    for (const pos of [9, headerEnd - 2, headerEnd + 3, enc.length - 3]) {
      const bad = Buffer.from(enc); bad[pos] ^= 0x01;
      await expect(decryptBytes(bad), `pos ${pos}`).rejects.toThrow(/adulterad|íntegr|inválid/i);
    }
  });
  it("cortado no fim (falta o último bloco) ou no meio de um bloco", async () => {
    const { enc } = await roundtrip(plain);
    const headerEnd = 11 + enc.readUInt32BE(7);
    await expect(decryptBytes(enc.subarray(0, enc.length - (5 + 16)))).rejects.toThrow(/cortad|incomplet|adulterad/i);
    await expect(decryptBytes(enc.subarray(0, headerEnd + CHUNK + 16))).rejects.toThrow(/cortad|incomplet|adulterad/i);
    await expect(decryptBytes(enc.subarray(0, enc.length - 7))).rejects.toThrow(/cortad|incomplet|adulterad/i);
  });
  it("blocos trocados de lugar", async () => {
    const { enc } = await roundtrip(plain);
    const h = 11 + enc.readUInt32BE(7), b = CHUNK + 16;
    const swapped = Buffer.concat([enc.subarray(0, h), enc.subarray(h + b, h + 2 * b), enc.subarray(h, h + b), enc.subarray(h + 2 * b)]);
    await expect(decryptBytes(swapped)).rejects.toThrow(/adulterad|íntegr/i);
  });
  it("chave privada de OUTRO par não abre", async () => {
    const { enc } = await roundtrip(plain);
    const other = generateBackupKeyPair();
    const otherPriv = unprotectPrivateKey(protectPrivateKey(other.privateKeyRaw, PASS, other.publicKey), PASS).privateKey;
    await expect(decryptBytes(enc, otherPriv)).rejects.toThrow(/chave|adulterad|íntegr/i);
  });
  it("arquivo que não é backup", async () => {
    await expect(decryptBytes(Buffer.from("não sou um backup"))).rejects.toThrow(/não é um backup|formato/i);
  });
});

describe("chaves", () => {
  it("arquivo da chave privada: senha errada recusa; a certa devolve a mesma pública", () => {
    const file = protectPrivateKey(kp.privateKeyRaw, PASS, kp.publicKey);
    expect(file).not.toContain(kp.privateKeyRaw.toString("base64"));
    expect(file).not.toContain(kp.privateKeyRaw.toString("base64url"));
    expect(() => unprotectPrivateKey(file, "outra-senha-qualquer")).toThrow(/senha/i);
    expect(unprotectPrivateKey(file, PASS).publicKey).toBe(kp.publicKey);
  });
  it("senha curta demais é recusada ao proteger (mínimo 16 — revisão M-4)", () => {
    expect(() => protectPrivateKey(kp.privateKeyRaw, "curta", kp.publicKey)).toThrow(/16/);
  });
  it("publicKeyProblem: aceita a pública; recusa vazia, curta, lixo e o arquivo da privada colado por engano", () => {
    expect(publicKeyProblem(kp.publicKey)).toBeNull();
    for (const k of [undefined, "", "infbk1pub:curta", "nao-e-chave", protectPrivateKey(kp.privateKeyRaw, PASS, kp.publicKey)]) expect(publicKeyProblem(k), String(k).slice(0, 20)).not.toBeNull();
  });
});
