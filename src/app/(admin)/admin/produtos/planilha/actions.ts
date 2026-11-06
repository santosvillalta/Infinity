"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { ValidationError } from "@/lib/errors";
import { CSV_LIMITS } from "@/lib/csv";
import { requireStepUp } from "@/modules/auth/step-up";
import { revalidateStore } from "@/lib/store-revalidate";
import { applyCatalogImport, previewCatalogImport, rollbackCatalogImport } from "@/modules/imports/catalog-import.service";

const back = (id: string, r: { error?: string }, ok: string) => {
  revalidatePath("/admin/produtos"); revalidatePath(`/admin/produtos/planilha/${id}`);
  if (!r.error) revalidateStore();                     // aplicar/desfazer muda preço, custo e estoque em massa (Arq. 29, M-3 do #159): a loja é renovada SÓ se deu certo
  redirect(`/admin/produtos/planilha/${id}${r.error ? `?erro=${encodeURIComponent(r.error)}` : `?ok=${ok}`}`);
};

/** Envia a planilha e gera a PRÉVIA. Nada muda na loja aqui (docs/03-funcionalidades/IMPORTAR_PRODUTOS_PLANILHA.md §4). */
export async function previewCatalogAction(fd: FormData) {
  let importId = "";
  const r = await runAdminAction(async (u) => {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new ValidationError("Selecione a planilha (arquivo .csv).", "file");
    // o Next recusa corpo acima de 1 MB antes desta action (limite padrão das server actions): a mensagem diz o limite real
    if (file.size > CSV_LIMITS.maxBytes) throw new ValidationError("Arquivo acima de 1 MB. Divida a planilha em partes menores.", "file");
    importId = (await previewCatalogImport(u, file.name, new Uint8Array(await file.arrayBuffer()))).importId;
  });
  revalidatePath("/admin/produtos/planilha");
  if (r.error) redirect(`/admin/produtos/planilha?erro=${encodeURIComponent(r.error)}`);
  redirect(`/admin/produtos/planilha/${importId}`);
}

/** Aplica a prévia: código do celular (D8) e, se houver mudança grande, a caixa "Conferi". */
export async function applyCatalogAction(fd: FormData) {
  const id = String(fd.get("importId") ?? "");
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "catalog_import.apply");               // preço e custo em massa: código do celular
    await applyCatalogImport(u, id, { confirmBig: fd.get("confirmBig") === "on" });
  });
  back(id, r, "aplicada");
}

/** Desfaz uma planilha aplicada (compensa; o que mudou depois fica como está). */
export async function rollbackCatalogAction(fd: FormData) {
  const id = String(fd.get("importId") ?? "");
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "catalog_import.rollback");
    await rollbackCatalogImport(u, id);
  });
  back(id, r, "desfeita");
}
