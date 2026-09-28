"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction, formToObject } from "@/lib/admin-action";
import { createCategory, updateCategory, deleteCategory } from "@/modules/categories/categories.service";
const done = (r: { error?: string }) => { revalidatePath("/admin/categorias"); if (r.error) redirect(`/admin/categorias?erro=${encodeURIComponent(r.error)}`); };
export async function createCategoryAction(fd: FormData) { done(await runAdminAction(async (u) => { await createCategory(u, formToObject(fd)); })); }
export async function updateCategoryAction(fd: FormData) { done(await runAdminAction(async (u) => { await updateCategory(u, String(fd.get("$id")), formToObject(fd, ["isActive"])); })); }
export async function deleteCategoryAction(fd: FormData) { done(await runAdminAction(async (u) => { await deleteCategory(u, String(fd.get("$id"))); })); }
