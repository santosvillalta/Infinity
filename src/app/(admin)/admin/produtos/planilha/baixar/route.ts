import { currentUser } from "@/lib/auth";
import { ForbiddenError } from "@/modules/auth/rbac";
import { exportCatalogCsv } from "@/modules/imports/catalog-import.service";

export const dynamic = "force-dynamic";

/** Planilha de produtos para baixar (só painel). Tem CUSTO (segredo do negócio) para quem pode vê-lo: nunca em cache; auditada no serviço. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Not found", { status: 404 });
  try {
    const { fileName, content } = await exportCatalogCsv(user, { blank: new URL(req.url).searchParams.get("modelo") === "1" });
    return new Response(content, { headers: {
      "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${fileName}"`, "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store, max-age=0",
    } });
  } catch (e) {
    if (e instanceof ForbiddenError) return new Response("Not found", { status: 404 });
    throw e;
  }
}
