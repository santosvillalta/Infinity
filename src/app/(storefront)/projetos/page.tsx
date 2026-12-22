import { permanentRedirect } from "next/navigation";

/** /projetos = endereço curto de "Projetos" (menu, Globo, impressos). Redireciona PERMANENTE para o endereço já indexado; não entra no sitemap (decisão 21/12). */
export default function ProjectsAlias() { permanentRedirect("/trabalhos"); }
