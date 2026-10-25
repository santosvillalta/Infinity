import { mkdir, open, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PrivateFileStorage } from "@/modules/storage/ports/private-file-storage";
import { env } from "@config/env";
import { uploadRoot } from "./local-storage";

/** Raiz privada: `PRIVATE_UPLOAD_DIR` ou `./storage/private`. NUNCA dentro da raiz pública (`/uploads`). */
export function privateRoot() {
  const root = path.resolve(env.PRIVATE_UPLOAD_DIR || path.join(process.cwd(), "storage", "private"));
  const pub = uploadRoot();
  if (root === pub || root.startsWith(pub + path.sep)) throw new Error("PRIVATE_UPLOAD_DIR não pode ficar dentro do diretório público de uploads.");
  return root;
}

/** Só aceita chaves no formato gerado pelo servidor — sem `..`, sem barra inicial, sem caractere estranho. */
const SAFE_KEY = /^[a-z0-9_-]+(\/[a-z0-9_-]+)*\.(jpg|png|webp|mp4|webm|pdf|xml)$/;   // pdf/xml: documentos do pedido (24B.2)

/** Disco local persistente (instância única — mesmo volume de `/data`). Várias instâncias: adapter de objeto privado. */
export class LocalPrivateFileStorage implements PrivateFileStorage {
  id = "local-private" as const;
  constructor(private readonly root = privateRoot()) {}
  private resolve(key: string) {
    if (!SAFE_KEY.test(key)) throw new Error("Chave de arquivo inválida.");
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Chave de arquivo inválida.");
    return full;
  }
  async put(key: string, body: Buffer) {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body, { flag: "wx" }); // nunca sobrescreve
  }
  async get(key: string) { try { return await readFile(this.resolve(key)); } catch { return null; } }
  async delete(key: string) { await unlink(this.resolve(key)).catch(() => undefined); }
  async size(key: string) { try { const s = await stat(this.resolve(key)); return s.isFile() ? s.size : null; } catch { return null; } }
  async readRange(key: string, start: number, end: number) {
    const fh = await open(this.resolve(key), "r");
    try {
      const buf = Buffer.alloc(end - start + 1);
      const { bytesRead } = await fh.read(buf, 0, buf.length, start);
      return buf.subarray(0, bytesRead);
    } finally { await fh.close(); }
  }
  async remove(key: string) {
    try { await unlink(this.resolve(key)); return "deleted" as const; }
    catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return "absent" as const; throw e; }
  }
}
