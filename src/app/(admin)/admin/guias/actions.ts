"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction, type ActionState } from "@/lib/admin-action";
import { ValidationError } from "@/lib/errors";
import { requireStepUp } from "@/modules/auth/step-up";
import * as Guides from "@/modules/guides/guides.service";

/**
 * Guias (docs/03-funcionalidades/GUIAS.md §PR B). Publicar e salvar os Textos pedem o código do aplicativo ANTES de tudo (a chave confere a
 * permissão primeiro); permissão e validação ficam no serviço. Nada redireciona em caso de erro: o que o dono digitou continua na tela.
 * `id` na resposta = a `version` nova, para o próximo envio.
 */
function payload(fd: FormData): object {
  let v: unknown = null;
  try { v = JSON.parse(String(fd.get("payload") ?? "")); } catch { /* cai na recusa abaixo */ }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("Não foi possível ler o guia. Recarregue a página e tente de novo.");
  return v;
}
const guideId = (fd: FormData) => String(fd.get("id") ?? "");
const version = (fd: FormData) => Number(fd.get("version") ?? NaN);

/** Depois de mudar o que a loja mostra: os guias, a Manutenção, as categorias, o rodapé e o sitemap (todos sob o layout raiz). */
const refreshStore = () => revalidatePath("/", "layout");
const refreshList = () => revalidatePath("/admin/guias");

/** Só renova as telas quando deu certo. */
const done = (r: ActionState, refresh: () => void): ActionState => { if (!r.error) refresh(); return r; };

export async function createGuideAction(): Promise<ActionState> {
  let id = "";
  const r = await runAdminAction(async (u) => { id = (await Guides.createGuide(u)).id; });
  if (r.error) return r;
  refreshList();
  redirect(`/admin/guias/${id}`);
}

export async function saveGuideDraftAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return done(await runAdminAction(async (u) => ({ ok: true, id: String((await Guides.saveGuideDraft(u, guideId(fd), payload(fd), version(fd))).version) })), refreshList);
}

export async function answerGuideCheckAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return done(await runAdminAction(async (u) => ({ ok: true, id: String((await Guides.answerGuideCheck(u, guideId(fd), String(fd.get("check") ?? ""), String(fd.get("answer") ?? "") as "sim" | "nao", version(fd), fd.has("payload") ? payload(fd) : null)).version) })), refreshList);
}

export async function publishGuideAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return done(await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "guide.publish");
    return { ok: true, id: String((await Guides.publishGuide(u, guideId(fd), payload(fd), version(fd))).version) };
  }), refreshStore);
}

export async function unpublishGuideAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return done(await runAdminAction(async (u) => { await Guides.unpublishGuide(u, guideId(fd), version(fd)); }), refreshStore);
}

export async function archiveGuideAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return done(await runAdminAction(async (u) => { await Guides.archiveGuide(u, guideId(fd), version(fd)); }), refreshList);
}

export async function restoreGuideAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return done(await runAdminAction(async (u) => { await Guides.restoreGuide(u, guideId(fd), version(fd)); }), refreshList);
}

export async function moveGuideAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return done(await runAdminAction(async (u) => { await Guides.moveGuide(u, guideId(fd), fd.get("dir") === "up" ? "up" : "down"); }), refreshStore);
}

export async function saveGuideTextsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return done(await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "store.guide_texts");
    return { ok: true, id: (await Guides.saveGuideTexts(u, payload(fd), String(fd.get("version") ?? ""))).version };
  }), refreshStore);
}
