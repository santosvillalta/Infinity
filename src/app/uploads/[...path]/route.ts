import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { uploadRoot } from "@/integrations/storage/local/local-storage";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

/**
 * Serve as imagens do armazenamento local (Etapa 22). Só extensões de imagem permitidas,
 * sem path traversal e sem listar diretórios. Com S3/R2 configurado esta rota não é usada.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const parts = (await params).path ?? [];
  if (parts.some((p) => p === ".." || p.includes("\0") || p.startsWith("."))) return new Response("Not found", { status: 404 });
  const root = uploadRoot();
  const full = path.resolve(root, ...parts);
  if (!full.startsWith(root + path.sep)) return new Response("Not found", { status: 404 });
  const type = TYPES[path.extname(full).toLowerCase()];
  if (!type) return new Response("Not found", { status: 404 });
  try {
    const s = await stat(full);
    if (!s.isFile()) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(await readFile(full)), { headers: { "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
  } catch { return new Response("Not found", { status: 404 }); }
}
