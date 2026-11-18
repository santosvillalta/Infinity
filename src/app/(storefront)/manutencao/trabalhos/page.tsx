import { permanentRedirect } from "next/navigation";

/** `/manutencao/trabalhos` (sem o slug) era 404: só existem as páginas de cada trabalho. A lista pública é `/trabalhos` (breadcrumb das páginas de trabalho). 308 permanente; fora do sitemap. */
export default function ManutencaoTrabalhosIndex(): never {
  permanentRedirect("/trabalhos");
}
