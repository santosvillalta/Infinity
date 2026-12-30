/**
 * Criptografia do backup fora do PC (R-04; formato em docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §6).
 * - O servidor cifra com a chave PÚBLICA do dono (X25519): consegue gravar backups, mas não consegue abrir nenhum.
 * - Cada backup: par efêmero X25519 + sal novos → chave AES-256 própria (HKDF-SHA256). O arquivo vai em blocos (1 MiB) cifrados com
 *   AES-256-GCM; nonce = contador (11 bytes) ‖ marca de último bloco (1 byte); AAD = cabeçalho inteiro. Bloco adulterado, faltando,
 *   trocado de lugar ou arquivo cortado → recusa (fail-closed), e a saída parcial é apagada.
 * - Revisão (M-6): a cifra também é em FLUXO (`EncryptWriter`) — o pacote nunca precisa ficar em claro no disco.
 * - A chave privada fica num arquivo protegido por senha (scrypt N=2^17 + AES-256-GCM; revisão M-4), guardado pelo dono FORA do
 *   servidor e fora da pasta do projeto (revisão A-2, `key-file.ts`).
 * Só `node:crypto`: nenhuma dependência nova.
 */
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync,
  randomBytes, randomInt, scryptSync, type Hash, type KeyObject } from "node:crypto";
import { open, unlink, type FileHandle } from "node:fs/promises";
import { brand } from "@config/brand-text";

export const BACKUP_MAGIC = Buffer.from("INFBK1\n");
const PUB_PREFIX = "infbk1pub:";
const ALG = "X25519-HKDF-SHA256-AES256GCM-STREAM";
const INFO = Buffer.from("infinity-backup v1");
const TAG = 16;
const DEFAULT_CHUNK = 1 << 20;
/** Revisão (B-3): teto do bloco declarado no cabeçalho — conferido ANTES de alocar memória. */
const MAX_CHUNK = 16 << 20;
const MAX_HEADER = 4096;
/** Prefixo DER PKCS#8 de uma chave privada X25519 (RFC 8410): os 32 bytes da chave vêm em seguida. */
const PKCS8_X25519 = Buffer.from("302e020100300506032b656e04220420", "hex");
const KEYFILE_KIND = "infinity-backup-private-key";
/** Revisão (M-4): N = 2^17 (~128 MiB por tentativa). Arquivos antigos guardam o próprio N e continuam abrindo. */
const SCRYPT = { N: 1 << 17, r: 8, p: 1 } as const;
const SCRYPT_MAXMEM = 512 * 1024 * 1024;
/** Senha própria: mínimo 16 caracteres (a gerada pela ferramenta tem 120 bits). */
export const MIN_OWN_PASSPHRASE = 16;

/** Backup que não passou na conferência de integridade (adulterado, cortado, de outro formato). */
export class BackupIntegrityError extends Error { override name = "BackupIntegrityError"; }
/** Problema de chave: senha errada, arquivo da chave inválido, backup de outra chave. */
export class BackupKeyError extends Error { override name = "BackupKeyError"; }

const b64u = (b: Buffer) => b.toString("base64url");
const fromB64u = (s: string) => Buffer.from(s, "base64url");
const rawPublic = (k: KeyObject) => fromB64u(String(k.export({ format: "jwk" }).x));
const keyId = (pubRaw: Buffer) => createHash("sha256").update(pubRaw).digest("hex").slice(0, 16);

/** Problema da chave pública (texto curto) ou null. Recusa, com aviso próprio, o arquivo da chave PRIVADA colado por engano. */
export function publicKeyProblem(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  if (!s) return "ausente";
  if (s.startsWith("{") || s.includes(KEYFILE_KIND)) return "parece o arquivo da chave PRIVADA — no servidor vai só a chave PÚBLICA (infbk1pub:…)";
  if (!s.startsWith(PUB_PREFIX)) return "formato inválido (esperado infbk1pub:…)";
  const raw = fromB64u(s.slice(PUB_PREFIX.length));
  if (raw.length !== 32 || b64u(raw) !== s.slice(PUB_PREFIX.length)) return "formato inválido (esperado infbk1pub: + 32 bytes em base64url)";
  return null;
}

function publicKeyObject(pub: string): { key: KeyObject; raw: Buffer } {
  const problem = publicKeyProblem(pub);
  if (problem) throw new BackupKeyError(`Chave pública do backup ${problem}.`);
  const raw = fromB64u(pub.trim().slice(PUB_PREFIX.length));
  return { key: createPublicKey({ key: { kty: "OKP", crv: "X25519", x: b64u(raw) }, format: "jwk" }), raw };
}

/** Revisão (M-2): impressão da chave pública (16 hex) — a mesma do cabeçalho dos backups; amarra backup, prova e ambiente. */
export function publicKeyId(pub: string) { return keyId(publicKeyObject(pub).raw); }
/** Impressão da chave pública que corresponde a uma chave privada aberta. */
export function privateKeyId(priv: KeyObject) { return keyId(rawPublic(createPublicKey(priv))); }

const privateFromRaw = (raw: Buffer) => createPrivateKey({ key: Buffer.concat([PKCS8_X25519, raw]), format: "der", type: "pkcs8" });
const publicStringOf = (priv: KeyObject) => `${PUB_PREFIX}${b64u(rawPublic(createPublicKey(priv)))}`;

/** Novo par de chaves do backup: a pública vai para `BACKUP_PUBLIC_KEY`; a privada (32 bytes) só sai protegida por senha. */
export function generateBackupKeyPair(): { publicKey: string; privateKeyRaw: Buffer } {
  const { privateKey } = generateKeyPairSync("x25519");
  return { publicKey: publicStringOf(privateKey), privateKeyRaw: fromB64u(String(privateKey.export({ format: "jwk" }).d)) };
}

/** Revisão (M-4): senha gerada pela ferramenta — 24 caracteres sem ambiguidade (sem 0/O, 1/I), em grupos de 4 (~120 bits). */
export function generatePassphrase() {
  const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const chars = Array.from({ length: 24 }, () => ALPHA[randomInt(ALPHA.length)]);
  return Array.from({ length: 6 }, (_, i) => chars.slice(i * 4, i * 4 + 4).join("")).join("-");
}

const keyFileAad = (pub: string) => Buffer.from(`${KEYFILE_KIND} v1|${pub}`);

/** Arquivo da chave privada (JSON), cifrado com a senha (mínimo 16 caracteres). */
export function protectPrivateKey(privateKeyRaw: Buffer, passphrase: string, publicKey: string): string {
  if (passphrase.length < MIN_OWN_PASSPHRASE) throw new BackupKeyError(`A senha da chave do backup precisa de pelo menos ${MIN_OWN_PASSPHRASE} caracteres (ou use a senha gerada).`);
  if (privateKeyRaw.length !== 32 || publicStringOf(privateFromRaw(privateKeyRaw)) !== publicKey.trim()) throw new BackupKeyError("A chave privada não corresponde à chave pública.");
  const salt = randomBytes(16), iv = randomBytes(12);
  const k = scryptSync(passphrase, salt, 32, { ...SCRYPT, maxmem: SCRYPT_MAXMEM });
  const c = createCipheriv("aes-256-gcm", k, iv); c.setAAD(keyFileAad(publicKey.trim()));
  const ct = Buffer.concat([c.update(privateKeyRaw), c.final()]);
  return JSON.stringify({ v: 1, kind: KEYFILE_KIND, pub: publicKey.trim(), kdf: "scrypt", ...SCRYPT, salt: b64u(salt), iv: b64u(iv), ct: b64u(ct), tag: b64u(c.getAuthTag()) }, null, 2);
}

/** Abre o arquivo da chave privada com a senha. Senha errada ou arquivo danificado → BackupKeyError. */
export function unprotectPrivateKey(file: string, passphrase: string): { privateKey: KeyObject; publicKey: string } {
  let j: Record<string, unknown>;
  try { j = JSON.parse(file) as Record<string, unknown>; } catch { throw new BackupKeyError("Arquivo da chave do backup inválido (não é o arquivo gerado por ops:backup-keygen)."); }
  if (j.kind !== KEYFILE_KIND || j.v !== 1 || j.kdf !== "scrypt") throw new BackupKeyError("Arquivo da chave do backup inválido (não é o arquivo gerado por ops:backup-keygen).");
  const pub = String(j.pub ?? "");
  try {
    const N = Number(j.N), r = Number(j.r), p = Number(j.p);
    if (!(N >= 1 << 14 && N <= 1 << 20 && r >= 1 && r <= 16 && p >= 1 && p <= 4)) throw new Error("parâmetros");
    const k = scryptSync(passphrase, fromB64u(String(j.salt)), 32, { N, r, p, maxmem: SCRYPT_MAXMEM });
    const d = createDecipheriv("aes-256-gcm", k, fromB64u(String(j.iv))); d.setAAD(keyFileAad(pub)); d.setAuthTag(fromB64u(String(j.tag)));
    const raw = Buffer.concat([d.update(fromB64u(String(j.ct))), d.final()]);
    const privateKey = privateFromRaw(raw);
    if (publicStringOf(privateKey) !== pub) throw new Error("par");
    return { privateKey, publicKey: pub };
  } catch {
    throw new BackupKeyError("Senha errada (ou arquivo da chave danificado): a chave do backup não abriu.");
  }
}

function nonce(counter: bigint, last: boolean) {
  const n = Buffer.alloc(12); n.writeBigUInt64BE(counter, 3); n[11] = last ? 1 : 0; return n;
}

/** Lê até `len` bytes (menos só no fim do arquivo). */
async function readUpTo(fh: FileHandle, len: number): Promise<Buffer> {
  const buf = Buffer.alloc(len); let got = 0;
  while (got < len) { const { bytesRead } = await fh.read(buf, got, len - got, null); if (bytesRead === 0) break; got += bytesRead; }
  return got === len ? buf : buf.subarray(0, got);
}

/**
 * Cifra em FLUXO (revisão M-6): o que é escrito vai para o `.ibk` bloco a bloco; o que passa por aqui nunca fica em claro no disco. Um
 * bloco só é cifrado quando já existe o byte seguinte (para saber se é o último); `close()` cifra o resto como o último bloco.
 * 2ª conferência N-5: escrever, fechar e desistir passam por uma FILA — duas escritas ao mesmo tempo (sem `await` entre elas) nunca
 * cifram dois blocos com o mesmo contador (nonce repetido no AES-GCM quebraria a cifra). Depois de um erro, nada mais é escrito.
 */
export class EncryptWriter {
  private pending: Buffer[] = []; private pendingLen = 0; private counter = BigInt(0);
  private readonly sha: Hash = createHash("sha256"); private readonly md5: Hash = createHash("md5"); private bytes = 0;
  private queue: Promise<unknown> = Promise.resolve(); private state: "open" | "closed" | "failed" = "open";
  private constructor(private readonly fout: FileHandle, private readonly outPath: string, private readonly key: Buffer, private readonly header: Buffer, private readonly chunk: number) {}

  static async open(outPath: string, publicKey: string, opts: { chunkSize?: number } = {}) {
    const chunk = opts.chunkSize ?? DEFAULT_CHUNK;
    const recipient = publicKeyObject(publicKey);
    const eph = generateKeyPairSync("x25519");
    const epk = rawPublic(eph.publicKey), salt = randomBytes(32);
    const key = Buffer.from(hkdfSync("sha256", diffieHellman({ privateKey: eph.privateKey, publicKey: recipient.key }), salt, Buffer.concat([INFO, epk, recipient.raw]), 32));
    const header = Buffer.from(JSON.stringify({ v: 1, alg: ALG, epk: b64u(epk), salt: b64u(salt), chunk, keyId: keyId(recipient.raw) }));
    const w = new EncryptWriter(await open(outPath, "w"), outPath, key, header, chunk);
    const len = Buffer.alloc(4); len.writeUInt32BE(header.length);
    await w.out(BACKUP_MAGIC); await w.out(len); await w.out(header);
    return w;
  }
  private async out(b: Buffer) { await this.fout.write(b); this.sha.update(b); this.md5.update(b); this.bytes += b.length; }
  private async seal(plain: Buffer, last: boolean) {
    const c = createCipheriv("aes-256-gcm", this.key, nonce(this.counter, last)); c.setAAD(this.header);
    await this.out(Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]));
    this.counter += BigInt(1);
  }
  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const run = this.queue.then(() => {
      if (this.state !== "open") throw new Error(`a cifra do backup já foi ${this.state === "closed" ? "fechada" : "interrompida por um erro"}`);
      return op();
    });
    this.queue = run.catch(() => { if (this.state === "open") this.state = "failed"; });
    return run;
  }
  write(b: Buffer): Promise<void> {
    if (!b.length) return Promise.resolve();
    const copy = Buffer.from(b);   // quem chama pode reaproveitar o buffer antes da vez dele na fila
    return this.enqueue(async () => {
      this.pending.push(copy); this.pendingLen += copy.length;
      if (this.pendingLen <= this.chunk) return;
      let all = Buffer.concat(this.pending);
      while (all.length > this.chunk) { await this.seal(all.subarray(0, this.chunk), false); all = all.subarray(this.chunk); }
      this.pending = [all]; this.pendingLen = all.length;
    });
  }
  close(): Promise<{ bytes: number; sha256: string; md5: Buffer }> {
    return this.enqueue(async () => {
      await this.seal(Buffer.concat(this.pending), true); this.pending = []; this.pendingLen = 0;
      await this.fout.close();
      this.state = "closed";
      return { bytes: this.bytes, sha256: this.sha.digest("hex"), md5: this.md5.digest() };
    });
  }
  /** Desiste: espera o que está na fila, fecha e apaga o arquivo parcial. */
  async abort() {
    await this.queue.catch(() => undefined);
    this.state = "closed";
    await this.fout.close().catch(() => undefined); await unlink(this.outPath).catch(() => undefined);
  }
}

/** Cifra `inPath` em `outPath` para a chave pública do dono. Devolve tamanho, SHA-256 e MD5 do arquivo cifrado (o que vai para fora). */
export async function encryptFile(inPath: string, outPath: string, publicKey: string, opts: { chunkSize?: number } = {}):
    Promise<{ bytes: number; sha256: string; md5: Buffer }> {
  const w = await EncryptWriter.open(outPath, publicKey, opts);
  const fin = await open(inPath, "r");
  try {
    for (;;) { const b = await readUpTo(fin, 1 << 20); if (!b.length) break; await w.write(b); }
    return await w.close();
  } catch (e) { await w.abort(); throw e; }
  finally { await fin.close(); }
}

/** Decifra um `.ibk` com a chave privada do dono. Qualquer falha de integridade → BackupIntegrityError, e `outPath` é apagado. */
export async function decryptFile(inPath: string, outPath: string, privateKey: KeyObject): Promise<void> {
  const fin = await open(inPath, "r"); const fout = await open(outPath, "w");
  try {
    const magic = await readUpTo(fin, BACKUP_MAGIC.length);
    if (!magic.equals(BACKUP_MAGIC)) throw new BackupIntegrityError(`Este arquivo não é um backup ${brand.of} (formato desconhecido).`);
    const lenBuf = await readUpTo(fin, 4);
    const hlen = lenBuf.length === 4 ? lenBuf.readUInt32BE(0) : -1;
    if (hlen <= 0 || hlen > MAX_HEADER) throw new BackupIntegrityError("Cabeçalho inválido: backup adulterado ou cortado — nada foi restaurado.");
    const header = await readUpTo(fin, hlen);
    let h: { v?: number; alg?: string; epk?: string; salt?: string; chunk?: number; keyId?: string };
    try { h = JSON.parse(header.toString("utf8")); } catch { throw new BackupIntegrityError("Cabeçalho inválido: backup adulterado ou cortado — nada foi restaurado."); }
    if (header.length !== hlen || h.v !== 1 || h.alg !== ALG || typeof h.epk !== "string" || typeof h.salt !== "string" || !Number.isInteger(h.chunk)
        || (h.chunk ?? 0) <= 0 || (h.chunk ?? 0) > MAX_CHUNK)
      throw new BackupIntegrityError("Cabeçalho inválido: backup adulterado ou cortado — nada foi restaurado.");
    const myPub = rawPublic(createPublicKey(privateKey));
    if (h.keyId !== keyId(myPub)) throw new BackupKeyError("Este backup foi cifrado para OUTRA chave (ou o cabeçalho foi adulterado): a chave privada informada não abre.");
    const epk = fromB64u(h.epk);
    if (epk.length !== 32) throw new BackupIntegrityError("Cabeçalho inválido: backup adulterado ou cortado — nada foi restaurado.");
    const ephPub = createPublicKey({ key: { kty: "OKP", crv: "X25519", x: b64u(epk) }, format: "jwk" });
    const key = Buffer.from(hkdfSync("sha256", diffieHellman({ privateKey, publicKey: ephPub }), fromB64u(h.salt), Buffer.concat([INFO, epk, myPub]), 32));
    const rec = h.chunk! + TAG;
    let counter = BigInt(0); let cur = await readUpTo(fin, rec);
    for (;;) {
      if (cur.length < TAG) throw new BackupIntegrityError("Backup cortado ou incompleto (faltam blocos no fim) — nada foi restaurado.");
      const next = cur.length === rec ? await readUpTo(fin, rec) : Buffer.alloc(0);
      const last = next.length === 0;
      let plain: Buffer;
      try {
        const d = createDecipheriv("aes-256-gcm", key, nonce(counter, last)); d.setAAD(header); d.setAuthTag(cur.subarray(cur.length - TAG));
        plain = Buffer.concat([d.update(cur.subarray(0, cur.length - TAG)), d.final()]);
      } catch {
        throw new BackupIntegrityError(`Backup adulterado ou cortado: a conferência de integridade do bloco ${counter + BigInt(1)} falhou — nada foi restaurado.`);
      }
      await fout.write(plain);
      counter += BigInt(1);
      if (last) break;
      cur = next;
    }
  } catch (e) {
    await fout.close().catch(() => undefined); await unlink(outPath).catch(() => undefined);
    throw e;
  } finally { await fin.close(); }
  await fout.close();
}
