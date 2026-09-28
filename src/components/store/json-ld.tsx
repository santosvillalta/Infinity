/** Injeta JSON-LD. Recebe só objetos já montados pelo serviço de SEO (sem dado interno). */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  const items = Array.isArray(data) ? data : [data];
  return (<>{items.map((d, i) => (
    <script key={i} type="application/ld+json" suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: JSON.stringify(d).replace(/</g, "\\u003c") }} />))}</>);
}
