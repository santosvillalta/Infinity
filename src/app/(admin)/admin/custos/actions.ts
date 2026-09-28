"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { fromDecimal } from "@/lib/money";
import { setProductCost } from "@/modules/costs/costs.service";
export async function setCostAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await setProductCost(u, { productId: String(fd.get("productId")), unitCostCents: fromDecimal(String(fd.get("cost"))), note: String(fd.get("note") ?? "") || undefined }); });
  revalidatePath("/admin/custos"); redirect(`/admin/custos${r.error ? `?erro=${encodeURIComponent(r.error)}` : "?ok=1"}`);
}
