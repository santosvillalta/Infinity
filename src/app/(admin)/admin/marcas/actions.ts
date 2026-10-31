"use server";
import { revalidatePath } from "next/cache";
import { revalidateStore } from "@/lib/store-revalidate";
import { redirect } from "next/navigation";
import { runAdminAction, formToObject } from "@/lib/admin-action";
import { createBrand, updateBrand, deleteBrand } from "@/modules/brands/brands.service";
// marca aparece no cartão e na página do produto: a loja se renova só quando salvou (B-3 da revisão do #166)
const done = (r: { error?: string }) => { revalidatePath("/admin/marcas"); if (!r.error) revalidateStore(); if (r.error) redirect(`/admin/marcas?erro=${encodeURIComponent(r.error)}`); };
export async function createBrandAction(fd: FormData) { done(await runAdminAction(async (u) => { await createBrand(u, formToObject(fd)); })); }
export async function updateBrandAction(fd: FormData) { done(await runAdminAction(async (u) => { await updateBrand(u, String(fd.get("$id")), formToObject(fd, ["isActive", "needsReview"])); })); }
export async function deleteBrandAction(fd: FormData) { done(await runAdminAction(async (u) => { await deleteBrand(u, String(fd.get("$id"))); })); }
