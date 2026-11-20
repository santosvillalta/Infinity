/**
 * Telefone da loja por extenso e como link `tel:` — SEMPRE a partir do número configurado no painel (`store.whatsapp_number`), nunca fixo no código.
 * Transparência para o Google Merchant (18/11/2026: "Deturpação"): o cliente vê o telefone escrito, além do botão do WhatsApp.
 * Aceita o número com ou sem o 55 do Brasil e com qualquer pontuação; só formata número brasileiro de 10 ou 11 dígitos (DDD + número).
 * Número que não casa (estrangeiro, incompleto, placeholder) devolve `null`: nada é inventado nem mostrado quebrado.
 */
export function formatBrPhone(raw: string | null | undefined): { display: string; tel: string } | null {
  let d = (raw ?? "").replace(/\D/g, "");
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return null;
  if (d[0] === "0" || d[1] === "0") return null;                                  // DDD brasileiro: dois dígitos, sem zero (11 a 99)
  const ddd = d.slice(0, 2), rest = d.slice(2);
  if (rest.length === 9 && rest[0] !== "9") return null;                          // celular brasileiro de 9 dígitos começa em 9 (barra número estrangeiro de 11 dígitos)
  const display = rest.length === 9 ? `(${ddd}) ${rest.slice(0, 5)}-${rest.slice(5)}` : `(${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
  return { display, tel: `tel:+55${d}` };
}
