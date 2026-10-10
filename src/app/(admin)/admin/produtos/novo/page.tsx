import { requireCurrentUser } from "@/lib/auth";
import { listCategories } from "@/modules/categories/categories.service";
import { listBrands } from "@/modules/brands/brands.service";
import { ProductForm } from "@/components/admin/product-form";

import { createProductAction } from "../actions";
import { PageHeader } from "@/components/admin/ui";

export default async function NewProductPage() {
  const user = await requireCurrentUser();
  const [categories, brands] = await Promise.all([listCategories(user), listBrands(user)]);
  return (<div><PageHeader title="Novo produto" breadcrumbs={[{ label: "Produtos", href: "/admin/produtos" }, { label: "Novo produto" }]}
    description="Cadastre o básico agora; fotos, preço e estoque podem vir depois — o produto só é publicado quando estiver completo." />
    <ProductForm mode="create" action={createProductAction} categories={categories} brands={brands} /></div>);
}
