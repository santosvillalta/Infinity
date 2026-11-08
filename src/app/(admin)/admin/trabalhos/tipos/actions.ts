"use server";
import { revalidatePath } from "next/cache";
import { formToObject, runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { createKind, deleteKind, moveKind, setKindActive, updateKind } from "@/modules/portfolio/portfolio-kinds.service";

/**
 * Tipos de serviço dos Trabalhos (TRABALHOS_E_MANUTENCAO.md §12). `portfolio.write` e as regras (nome único, em uso não sai, último
 * ativo fica) estão no SERVIÇO; aqui só a entrada e a volta. Sem reautenticação: só nomes de apresentação, sem dinheiro, pedido ou acesso.
 */
const PAGE = "/admin/trabalhos/tipos";
const refresh = () => { revalidatePath(PAGE); revalidatePath("/admin/trabalhos"); revalidatePath("/trabalhos"); revalidatePath("/manutencao"); revalidatePath("/"); };

export async function createKindAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await createKind(u, formToObject(fd, ["maintenance"])); });
  refresh();
  backWith(PAGE, r, "Tipo criado. Ele já aparece como opção no cadastro dos trabalhos.");
}

export async function updateKindAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await updateKind(u, fd.get("$code"), formToObject(fd, ["maintenance"])); });
  refresh();
  backWith(PAGE, r, "Tipo salvo. O nome novo já aparece no painel e na loja.");
}

export async function setKindActiveAction(fd: FormData) {
  const active = fd.get("active") === "on";
  let changed = true;
  const r = await runAdminAction(async (u) => { changed = (await setKindActive(u, fd.get("$code"), active)).changed; });
  refresh();
  backWith(PAGE, r, !changed ? "Nada mudou." : active ? "Tipo ativado: volta a aparecer no cadastro e nos filtros da loja."
    : "Tipo desativado: some do cadastro de trabalhos novos e dos filtros da loja; os trabalhos dele continuam como estão.");
}

export async function moveKindAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await moveKind(u, fd.get("$code"), fd.get("dir") === "down" ? "down" : "up"); });
  refresh();
  backWith(PAGE, r, "Ordem atualizada.");
}

export async function deleteKindAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await deleteKind(u, fd.get("$code")); });
  refresh();
  backWith(PAGE, r, "Tipo excluído.");
}
