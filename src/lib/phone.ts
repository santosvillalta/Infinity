/** Telefone brasileiro legível: (DD) 9XXXX-XXXX ou (DD) XXXX-XXXX; outro formato fica como foi digitado. */
export function formatPhone(p: string): string {
  const d = p.replace(/\D/g, "");
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : p;
}

/** Número para `https://wa.me/`: DDD + número ganha o 55; menos de 10 dígitos não é telefone (null). */
export function whatsappDigits(p: string | null | undefined): string | null {
  const d = (p ?? "").replace(/\D/g, "");
  return d.length < 10 ? null : d.length <= 11 ? `55${d}` : d;
}
