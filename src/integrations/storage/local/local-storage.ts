import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FileStorage } from "@/modules/storage/ports/file-storage";
import { env } from "@config/env";

/**
 * Diretório das imagens locais. NÃO fica em `public/`: o Next em produção só serve arquivos de `public`
 * que existiam no build, e em container esse diretório é efêmero (Etapa 22). As imagens são servidas pela
 * rota `app/uploads/[...path]` a partir deste diretório — que deve ser um volume persistente.
 */
export function uploadRoot() { return path.resolve(env.UPLOAD_DIR ?? path.join(process.cwd(), "storage", "uploads")); }

/** Disco local persistente (instância única). Com várias instâncias ou disco efêmero, use S3/R2. */
export class LocalFileStorage implements FileStorage {
  id = "local" as const;
  constructor(private readonly root = uploadRoot(), private readonly baseUrl = "/uploads") {}
  async put(key: string, body: Buffer) {
    const safe = key.replace(/\.\.+/g, "").replace(/^\/+/, "");
    const full = path.join(this.root, safe);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
    return { url: `${this.baseUrl}/${safe}`, key: safe };
  }
  async delete(key: string) { await unlink(path.join(this.root, key)).catch(() => undefined); }
}
