import { permanentRedirect } from "next/navigation";

type Props = { params: Promise<{ slug: string }> };
/** /projetos/<slug> → página já indexada do projeto. Só segue slug no formato do cadastro (outro formato = lista), para não virar redirecionamento aberto. */
export default async function ProjectAlias({ params }: Props) {
  const { slug } = await params;
  permanentRedirect(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 80 ? `/manutencao/trabalhos/${slug}` : "/trabalhos");
}
