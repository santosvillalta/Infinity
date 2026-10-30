import { revalidatePath } from "next/cache";

/**
 * Renova as páginas da LOJA que mostram estoque, preço, foto e publicação (início, catálogo, categoria, produto) depois de uma ação do
 * painel que DEU CERTO e muda o que a loja mostra. Só elas: nada de renovar o layout raiz do site inteiro a cada clique (M-3 da revisão
 * do #159). Quem chama confere o sucesso.
 */
export function revalidateStore() {
  revalidatePath("/");
  revalidatePath("/c");
  revalidatePath("/c/[slug]", "page");
  revalidatePath("/p/[slug]", "page");
}
