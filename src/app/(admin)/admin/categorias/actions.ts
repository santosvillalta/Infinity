"use server";
import { requireStepUp } from "@/modules/auth/step-up";
import { revalidatePath } from "next/cache";
import { revalidateStore } from "@/lib/store-revalidate";
import { redirect } from "next/navigation";
import { runAdminAction, formToObject } from "@/lib/admin-action";
import { createCategory, updateCategory, deleteCategory } from "@/modules/categories/categories.service";
// categoria aparece no menu, nas páginas de categoria e nos cartões: a loja se renova só quando salvou (B-3 da revisão do #166)
const done = (r: { error?: string }) => { revalidatePath("/admin/categorias"); if (!r.error) revalidateStore(); if (r.error) redirect(`/admin/categorias?erro=${encodeURIComponent(r.error)}`); };
export async function createCategoryAction(fd: FormData) { done(await runAdminAction(async (u) => { await createCategory(u, formToObject(fd)); })); }
// 2ª revisão do #69 (N-3): a categoria decide que promoção vale para os produtos dela
export async function updateCategoryAction(fd: FormData) {
  done(await runAdminAction(async (u) => { await requireStepUp(u, fd, "category.change"); const { stepUpCode: _c, ...data } = formToObject(fd, ["isActive"]); void _c; await updateCategory(u, String(fd.get("$id")), data); }));
}
export async function deleteCategoryAction(fd: FormData) { done(await runAdminAction(async (u) => { await deleteCategory(u, String(fd.get("$id"))); })); }
