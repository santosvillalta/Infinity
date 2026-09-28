import { notFound } from "next/navigation";
import { storeContact } from "@/modules/catalog/catalog.service";
import { ProductView } from "@/components/store/product/product-view";
import { demoProductPage } from "@/components/store/home-demo";

/** Página de EXEMPLO (Etapa 24A.3B) — só em desenvolvimento: fora do `next dev` responde 404.
 *  Nunca indexável, fora do sitemap; nada é consultado além do contato público. */
export const dynamic = "force-dynamic";
export const metadata = { title: "Produto de exemplo", robots: { index: false, follow: false } };

export default async function DemoProductPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const demo = demoProductPage(key);
  if (!demo) notFound();
  const contact = await storeContact();
  return <ProductView p={demo.view} whatsappUrl={contact.whatsappUrl} related={demo.related} />;
}
