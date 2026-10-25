"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formToObject, runAdminAction, type ActionState } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { createCase, deleteCase, moveCase, moveMedia, publishCase, removeMedia, unpublishCase, updateCase, updateMedia } from "@/modules/portfolio/portfolio.service";

/**
 * Tela Trabalhos (portfólio) — docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §3 e §5. `portfolio.write` é checada no SERVIÇO; aqui só
 * se monta a entrada e a volta. O envio de foto/vídeo NÃO passa por aqui (Server Action limita o corpo a 1 MB): é a rota `/api/painel/trabalhos/[id]/midia`
 * (fora do middleware do `/admin`, que corta o corpo em 10 MB).
 * Sem reautenticação: nada de dinheiro, acesso ou dado de cliente; o pior caso (foto errada publicada) volta em um clique.
 */
const LIST = "/admin/trabalhos";
const edit = (id: string) => `${LIST}/${id}`;
const refresh = (id?: string) => { revalidatePath(LIST); if (id) revalidatePath(edit(id)); };
const dir = (fd: FormData) => (fd.get("dir") === "down" ? "down" : "up");

export async function createCaseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await runAdminAction(async (u) => { id = (await createCase(u, formToObject(fd))).id; });
  if (r.error) return r;
  refresh();
  redirect(`${edit(id)}?msg=${encodeURIComponent("Trabalho criado como rascunho. Agora envie as fotos e os vídeos de antes e de depois.")}`);
}

export async function updateCaseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await updateCase(u, id, formToObject(fd, ["confirmPrivacy"])); });
  if (r.error) return r;
  refresh(id);
  return { ok: true };
}

export async function publishCaseAction(fd: FormData) {
  const id = String(fd.get("$id"));
  let changed = true;
  const r = await runAdminAction(async (u) => { changed = (await publishCase(u, id, { confirmPrivacy: fd.get("confirmPrivacy") === "on" })).changed; });
  refresh(id);
  backWith(edit(id), r, changed ? "Publicado: o trabalho já aparece na página de Manutenção e no início da loja." : "Este trabalho já estava publicado.");
}

export async function unpublishCaseAction(fd: FormData) {
  const id = String(fd.get("$id")); const from = fd.get("$from") === "lista" ? LIST : edit(id);
  let changed = true;
  const r = await runAdminAction(async (u) => { changed = (await unpublishCase(u, id)).changed; });
  refresh(id);
  backWith(from, r, changed ? "Tirado do ar: o trabalho saiu da loja." : "Este trabalho já estava fora do ar.");
}

export async function moveCaseAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await moveCase(u, id, dir(fd)); });
  refresh();
  backWith(`${LIST}${fd.get("$filtro") ? `?ver=${encodeURIComponent(String(fd.get("$filtro")))}` : ""}`, r, "Ordem atualizada.");
}

export async function deleteCaseAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await deleteCase(u, id); });
  refresh(id);
  if (r.error) backWith(edit(id), r, "");
  backWith(LIST, r, "Trabalho excluído, com as fotos e os vídeos.");
}

export async function removeMediaAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await removeMedia(u, String(fd.get("mediaId"))); });
  refresh(id);
  backWith(edit(id), r, "Arquivo removido.");
}

export async function moveMediaAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await moveMedia(u, String(fd.get("mediaId")), dir(fd)); });
  refresh(id);
  backWith(edit(id), r, "Ordem atualizada.");
}

export async function updateMediaAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await updateMedia(u, String(fd.get("mediaId")), { alt: fd.get("alt") }); });
  refresh(id);
  backWith(edit(id), r, "Descrição salva.");
}
