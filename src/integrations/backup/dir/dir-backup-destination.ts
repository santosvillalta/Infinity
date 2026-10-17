import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readdir, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { NO_VERSIONS, type BackupDestination, type BackupObject } from "@/modules/backup/ports/backup-destination";
import { parseBackupKey } from "@/modules/backup/retention";

const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const md5Of = async (f: string) => { const h = createHash("md5"); for await (const b of createReadStream(f)) h.update(b as Buffer); return h.digest(); };

/**
 * Destino `dir` (R-04): uma pasta (disco montado). Para TESTE e para cópia extra — em produção NÃO conta como "fora do servidor"
 * (a prontidão bloqueia). Grava em `<arquivo>.parcial`, confere o MD5 da cópia e só então renomeia.
 */
export class DirBackupDestination implements BackupDestination {
  id = "dir" as const;
  constructor(private readonly root: string) {}
  private resolve(key: string) {
    if (!key.split("/").every((s) => SEGMENT.test(s))) throw new Error("Nome de objeto inválido.");
    const full = path.resolve(this.root, ...key.split("/"));
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error("Nome de objeto inválido.");
    return full;
  }
  async put(key: string, filePath: string, info: { bytes: number; md5: Buffer }) {
    const dest = this.resolve(key); const part = `${dest}.parcial`;
    await mkdir(path.dirname(dest), { recursive: true });
    if (await stat(dest).then(() => true, () => false)) throw new Error("já existe um backup com esse nome no destino — nada foi sobrescrito");   // revisão A-1
    await copyFile(filePath, part);
    const st = await stat(part);
    if (st.size !== info.bytes || !(await md5Of(part)).equals(info.md5)) { await unlink(part).catch(() => undefined); throw new Error("a cópia gravada no destino não confere (MD5/tamanho)"); }
    await rename(part, dest);
  }
  async list(prefix: string): Promise<BackupObject[]> {
    const out: BackupObject[] = [];
    const walk = async (dir: string, rel: string) => {
      let names: string[]; try { names = await readdir(dir); } catch { return; }
      for (const n of names.sort()) {
        const full = path.join(dir, n); const key = rel ? `${rel}/${n}` : n; const st = await stat(full);
        if (st.isDirectory()) await walk(full, key);
        else if (key.endsWith(".ibk") && key.startsWith(prefix)) out.push({ key, bytes: st.size, createdAt: parseBackupKey(key) ?? st.mtime, writtenAt: st.mtime });
      }
    };
    await walk(path.resolve(this.root), "");
    return out;
  }
  async get(key: string, outPath: string, opts: { versionId?: string } = {}) {
    if (opts.versionId) throw new Error(NO_VERSIONS("A pasta de destino"));
    await copyFile(this.resolve(key), outPath);
  }
  async delete(key: string) { await unlink(this.resolve(key)); }
}
