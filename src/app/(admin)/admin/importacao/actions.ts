"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { ValidationError } from "@/lib/errors";
import { previewMercadoLivreSales, applyMercadoLivreSales, rollbackImport, parseSalesCsv } from "@/modules/imports/imports.service";

/** Passo 1: lê o arquivo e gera a PRÉVIA. Nada é gravado no domínio aqui. */
export async function previewAction(fd: FormData) {
  let importId = "";
  const r = await runAdminAction(async (u) => {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new ValidationError("Selecione um arquivo CSV.", "file");
    if (file.size > 5 * 1024 * 1024) throw new ValidationError("Arquivo acima de 5 MB.", "file");
    const rows = parseSalesCsv(await file.text());
    importId = (await previewMercadoLivreSales(u, file.name, rows)).importId;
  });
  revalidatePath("/admin/importacao");
  if (r.error) redirect(`/admin/importacao?erro=${encodeURIComponent(r.error)}`);
  redirect(`/admin/importacao/${importId}`);
}

/** Passo 2: confirmação explícita do administrador. */
export async function applyAction(fd: FormData) {
  const id = String(fd.get("importId"));
  const r = await runAdminAction(async (u) => { await applyMercadoLivreSales(u, id); });
  revalidatePath(`/admin/importacao/${id}`);
  redirect(`/admin/importacao/${id}${r.error ? `?erro=${encodeURIComponent(r.error)}` : "?ok=1"}`);
}

export async function rollbackAction(fd: FormData) {
  const id = String(fd.get("importId"));
  const r = await runAdminAction(async (u) => { await rollbackImport(u, id); });
  revalidatePath(`/admin/importacao/${id}`);
  redirect(`/admin/importacao/${id}${r.error ? `?erro=${encodeURIComponent(r.error)}` : "?ok=1"}`);
}
