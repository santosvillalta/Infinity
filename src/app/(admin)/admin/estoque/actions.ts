"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction, formToObject } from "@/lib/admin-action";
import { revalidateStore } from "@/lib/store-revalidate";
import { recordMovement, recordInventoryCount, reverseMovement } from "@/modules/inventory/inventory.service";
// a loja também se renova, SÓ se o lançamento deu certo: o estoque muda o "Disponível" dos cartões (Arquiteto 13; M-3 da revisão do #159)
const done = (productId: string, r: { error?: string }) => { revalidatePath(`/admin/estoque/${productId}`); revalidatePath("/admin/estoque"); if (!r.error) revalidateStore(); if (r.error) redirect(`/admin/estoque/${productId}?erro=${encodeURIComponent(r.error)}`); };
export async function movementAction(fd: FormData) { const id = String(fd.get("productId")); done(id, await runAdminAction(async (u) => { await recordMovement(u, formToObject(fd)); })); }
export async function countAction(fd: FormData) { const id = String(fd.get("productId")); done(id, await runAdminAction(async (u) => { await recordInventoryCount(u, { productId: id, counted: Number(fd.get("counted")), note: String(fd.get("note") ?? "") || undefined }); })); }
export async function reverseAction(fd: FormData) { const id = String(fd.get("productId")); done(id, await runAdminAction(async (u) => { await reverseMovement(u, String(fd.get("movementId")), String(fd.get("note") ?? "estorno")); })); }
