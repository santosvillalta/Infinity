import { notFound } from "next/navigation";
import { isProductionRuntime } from "@/lib/runtime-guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Erro forçado (teste)", robots: { index: false, follow: false } };

/** SÓ teste/desenvolvimento (R-234 parte A): força um erro ao montar a página para o teste de ponta a ponta ver a tela de erro da loja. Em produção: 404. */
export default function ForcarErroLoja() {
  if (isProductionRuntime()) notFound();
  throw new Error("ERRO-DE-TESTE-SEGREDO-NAO-MOSTRAR (R-234)");
}
