"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { ValidationError } from "@/lib/errors";
import { requirePermission } from "@/modules/auth/rbac";
import { revalidateStore } from "@/lib/store-revalidate";
import { CSV_LIMITS } from "@/lib/csv";
import { previewMercadoLivreSales, applyMercadoLivreSales, rollbackImport, parseSalesCsv, linkSalesCode } from "@/modules/imports/imports.service";
import { parseMlReport } from "@/modules/imports/ml-report";

/** Passo 1: lê o arquivo e gera a PRÉVIA. Nada é gravado no domínio aqui. */
export async function previewAction(fd: FormData) {
  let importId = "";
  const r = await runAdminAction(async (u) => {
    requirePermission(u, "integrations.write");                        // r263 M-1: antes de abrir o arquivo
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new ValidationError("Selecione o relatório de vendas (Excel) ou um arquivo CSV.", "file");
    // R-144 (2): o Next recusa corpo acima de 1 MB antes desta action (limite padrão das server actions) — a mensagem diz o limite real
    if (file.size > CSV_LIMITS.maxBytes) throw new ValidationError("Arquivo acima de 1 MB.", "file");
    // R-229: o relatório do Mercado Livre entra direto; o arquivo não é guardado
    const { rows, excluded } = /\.xlsx$/i.test(file.name) ? parseMlReport(Buffer.from(await file.arrayBuffer())) : { rows: parseSalesCsv(await file.text()), excluded: [] };
    importId = (await previewMercadoLivreSales(u, file.name, rows, { excluded })).importId;
  });
  revalidatePath("/admin/importacao");
  if (r.error) redirect(`/admin/importacao?erro=${encodeURIComponent(r.error)}`);
  redirect(`/admin/importacao/${importId}`);
}

/** "Confirmar" da prévia: liga o identificador ao produto e à opção de venda (só o cadastro do identificador). */
export async function linkAction(fd: FormData) {
  const id = String(fd.get("importId"));
  const r = await runAdminAction(async (u) => { await linkSalesCode(u, id, { code: String(fd.get("code") ?? ""), productId: String(fd.get("productId") ?? ""), offerId: String(fd.get("offerId") ?? "") || null }); });
  revalidatePath(`/admin/importacao/${id}`);
  redirect(`/admin/importacao/${id}${r.error ? `?erro=${encodeURIComponent(r.error)}` : "?ok=1"}#codigos`);
}

/** Passo 2: confirmação explícita do administrador. */
export async function applyAction(fd: FormData) {
  const id = String(fd.get("importId"));
  const seen = String(fd.get("seen") ?? "");
  const oldCost = fd.get("custoAntigo") === "hoje" ? "today" as const : "none" as const;
  const r = await runAdminAction(async (u) => { await applyMercadoLivreSales(u, id, { seen: seen || undefined, oldCost }); });
  revalidatePath(`/admin/importacao/${id}`);
  if (!r.error) revalidateStore();                     // Arq. 29 (M-3 do #159): renova a loja SÓ se deu certo (a importação em si não movimenta estoque)
  redirect(`/admin/importacao/${id}${r.error ? `?erro=${encodeURIComponent(r.error)}` : "?ok=1"}`);
}

export async function rollbackAction(fd: FormData) {
  const id = String(fd.get("importId"));
  const r = await runAdminAction(async (u) => { await rollbackImport(u, id); });
  revalidatePath(`/admin/importacao/${id}`);
  if (!r.error) revalidateStore();                     // desfazer devolve o estoque: idem
  redirect(`/admin/importacao/${id}${r.error ? `?erro=${encodeURIComponent(r.error)}` : "?ok=1"}`);
}
