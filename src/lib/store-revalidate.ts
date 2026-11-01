import { revalidatePath } from "next/cache";
import { clearCatalogSortCache } from "@/modules/catalog/sort-cache";

/**
 * Renova as páginas da LOJA que mostram estoque, preço, foto e publicação (início, catálogo, categoria, produto) depois de uma ação do
 * painel que DEU CERTO e muda o que a loja mostra. Só elas: nada de renovar o layout raiz do site inteiro a cada clique (M-3 da revisão
 * do #159). Quem chama confere o sucesso.
 */
export function revalidateStore() {
  clearCatalogSortCache();                  // R-186: a ordem por preço da vitrine reflete a mudança no próximo acesso
  revalidatePath("/");
  revalidatePath("/c");
  revalidatePath("/c/[slug]", "page");
  revalidatePath("/p/[slug]", "page");
}
