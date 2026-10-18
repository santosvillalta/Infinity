/**
 * Pacote do backup (R-04; formato em docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §6): `INFAR1\n` + entradas
 * `[tipo uint8][tamanho do nome uint16][nome UTF-8][tamanho uint64][bytes]` + tipo 0 = fim. Simples de propósito: dá para ler sem
 * este código. O pacote vai CIFRADO para fora (`crypto.ts`); aqui só se agrupa e confere.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, stat } from "node:fs/promises";
import path from "node:path";

export const ENTRY = { END: 0, MANIFEST: 1, DB: 2, FILE: 3 } as const;
export type EntryType = (typeof ENTRY)[keyof typeof ENTRY];
const AR_MAGIC = Buffer.from("INFAR1\n");
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

/** Nome relativo seguro: segmentos simples separados por "/", sem `.`/`..`, sem caminho absoluto. */
export function safeEntryName(name: string) {
  return name.length > 0 && name.length <= 512 && name.split("/").every((s) => SEGMENT.test(s));
}

/** Para onde o pacote vai: um arquivo, ou a cifra em fluxo (revisão M-6: o pacote nunca fica em claro no disco). */
export type ArchiveSink = { write(b: Buffer): Promise<unknown>; close(): Promise<unknown> };

export class ArchiveWriter {
  private constructor(private readonly sink: ArchiveSink) {}
  static async open(outPath: string) {
    const fh = await open(outPath, "w");
    return ArchiveWriter.toSink({ write: (b) => fh.write(b), close: () => fh.close() });
  }
  static async toSink(sink: ArchiveSink) { await sink.write(AR_MAGIC); return new ArchiveWriter(sink); }
  private async header(type: EntryType, name: string, size: number) {
    if (!safeEntryName(name)) throw new Error(`Nome de entrada inválido no pacote: ${JSON.stringify(name.slice(0, 80))}`);
    const n = Buffer.from(name, "utf8"); const h = Buffer.alloc(1 + 2 + n.length + 8);
    h.writeUInt8(type, 0); h.writeUInt16BE(n.length, 1); n.copy(h, 3); h.writeBigUInt64BE(BigInt(size), 3 + n.length);
    await this.sink.write(h);
  }
  async addBuffer(type: EntryType, name: string, body: Buffer) {
    await this.header(type, name, body.length); await this.sink.write(body);
    return { size: body.length, sha256: createHash("sha256").update(body).digest("hex") };
  }
  /** Copia o arquivo em pedaços (sem carregar tudo na memória). Se o tamanho mudar durante a cópia → erro (o backup falha). */
  async addFile(type: EntryType, name: string, srcPath: string) {
    const { size } = await stat(srcPath);
    await this.header(type, name, size);
    const sha = createHash("sha256"); let copied = 0;
    for await (const piece of createReadStream(srcPath, { highWaterMark: 1 << 20 })) {
      const b = piece as Buffer; copied += b.length;
      if (copied > size) break;
      sha.update(b); await this.sink.write(b);
    }
    if (copied !== size) throw new Error("um arquivo mudou de tamanho durante o backup");
    return { size, sha256: sha.digest("hex") };
  }
  async close() { await this.sink.write(Buffer.from([ENTRY.END])); await this.sink.close(); }
}

export type ArchiveEntry = {
  type: EntryType; name: string; size: number;
  /** Lê a entrada inteira (para entradas pequenas: manifesto). */
  read(): Promise<Buffer>;
  /** Copia a entrada para um arquivo (cria as pastas), devolvendo o SHA-256 do que foi gravado. */
  copyTo(dest: string): Promise<{ sha256: string }>;
};

/** Percorre o pacote. Cortado (sem a marca de fim, entrada maior que o arquivo) ou de outro formato → erro. */
export async function readArchive(file: string, onEntry: (e: ArchiveEntry, read: () => Promise<Buffer>) => Promise<void>) {
  const fh = await open(file, "r");
  try {
    const { size: total } = await fh.stat();
    const at = async (pos: number, len: number) => {
      if (pos + len > total) throw new Error("Pacote cortado ou incompleto — nada foi restaurado.");
      const b = Buffer.alloc(len); await fh.read(b, 0, len, pos); return b;
    };
    if (!(await at(0, AR_MAGIC.length)).equals(AR_MAGIC)) throw new Error("Pacote em formato desconhecido.");
    let pos = AR_MAGIC.length;
    for (;;) {
      const type = (await at(pos, 1)).readUInt8(0) as EntryType; pos += 1;
      if (type === ENTRY.END) { if (pos !== total) throw new Error("Pacote com dados depois do fim — recusado."); return; }
      if (![ENTRY.MANIFEST, ENTRY.DB, ENTRY.FILE].includes(type as 1 | 2 | 3)) throw new Error("Pacote com entrada de tipo desconhecido — recusado.");
      const nlen = (await at(pos, 2)).readUInt16BE(0); pos += 2;
      const name = (await at(pos, nlen)).toString("utf8"); pos += nlen;
      if (!safeEntryName(name)) throw new Error("Pacote com nome de entrada inválido — recusado.");
      const size = Number((await at(pos, 8)).readBigUInt64BE(0)); pos += 8;
      if (pos + size > total) throw new Error("Pacote cortado ou incompleto — nada foi restaurado.");
      const start = pos;
      const read = () => at(start, size);
      const copyTo = async (dest: string) => {
        await mkdir(path.dirname(dest), { recursive: true });
        const out = await open(dest, "wx"); const sha = createHash("sha256");
        try {
          for (let off = 0; off < size; off += 1 << 20) { const b = await at(start + off, Math.min(1 << 20, size - off)); sha.update(b); await out.write(b); }
        } finally { await out.close(); }
        return { sha256: sha.digest("hex") };
      };
      await onEntry({ type, name, size, read, copyTo }, read);
      pos += size;
    }
  } finally { await fh.close(); }
}
