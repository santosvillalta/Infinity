/** Telefone brasileiro legível: (DD) 9XXXX-XXXX ou (DD) XXXX-XXXX; outro formato fica como foi digitado. */
export function formatPhone(p: string): string {
  const d = p.replace(/\D/g, "");
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : p;
}

/**
 * Número para `https://wa.me/`: DDD + número (10 ou 11 dígitos, sem o zero de interurbano) ganha o 55; 12 ou 13 só começando por 55.
 * O que não dá para entender (ramal, outro país, número curto) não vira link (null).
 */
export function whatsappDigits(p: string | null | undefined): string | null {
  const raw = (p ?? "").trim();
  const d = raw.replace(/\D/g, "").replace(/^0+/, "");
  // DDD + 9 dígitos só existe como celular, que começa por 9: o resto é fixo com ramal colado
  const landlineWithExtension = (national: string) => national.length === 11 && national[2] !== "9";
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return landlineWithExtension(d.slice(2)) ? null : d;
  return !raw.startsWith("+") && (d.length === 10 || d.length === 11) && d[1] !== "0" && !landlineWithExtension(d) ? `55${d}` : null;
}
